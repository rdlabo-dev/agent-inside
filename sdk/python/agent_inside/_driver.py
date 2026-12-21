"""Drive the shared turn core with host callbacks."""

import asyncio
import json
import uuid
from copy import deepcopy

from ._contracts import Metered, ProviderFailure, Result, Usage, _attach_usage
from ._journal import _ThreadError
from ._schema import _matches, _portable, _schema
from ._tools import _AccessRevoked
from ._turn import Turn
from ._utils import _invoke, _optional_keyword, _wire

# None marks a ceiling applied by the host before calling the runtime.
_LIMITS = {
    "token_budget": "maxTokens",
    "max_steps": "maxSteps",
    "max_parallel_reads": "maxParallelReads",
    "max_retries": "maxRetries",
    "max_tool_output_bytes": "maxToolOutputBytes",
    "max_output_tokens": None,
    "timeout_ms": None,
}


def _unpack(result):
    metadata = {}
    if isinstance(result, Metered):
        # An unmetered classification still ran, even if it chose no route.
        metadata.update(tokens=result.tokens, charge=result.charge if result.charge is not None else {})
        result = result.value
    if isinstance(result, ProviderFailure):
        metadata["failure"] = {
            "reason": result.reason,
            "retryAfterMs": result.retry_after_ms,
            "replaySafe": result.replay_safe,
            "status": result.status,
            "code": result.code,
        }
        return None, metadata
    return result, metadata


def _answer(schema_json, text):
    try:
        value = json.loads(text)
        if _matches(schema_json, value):
            return value
    except ValueError:
        pass
    raise ValueError("Invalid structured answer")


def _visible(history, plan):
    """Apply Rust's indices to adjacent proposal/results pairs in the native transcript."""
    rows = []
    offset = 0
    for row in history:
        if "results" not in row:
            rows.append(row)
            continue
        proposal = rows.pop()
        group = row["results"]
        indices = [i for i in range(len(group)) if str(offset + i) in plan]
        if indices:
            rows.append(
                {
                    "proposal": {"calls": [proposal["proposal"]["calls"][i] for i in indices]},
                    "verdicts": [proposal["verdicts"][i] for i in indices],
                }
            )
            values = []
            for i in indices:
                replacement = plan[str(offset + i)]
                values.append(group[i] if replacement is None else replacement)
            rows.append({"results": values})
        offset += len(group)
    return deepcopy(rows)


def _usage(turn, summary=None):
    if summary is None:
        summary = json.loads(turn.usage_summary())
    return Usage(
        summary["inputTokens"],
        summary["outputTokens"],
        summary["totalTokens"],
        summary["cost"],
        tuple(json.loads(turn.attempts())),
    )


async def run_turn(
    model,
    operations,
    question,
    prior,
    journal,
    bind_catalog,
    /,
    *,
    context=None,
    instructions: str | None = None,
    output=None,
    limits=None,
    ephemeral=None,
    steering=None,
    on_event=None,
    run_id=None,
) -> Result:
    run_id = str(uuid.uuid4()) if run_id is None else run_id
    if not isinstance(run_id, str) or not run_id.strip():
        raise ValueError("Expected a run ID")
    if instructions is not None and not isinstance(instructions, str):
        raise TypeError("Expected instructions text")
    limits = limits or {}
    if limits.keys() - _LIMITS.keys():
        raise ValueError("invalid_limit")
    if "max_output_tokens" in limits and not limits["max_output_tokens"]:
        raise ValueError("invalid_limit")
    temporary = None
    if ephemeral is not None:
        if type(ephemeral) is not dict or not _portable(ephemeral, output=True):
            raise ValueError("Expected a temporary JSON object")
        temporary = Turn.temporary(_wire(ephemeral))
        if not temporary:
            raise ValueError("Ephemeral data exceeds 16 KiB")
    schema_json = _wire(_schema(output, result="answer")) if output is not None else None
    catalog = [entry async for entry in operations.available(context, writes=journal is not None)]
    native_limits = {v: limits[k] for k, v in _LIMITS.items() if v and k in limits}
    turn = Turn.configured(_wire(native_limits), _wire(catalog))
    if bind_catalog is not None:
        bind_catalog(catalog)
    trace = []
    turn.watch()

    async def publish(events):
        trace.extend(events)
        if on_event is None:
            return
        # Rust already committed the event sequence. Drain the batch before
        # propagating cancellation, including a queued terminal event.
        cancelled = None
        for event in events:
            try:
                detail = {**event, "run_id": run_id}
                if event["type"] == "run.completed":
                    detail["total_tokens"] = json.loads(turn.usage_summary())["totalTokens"]
                await _invoke(on_event, detail)
            except asyncio.CancelledError as error:
                cancelled = error
            except Exception:
                pass  # Diagnostic observers cannot change dispatch.
        if cancelled is not None:
            raise cancelled

    saved = await _invoke(journal.load) if journal is not None else None
    provider_options = {}
    if saved is None and "max_output_tokens" in limits:
        provider_options = _optional_keyword(model.generate, "max_output_tokens", limits["max_output_tokens"])
        if not provider_options:
            raise TypeError("Provider must support max_output_tokens")
    pending = {}
    try:
        # Keep host guidance out of the user question and saved dialogue.
        guidance = "\n" + instructions if instructions else ""
        output_guidance = (
            "\nReturn the final answer as JSON matching this schema: " + schema_json if schema_json else ""
        )
        history = []
        request = {}

        async def infer(fn, *args, **kwargs):
            pending["usage"] = {}
            value, metadata = _unpack(await _invoke(fn, question, *args, **kwargs))
            pending["usage"] = {k: metadata[k] for k in ("tokens", "charge") if k in metadata}
            return value, metadata

        def finish(reason):
            failure = receipt.get("failure") if reason == "unavailable" else None
            code = (
                None
                if reason in ("completed", "confirmation_required", "proposal")
                else request.get("errorCode", reason)
            )
            if failure:
                code = Turn.failure_reason(_wire(failure)) or reason
            usage = _usage(turn, request.get("usage"))
            return Result._from_runtime(
                request.get("complete"),
                reason,
                usage,
                run_id=run_id,
                output=answer if reason == "completed" and request["complete"] == accepted_text else None,
                trace=tuple(trace),
                proposal=request.get("proposal"),
                interrupt=(
                    journal.public_interrupt(request["pending"])
                    if reason == "confirmation_required" and "pending" in request
                    else None
                ),
                error_code=code,
                retry_after_ms=failure.get("retryAfterMs") if failure else None,
            )

        answer = accepted_text = None
        offered = {}
        response, usage = None, {}
        if saved is None and turn.can_classify():
            classify = getattr(model, "classify", None)
            if classify is not None:
                response, usage = await infer(classify)
                # A classifier that returned no route still ran.
                usage.setdefault("charge", {})
        if prior:
            usage["dialogue"] = {"question": question, "prior": prior}
        if journal is not None:
            usage["operation"] = run_id
            usage["journal"] = {"question": question, "saved": saved}
        while True:
            receipt = {"value": response, **usage}
            if request.get("steerable") and steering is not None and "failure" not in usage:
                receipt["steer"] = steering.peek()
            encoded = _wire(receipt)
            pending.clear()
            request = json.loads(turn.step(encoded))
            await publish(request.get("events", ()))
            # Record a synchronous provider receipt and deliver its events
            # before yielding to cancellation. No new work has started yet.
            await asyncio.sleep(0)
            usage = {}
            if "generate" in request:
                if model is None:
                    raise TypeError("A model is required for generation")
                data = request["generate"]
                if "redirect" in data:
                    question += "\n" + data["redirect"]
                    await _invoke(steering.ack, data["redirect"])
                    history.clear()
                view = data["view"]
                history.extend({"user": user, "assistant": reply} for user, reply in data.get("prior", ()))
                if data.get("delayMs"):
                    await asyncio.sleep(data["delayMs"] / 1000)
                if data["evidence"] is not None:
                    history.append({"results": data["evidence"]})
                offered = operations.chat_specs(data["tools"])
                system = data["system"] + guidance
                if request.get("rejection") == "invalid_output":
                    system += "\nThe last answer failed validation. Correct the JSON response."
                generation_history = _visible(history, view["generation"])
                if temporary is not None:
                    boundary = next(
                        (i for i, row in enumerate(generation_history) if "user" not in row), len(generation_history)
                    )
                    generation_history.insert(boundary, {"ephemeral": temporary})
                if "max_output_tokens" in limits and not provider_options:
                    raise TypeError("Cannot generate during approval recovery")
                generate = model.generate
                response, usage = await infer(
                    generate,
                    **_optional_keyword(generate, "max_parallel_reads", data["maxParallelReads"]),
                    tools=deepcopy(offered),
                    system=system + output_guidance,
                    history=generation_history,
                    **provider_options,
                    tier=data["tier"],
                )
                if "failure" in usage:
                    continue
                if type(response) is not dict or type(response.get("calls", [])) is not list:
                    raise ValueError("Expected a proposal")
                for call in response.get("calls", []):
                    args = call.get("args") if type(call) is dict else None
                    if type(args) is not dict or type(call.get("name")) is not str or not _portable(args):
                        raise ValueError("Expected a named call with portable arguments")
                response = deepcopy(response)
                # Detach aliased arguments before Rust compares calls.
                for call in response.get("calls", []):
                    if call["name"] in operations.specs:
                        call["args"] = operations.arguments(call["name"], call["args"])
                if schema_json and isinstance(response.get("text"), str) and "calls" not in response:
                    try:
                        answer = _answer(schema_json, response["text"])
                        accepted_text = response["text"]
                    except ValueError:
                        response = None
                        usage["rejection"] = "invalid_output"
                        continue
                history.append({"proposal": response, "verdicts": []})
            elif "review" in request:
                rubric = json.loads(request["rubric"])
                rubric["instructions"] += guidance
                response, usage = await infer(
                    model.review,
                    deepcopy(request["review"]),
                    rubric=rubric,
                    tools=deepcopy(offered),
                    history=_visible(history, view["review"]),
                )
                if "failure" not in usage:
                    history[-1]["verdicts"].append(response)
            elif "execute" in request and operations.specs[request["execute"][0]["name"]]["kind"] == "read":

                async def execute(call):
                    return deepcopy(await operations.read(call["name"], call["args"], context))

                response = await asyncio.gather(*(execute(call) for call in request["execute"]), return_exceptions=True)
                for result in response:
                    if isinstance(result, _AccessRevoked):
                        await publish(json.loads(turn.finish(False)))
                        return finish("forbidden")
                    if isinstance(result, BaseException):
                        raise result
                usage["resultBytes"] = [len(_wire(value).encode()) for value in response]
            elif any(key in request for key in ("preview", "approve", "claim", "reconcile", "execute")):
                try:
                    response = await operations.action_step(
                        request,
                        journal,
                        context,
                        journal.check_deadline,
                        operation=run_id,
                    )
                except _AccessRevoked as error:
                    if "reconcile" in request:
                        raise _ThreadError("forbidden") from error
                    if saved is not None or not ("preview" in request or "approve" in request):
                        raise
                    await publish(json.loads(turn.finish(False)))
                    return finish("forbidden")
            elif "proposal" in request:
                await operations.require(request["proposal"]["name"], context)
                return finish("proposal")
            elif "complete" in request:
                return finish("completed")
            else:
                if "pending" not in request:
                    return finish(request["stop"])
                # A deadline can pass during storage or before publishing the preview.
                # Finish this turn with its recorded usage, just as for a rejected save.
                try:
                    if await _invoke(journal.pending, deepcopy(request["pending"])) is not True:
                        return finish("thread_conflict")
                    return finish(request["stop"])
                except _ThreadError as error:
                    return finish(error.code)
    except BaseException as error:
        # The provider may have run even if validation failed before turn.step.
        try:
            receipt = _wire(pending["usage"]) if pending else None
        except (TypeError, ValueError, RecursionError):
            receipt = "{}"
        events = turn.finish(isinstance(error, asyncio.CancelledError), receipt)
        _attach_usage(error, _usage(turn))
        await publish(json.loads(events))
        raise

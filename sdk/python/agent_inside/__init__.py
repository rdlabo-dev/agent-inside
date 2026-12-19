"""Local Python host for the shared Rust turn core."""

import asyncio
import json
import uuid
from collections import OrderedDict
from copy import copy, deepcopy

from ._contracts import Interrupt, Metered, ProviderFailure, Result, Usage, _attach_usage
from ._schema import _matches, _portable, _schema
from ._thread import Thread, _dialogue, _stream, _ThreadError
from ._tools import Operations as _Operations
from ._tools import ToolKind, _AccessRevoked, tool
from ._turn import Turn
from ._utils import _deadline, _invoke, _optional_keyword, _wire

__all__ = ["Agent", "Interrupt", "Metered", "ProviderFailure", "Result", "Thread", "Usage", "ToolKind", "tool"]


# None marks a ceiling applied by the host before calling the runtime.
_LIMITS = {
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


def _answer(schema, text):
    try:
        value = json.loads(text)
        if _matches(schema, value):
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


class Agent:
    """Bind a model to application tools. Plain functions are reads."""

    from ._http import handle

    def __init__(self, model, *, tools=()):
        self._storage = None
        self._threads = OrderedDict()
        self._running = {}
        self._model = model
        self._operations = _Operations(tools)

    def threads(self, storage, *, version=None):
        """Store completed turns. Supply a version to checkpoint reads and journal actions."""
        if self._storage is not None:
            raise ValueError("Bind storage on the original agent")
        if not callable(storage):
            raise TypeError("Expected a thread store")
        agent = copy(self)
        agent._storage = storage
        if version is not None:
            agent._operations = self._operations.with_version(version)
        agent._threads = OrderedDict()
        agent._running = {}
        return agent

    def thread(self, *, id=None, scope=None):
        """Start a conversation, or reopen one under its original owner scope."""
        if id is not None and (not isinstance(id, str) or not id.strip()):
            raise ValueError("Invalid thread ID")
        return Thread(self, id, scope=scope)

    def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        return _stream(self.run, question, options)

    async def run(self, question: str, *, prior=(), **options) -> Result:
        """Run one turn without retaining history. Supply completed pairs as prior."""
        if self._operations.version is not None:
            raise ValueError("Versioned actions require a stored thread")
        async with _deadline(options):
            return await self._run(question, _dialogue(prior), None, None, **options)

    async def _run(
        self,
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
        limit_tokens=None,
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
        provider_options = {}
        if "max_output_tokens" in limits:
            if not limits["max_output_tokens"]:
                raise ValueError("invalid_limit")
            provider_options = _optional_keyword(self._model.generate, "max_output_tokens", limits["max_output_tokens"])
            if not provider_options:
                raise TypeError("Provider must support max_output_tokens")
        temporary = None
        if ephemeral is not None:
            if type(ephemeral) is not dict or not _portable(ephemeral, output=True):
                raise ValueError("Expected a temporary JSON object")
            temporary = Turn.temporary(_wire(ephemeral))
            if not temporary:
                raise ValueError("Ephemeral data exceeds 16 KiB")
        schema = _schema(output, result="answer") if output is not None else None
        catalog = [entry async for entry in self._operations.available(context, writes=journal is not None)]
        native_limits = {v: limits[k] for k, v in _LIMITS.items() if v and k in limits}
        if limit_tokens is not None:
            native_limits["maxTokens"] = limit_tokens
        turn = Turn.configured(_wire(native_limits), _wire(catalog))
        reads = await bind_catalog(catalog) if bind_catalog is not None else None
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
        pending = {}
        try:
            return await self._drive(
                turn,
                pending,
                publish,
                trace,
                question,
                journal,
                saved,
                prior,
                steering,
                run_id,
                context,
                instructions,
                schema,
                temporary,
                provider_options,
                reads,
            )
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

    async def _drive(
        self,
        turn,
        pending,
        publish,
        trace,
        question,
        journal,
        saved,
        prior,
        steering,
        run_id,
        context,
        instructions,
        schema,
        temporary,
        provider_options,
        reads,
    ):
        # Keep host guidance out of the user question and saved dialogue.
        guidance = "\n" + instructions if instructions else ""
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
            return Result(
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
            classify = getattr(self._model, "classify", None)
            if classify is not None:
                response, usage = await infer(classify)
                # A classifier that returned no route still ran.
                usage.setdefault("charge", {})
            rates = getattr(self._model, "rates", None)
            if rates is not None:
                response = {**(response or {}), "rates": rates}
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
                if self._model is None:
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
                offered = self._operations.chat_specs(data["tools"])
                system = data["system"] + guidance
                if request.get("rejection") == "invalid_output":
                    system += "\nThe last answer failed validation. Correct the JSON response."
                if schema:
                    system += "\nReturn the final answer as JSON matching this schema: " + _wire(schema)
                generation_history = _visible(history, view["generation"])
                if temporary is not None:
                    boundary = next(
                        (i for i, row in enumerate(generation_history) if "user" not in row), len(generation_history)
                    )
                    generation_history.insert(boundary, {"ephemeral": temporary})
                generate = self._model.generate
                response, usage = await infer(
                    generate,
                    **_optional_keyword(generate, "max_parallel_reads", data["maxParallelReads"]),
                    tools=deepcopy(offered),
                    system=system,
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
                    if call["name"] in self._operations.specs:
                        call["args"] = self._operations.arguments(call["name"], call["args"])
                if schema and isinstance(response.get("text"), str) and "calls" not in response:
                    try:
                        answer = _answer(schema, response["text"])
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
                    self._model.review,
                    deepcopy(request["review"]),
                    rubric=rubric,
                    tools=deepcopy(offered),
                    history=_visible(history, view["review"]),
                )
                if "failure" not in usage:
                    history[-1]["verdicts"].append(response)
            elif "execute" in request and self._operations.specs[request["execute"][0]["name"]]["kind"] == "read":

                async def execute(call):
                    if reads is not None:
                        return await reads.read(self._operations, call, context)
                    return deepcopy(await self._operations.read(call["name"], call["args"], context))

                response = await asyncio.gather(*(execute(call) for call in request["execute"]), return_exceptions=True)
                for result in response:
                    if isinstance(result, _AccessRevoked):
                        await publish(json.loads(turn.finish(False)))
                        return finish("forbidden")
                    if isinstance(result, BaseException):
                        raise result
                usage["resultBytes"] = [len(_wire(value).encode()) for value in response]
                if reads is not None:
                    await reads.record(request["execute"], response)
            elif any(key in request for key in ("preview", "approve", "claim", "reconcile", "execute")):
                try:
                    response = await self._operations.action_step(
                        request, journal, context, journal.check_deadline, restored_preview=journal.restored_preview
                    )
                except _AccessRevoked:
                    if saved is not None or not ("preview" in request or "approve" in request):
                        raise
                    await publish(json.loads(turn.finish(False)))
                    return finish("forbidden")
            elif "proposal" in request:
                await self._operations.require(request["proposal"]["name"], context)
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

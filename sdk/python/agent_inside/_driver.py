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
from ._utils import _LIMITS, _invoke, _nonblank, _optional_keyword, _wire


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
        return {"value": None, **metadata}
    return {"value": result, **metadata}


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


def _proposal(response, operations):
    """Detach model-owned inputs before binding defaults or recording history."""
    if type(response) is not dict or type(response.get("calls", [])) is not list:
        raise ValueError("Expected a proposal")
    for call in response.get("calls", []):
        args = call.get("args") if type(call) is dict else None
        if type(args) is not dict or type(call.get("name")) is not str or not _portable(args):
            raise ValueError("Expected a named call with portable arguments")
    proposal = deepcopy(response)
    for call in proposal.get("calls", []):
        if call["name"] in operations.specs:
            call["args"] = operations.arguments(call["name"], call["args"])
    return proposal


async def _reads(operations, calls, context):
    async def read(call):
        # A later callback may reuse and mutate the very same object.
        return deepcopy(await operations.read(call["name"], call["args"], context))

    results = await asyncio.gather(*(read(call) for call in calls), return_exceptions=True)
    for result in results:
        if isinstance(result, BaseException):
            raise result
    return results


def _temporary(ephemeral):
    if ephemeral is None:
        return None
    if type(ephemeral) is not dict or not _portable(ephemeral, output=True):
        raise ValueError("Expected a temporary JSON object")
    temporary = Turn.temporary(_wire(ephemeral))
    if not temporary:
        raise ValueError("Ephemeral data exceeds 16 KiB")
    return temporary


class _Inference:
    """Per-turn provider transcript. Rust selects what each model may see."""

    def __init__(self, agent, question, instructions, ephemeral, output):
        self.agent = agent
        self.question = question
        self.guidance = "\n" + instructions if instructions else ""
        self.temporary = _temporary(ephemeral)
        self.schema = _wire(_schema(output, result="answer")) if output is not None else None
        self.history = []
        self.pending = None
        self.answer = self.accepted_text = None

    async def infer(self, fn, *args, **kwargs):
        # A failed or cancelled callback still ran. Keep its charge until Rust consumes it.
        self.pending = {}
        receipt = _unpack(await _invoke(fn, self.question, *args, **kwargs))
        self.pending = {k: receipt[k] for k in ("tokens", "charge") if k in receipt}
        return receipt

    async def generate(self, data, steering, options):
        model = self.agent._model
        if model is None:
            raise TypeError("A model is required for generation")
        if "redirect" in data:
            self.question += "\n" + data["redirect"]
            await _invoke(steering.ack, data["redirect"])
            self.history.clear()
        self.history.extend({"user": user, "assistant": reply} for user, reply in data.get("prior", ()))
        if data.get("delayMs"):
            await asyncio.sleep(data["delayMs"] / 1000)
        if data["evidence"] is not None:
            self.history.append({"results": data["evidence"]})
        self.offered = self.agent._operations.chat_specs(data["tools"])
        self.review_view = data["view"]["review"]
        system = data["system"] + self.guidance
        if "outputCorrection" in data:
            system += "\n" + data["outputCorrection"]
        if self.schema:
            system += "\nReturn the final answer as JSON matching this schema: " + self.schema
        history = _visible(self.history, data["view"]["generation"])
        if self.temporary is not None:
            boundary = next((i for i, row in enumerate(history) if "user" not in row), len(history))
            history.insert(boundary, {"ephemeral": self.temporary})
        if options is None:
            raise TypeError("Cannot generate during approval recovery")
        generate = model.generate
        receipt = await self.infer(
            generate,
            **_optional_keyword(generate, "max_parallel_reads", data["maxParallelReads"]),
            tools=deepcopy(self.offered),
            system=system,
            history=history,
            tier=data["tier"],
            **options,
        )
        if "failure" in receipt:
            return receipt
        proposal = _proposal(receipt["value"], self.agent._operations)
        if self.schema and isinstance(proposal.get("text"), str) and "calls" not in proposal:
            try:
                self.answer = _answer(self.schema, proposal["text"])
                self.accepted_text = proposal["text"]
            except ValueError:
                return {**receipt, "value": None, "rejection": "invalid_output"}
        self.history.append({"proposal": proposal, "verdicts": []})
        receipt["value"] = proposal
        return receipt

    async def review(self, request):
        rubric = json.loads(request["rubric"])
        rubric["instructions"] += self.guidance
        receipt = await self.infer(
            self.agent._reviewer.review,
            deepcopy(request["review"]),
            rubric=rubric,
            tools=deepcopy(self.offered),
            history=_visible(self.history, self.review_view),
        )
        if "failure" not in receipt:
            self.history[-1]["verdicts"].append(receipt["value"])
        return receipt


async def run_turn(
    agent,
    question,
    prior,
    journal=None,
    bind_catalog=None,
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
    model, operations = agent._model, agent._operations
    run_id = str(uuid.uuid4()) if run_id is None else run_id
    if not _nonblank(run_id):
        raise ValueError("Expected a run ID")
    if instructions is not None and not isinstance(instructions, str):
        raise TypeError("Expected instructions text")
    limits = limits or {}
    inference = _Inference(agent, question, instructions, ephemeral, output)
    catalog = [operations.entry(name) async for name in operations.available(context, writes=journal is not None)]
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
    if "max_output_tokens" in limits:
        provider_options = None
        if saved is None:
            provider_options = _optional_keyword(model.generate, "max_output_tokens", limits["max_output_tokens"])
            if not provider_options:
                raise TypeError("Provider must support max_output_tokens")

    def finish(reason):
        failure = receipt.get("failure") if reason == "unavailable" else None
        code = request.get("errorCode", reason)
        if failure:
            code = Turn.failure_reason(_wire(failure)) or reason
        usage = _usage(turn, request.get("usage"))
        return Result._from_runtime(
            request.get("complete"),
            reason,
            usage,
            run_id=run_id,
            output=inference.answer
            if reason == "completed" and request["complete"] == inference.accepted_text
            else None,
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

    try:
        receipt = {"value": None}
        if saved is None and turn.can_classify():
            classify = getattr(model, "classify", None)
            if classify is not None:
                receipt = await inference.infer(classify)
                receipt.setdefault("charge", {})
        if prior:
            receipt["dialogue"] = {"question": question, "prior": prior}
        if journal is not None:
            receipt.update(operation=run_id, journal={"question": question, "saved": saved})
        while True:
            encoded = _wire(receipt)
            inference.pending = None
            request = json.loads(turn.step(encoded))
            await publish(request.get("events", ()))
            # Record a synchronous provider receipt and deliver its events
            # before yielding to cancellation. No new work has started yet.
            await asyncio.sleep(0)
            if "generate" in request:
                receipt = await inference.generate(request["generate"], steering, provider_options)
            elif "review" in request:
                receipt = await inference.review(request)
            elif request.keys() & {"preview", "approve", "claim", "reconcile", "execute"}:
                calls = request.get("execute")
                reading = calls and operations.specs[calls[0]["name"]].handler.kind == "read"
                try:
                    if reading:
                        results = await _reads(operations, calls, context)
                        receipt = dict(value=results, resultBytes=[len(_wire(value).encode()) for value in results])
                    else:
                        value = await operations.action_step(
                            request, journal, context, journal.check_deadline, operation=run_id
                        )
                        receipt = {"value": value}
                except _AccessRevoked as error:
                    if "reconcile" in request:
                        raise _ThreadError("forbidden") from error
                    if not reading and (saved is not None or not ("preview" in request or "approve" in request)):
                        raise
                    await publish(json.loads(turn.finish(False)))
                    return finish("forbidden")
            elif "proposal" in request:
                await operations.require(request["proposal"]["name"], context)
                return finish("proposal")
            elif "complete" in request:
                return finish("completed")
            else:
                # A deadline can pass during storage or before publishing a preview.
                try:
                    if "pending" in request and await journal.pending(deepcopy(request["pending"])) is not True:
                        return finish("thread_conflict")
                    return finish(request["stop"])
                except _ThreadError as error:
                    return finish(error.code)
            if request.get("steerable") and steering is not None and "failure" not in receipt:
                receipt["steer"] = steering.peek()
    except BaseException as error:
        # The provider may have run even if validation failed before turn.step.
        try:
            receipt = _wire(inference.pending) if inference.pending is not None else None
        except (TypeError, ValueError, RecursionError):
            receipt = "{}"
        events = turn.finish(isinstance(error, asyncio.CancelledError), receipt)
        _attach_usage(error, _usage(turn))
        await publish(json.loads(events))
        raise


async def _stream(run, question, options):
    queue = asyncio.Queue()
    observer = options.pop("on_event", None)

    async def publish(event):
        queue.put_nowait(event)
        if observer is not None:
            await _invoke(observer, deepcopy(event))

    task = asyncio.create_task(run(question, on_event=publish, **options))
    task.add_done_callback(lambda _: queue.put_nowait(None))
    try:
        while (event := await queue.get()) is not None and event["type"] != "run.completed":
            yield event
        result = await task
        yield {
            **(event or {"type": "run.completed", "sequence": 1}),
            "run_id": result.run_id,
            "status": result.finish_reason,
            "result": result,
        }
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        if not task.cancelled():
            task.result()  # Surface failures on early close.

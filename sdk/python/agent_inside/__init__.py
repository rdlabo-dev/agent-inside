"""Local Python host for the shared Rust turn core."""

import asyncio
import json
import uuid
from copy import copy, deepcopy

from ._contracts import Metered, ProviderFailure, Result, Usage, _attach_usage
from ._schema import _matches, _portable, _schema
from ._thread import Thread, _History, _RecoveryJournal
from ._thread import interrupt_id as _interrupt_id
from ._tools import Operations as _Operations
from ._tools import ToolKind, tool
from ._turn import Turn
from ._utils import _invoke, _optional_keyword, _wire

__all__ = ["Agent", "Metered", "ProviderFailure", "Result", "Thread", "Usage", "ToolKind", "tool"]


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


def _usage(turn, summary):
    return Usage(
        summary["inputTokens"],
        summary["outputTokens"],
        summary["totalTokens"],
        summary["cost"],
        tuple(json.loads(turn.attempts())),
    )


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


class Agent:
    """Bind a model to application tools. Plain functions are reads."""

    from ._http import handle

    def __init__(self, model, *, tools=()):
        """Use a model that generates and reviews proposals, or pass None for journal recovery alone."""
        self._storage = None
        self._model = model
        self._operations = _Operations(tools)

    def threads(self, storage):
        """Attach an exclusive conversation store to a new agent sharing this model and its tools."""
        if not callable(storage):
            raise TypeError("Expected a thread store")
        agent = copy(self)
        agent._storage = storage
        return agent

    def start_thread(self, *, scope=None):
        """Start an empty conversation. Supply a trusted owner scope when using durable storage."""
        return Thread(self, scope=scope)

    def resume_thread(self, thread_id, *, scope=None):
        """Resume a stored thread by ID under its original owner scope."""
        if not isinstance(thread_id, str) or not thread_id.strip():
            raise ValueError("Invalid thread ID")
        return Thread(self, thread_id, scope=scope)

    async def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        queue = asyncio.Queue()
        task = asyncio.create_task(self.run(question, on_event=queue.put_nowait, **options))
        task.add_done_callback(lambda _: queue.put_nowait(None))
        try:
            while (event := await queue.get()) is not None and event["type"] != "run.completed":
                yield event
            result = await task
            yield {
                **(event or {"type": "run.completed", "sequence": 1}),
                "run_id": result.run_id,
                "status": result.status,
                "result": result,
            }
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            if not task.cancelled():
                task.result()  # Surface failures on early close.

    async def run(
        self,
        question: str,
        *,
        context=None,
        instructions: str | None = None,
        output=None,
        max_steps=None,
        limit_tokens=None,
        journal=None,
        prior=(),
        max_parallel_reads=None,
        steering=None,
        operation=None,
        on_event=None,
        run_id=None,
    ) -> Result:
        """Run one turn and return its Result. Reuse the operation ID and journal to recover a write."""
        if instructions is not None and not isinstance(instructions, str):
            raise TypeError("Expected instructions text")
        run_id = str(uuid.uuid4()) if run_id is None else run_id
        if not isinstance(run_id, str) or not run_id.strip():
            raise ValueError("Expected a run ID")
        limits = {"maxSteps": max_steps, "maxTokens": limit_tokens, "maxParallelReads": max_parallel_reads}
        if any(value is not None and type(value) is not int for value in limits.values()):
            raise ValueError("invalid_limit")
        schema = _schema(output, result="answer") if output is not None else None
        catalog = [
            entry
            async for entry in self._operations.available(
                context,
                durable=isinstance(prior, _History) and prior.row is not None,
                journaled=journal is not None and operation is not None,
            )
        ]
        if isinstance(prior, _History):
            prior = await prior.open(catalog)
        turn = Turn.configured(_wire(limits), _wire(catalog))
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
                    await _invoke(on_event, {**event, "run_id": run_id})
                except asyncio.CancelledError as error:
                    cancelled = error
                except Exception:
                    pass  # Diagnostic observers cannot change dispatch.
            if cancelled is not None:
                raise cancelled
            if events:
                # A synchronous observer can also cancel the current task.
                await asyncio.sleep(0)

        saved = await _invoke(journal.load) if journal is not None else None
        try:
            return await self._drive(
                turn,
                publish,
                trace,
                question,
                journal,
                saved,
                prior,
                operation,
                steering,
                run_id,
                context,
                instructions,
                schema,
            )
        except BaseException as error:
            _attach_usage(error, _usage(turn, json.loads(turn.usage_json())))
            await publish(json.loads(turn.finish(isinstance(error, asyncio.CancelledError))))
            raise

    async def _drive(
        self,
        turn,
        publish,
        trace,
        question,
        journal,
        saved,
        prior,
        operation,
        steering,
        run_id,
        context,
        instructions,
        schema,
    ):
        # Keep host guidance out of the user question and saved dialogue.
        guidance = "\n" + instructions if instructions else ""
        history = []
        request = {}

        async def infer(fn, *args, **kwargs):
            return _unpack(await _invoke(fn, question, *args, **kwargs))

        def finish(reason):
            failure = receipt.get("failure") if reason == "unavailable" else None
            code = (
                None
                if reason in ("completed", "confirmation_required", "proposal")
                else request.get("errorCode", reason)
            )
            if failure:
                code = Turn.failure_reason(_wire(failure)) or reason
            usage = _usage(turn, request["usage"])
            return Result(
                request.get("complete"),
                reason,
                usage,
                run_id=run_id,
                output=answer if reason == "completed" and request["complete"] == accepted_text else None,
                trace=tuple(trace),
                proposal=request.get("proposal"),
                interrupt_id=(
                    _interrupt_id(request["pending"])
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
                response, usage = _unpack(await _invoke(classify, question))
            rates = getattr(self._model, "rates", None)
            if rates is not None:
                response = {**(response or {}), "rates": rates}
        if prior:
            usage["dialogue"] = {"question": question, "prior": prior}
        if operation is not None:
            usage["operation"] = operation
        if journal is not None:
            usage["journal"] = {"question": question, "saved": saved}
        while True:
            receipt = {"value": response, **usage}
            if request.get("steerable") and steering is not None and "failure" not in usage:
                receipt["steer"] = steering.peek()
            encoded = _wire(receipt)
            request = json.loads(turn.step(encoded))
            # Record a returned provider receipt before delivering cancellation.
            # No requested operation has been dispatched yet.
            await asyncio.sleep(0)
            await publish(request.get("events", ()))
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
                generate = self._model.generate
                response, usage = await infer(
                    generate,
                    **_optional_keyword(generate, "max_parallel_reads", data["maxParallelReads"]),
                    tools=deepcopy(offered),
                    system=system,
                    history=_visible(history, view["generation"]),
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
                    return deepcopy(await self._operations.read(call["name"], call["args"], context))

                response = await asyncio.gather(*(execute(call) for call in request["execute"]), return_exceptions=True)
                for result in response:
                    if isinstance(result, BaseException):
                        raise result
                usage["resultBytes"] = [len(_wire(value).encode()) for value in response]
            elif (
                "approve" in request
                and isinstance(journal, _RecoveryJournal)
                and not journal.approves(request["pending"])
            ):
                response = False
            elif any(key in request for key in ("preview", "approve", "claim", "reconcile", "execute")):
                response = await self._operations.action_step(request, journal, operation, question, context)
            elif "proposal" in request:
                await self._operations.require(request["proposal"]["name"], context)
                return finish("proposal")
            elif "complete" in request:
                return finish("completed")
            else:
                if "pending" in request and await _invoke(journal.pending, deepcopy(request["pending"])) is not True:
                    return finish("thread_conflict")
                return finish(request["stop"])

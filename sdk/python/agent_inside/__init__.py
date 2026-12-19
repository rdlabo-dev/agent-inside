"""Local Python host for the shared Rust turn core."""

import asyncio
import json
import uuid
from collections import OrderedDict
from copy import copy, deepcopy
from datetime import UTC, datetime

from ._contracts import Interrupt, Metered, ProviderFailure, Result, Usage
from ._schema import _matches, _portable, _schema
from ._thread import Thread, _dialogue, _stream, _ThreadError
from ._thread import budget_scope as _budget_scope
from ._tools import Operations as _Operations
from ._tools import ToolKind, _AccessRevoked, tool
from ._turn import Turn
from ._utils import _deadline, _invoke, _optional_keyword, _wire

__all__ = ["Agent", "Interrupt", "Metered", "ProviderFailure", "Result", "Thread", "Usage", "ToolKind", "tool"]


# None marks a ceiling applied by the host before calling the runtime.
_LIMITS = {
    "max_steps": "maxSteps",
    "max_tokens": "maxTokens",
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


class _TokenAccount:
    """Process-local token holds. Rust owns admission and settlement."""

    def __init__(
        self, accounts, *, account_id, limit_tokens=None, monthly_tokens=None, used_tokens=0, max_turn_tokens=None
    ):
        if (
            not isinstance(account_id, str)
            or not account_id.strip()
            or (limit_tokens is None) == (monthly_tokens is None)
        ):
            raise ValueError("Expected an account ID and exactly one token limit")
        month = datetime.now(UTC).strftime("%Y-%m") if monthly_tokens is not None else None
        self.scope = _wire(["tokens", account_id, monthly_tokens is not None])
        self.balance = (self.scope, month)
        self.accounts = accounts
        self.allowance = dict(
            limitTokens=monthly_tokens if month else limit_tokens, usedTokens=used_tokens, maxTurnTokens=max_turn_tokens
        )

    def update(self, change):
        result = change(self.accounts.get(self.balance))
        self.accounts[self.balance] = result["account"]
        return result


class Agent:
    """Bind a model to application tools. Plain functions are reads."""

    from ._http import handle

    def __init__(self, model, *, tools=()):
        self._storage = None
        self._accounts = {}
        self._threads = OrderedDict()
        self._running = {}
        self._model = model
        self._operations = _Operations(tools)

    def _account(self, budget):
        return _TokenAccount(self._accounts, **budget) if type(budget) is dict else budget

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
        options["budget"] = self._account(options.get("budget"))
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
        budget=None,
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
        catalog = [
            entry
            for entry in self._operations.catalog.values()
            if (entry["kind"] != "action" or journal is not None)
            and await self._operations.allowed(entry["name"], context)
        ]
        turn = Turn.configured(_wire({v: limits[k] for k, v in _LIMITS.items() if v and k in limits}), _wire(catalog))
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

        budget_scope = _budget_scope(budget) if self._operations.version is not None else None
        saved = await _invoke(journal.load) if journal is not None else None
        grant = None
        active = {}

        async def update(**data):
            def change(account):
                return json.loads(turn.budget(json.dumps(dict(account=account, id=key, **data), allow_nan=False)))

            return await _invoke(budget.update, change)

        if budget is not None and saved is None and limits.get("max_steps") != 0:
            key = str(uuid.uuid4())
            tokens_only = isinstance(budget, _TokenAccount)
            reservation = (
                await update(allowance=budget.allowance) if tokens_only else await update(policy=budget.policy)
            )
            if not reservation["granted"]:
                return Result(None, "budget_exceeded", Usage(0, 0, 0, 0), run_id=run_id, error_code="budget_exceeded")
            grant = {
                "tokens": reservation["tokens"],
                **({"tokenOnly": True} if tokens_only else {"cost": reservation["cost"]}),
            }
        try:
            return await self._drive(
                turn,
                publish,
                trace,
                question,
                journal,
                saved,
                prior,
                grant,
                active,
                steering,
                run_id,
                budget_scope,
                context,
                instructions,
                schema,
                temporary,
                provider_options,
                reads,
            )
        except BaseException as error:
            await publish(json.loads(turn.finish(isinstance(error, asyncio.CancelledError))))
            raise
        finally:
            if grant:
                settlement = asyncio.create_task(update(pending=active.get("pending")))
                # Closing the stream and cancelling close itself must both wait for the hold.
                cancelled = None
                while not settlement.done():
                    try:
                        await asyncio.shield(settlement)
                    except asyncio.CancelledError as error:
                        cancelled = cancelled or error
                settlement.result()
                if cancelled is not None:
                    raise cancelled

    async def _drive(
        self,
        turn,
        publish,
        trace,
        question,
        journal,
        saved,
        prior,
        grant,
        active,
        steering,
        run_id,
        budget_scope,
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
            active["pending"] = {}
            value, metadata = _unpack(await _invoke(fn, question, *args, **kwargs))
            active["pending"] = metadata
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
            summary = json.loads(turn.usage_summary()) if reason == "forbidden" else request["usage"]
            usage = Usage(
                summary["inputTokens"],
                summary["outputTokens"],
                summary["totalTokens"],
                summary["cost"],
                tuple(json.loads(turn.attempts())),
            )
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
                active["pending"] = {}
                response, usage = _unpack(await _invoke(classify, question))
                if grant and not usage:
                    raise ValueError("A budgeted classifier must report usage")
            rates = getattr(self._model, "rates", None)
            if rates is not None:
                response = {**(response or {}), "rates": rates}
        if grant:
            active["pending"] = usage.copy() if usage else None
            usage["grant"] = grant
        if prior:
            usage["dialogue"] = {"question": question, "prior": prior}
        if journal is not None:
            usage["operation"] = run_id
            usage["journal"] = {"question": question, "saved": saved}
            if budget_scope is not None:
                usage["journal"]["budgetScope"] = budget_scope
        while True:
            # Deliver pending cancellation before claiming or dispatching work,
            # even when the preceding callback was synchronous.
            await asyncio.sleep(0)
            receipt = {"value": response, **usage}
            if request.get("steerable") and steering is not None and "failure" not in usage:
                receipt["steer"] = steering.peek()
            encoded = _wire(receipt)
            active.clear()
            request = json.loads(turn.step(encoded))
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

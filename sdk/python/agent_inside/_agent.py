import asyncio
import json
import time
from collections.abc import Callable, Sequence
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import dataclass, replace
from typing import TypedDict, Unpack
from uuid import uuid4

from pydantic import TypeAdapter

from ._callbacks import ChoiceReviewer, resolve
from ._limits import Limit, check_request, token_count


@dataclass(frozen=True)
class Interrupt:
    preview: dict
    expires_at: int


@dataclass(frozen=True)
class Result:
    finish_reason: str
    text: str | None = None
    thread_id: str | None = None
    interrupt: Interrupt | None = None
    action_id: str | None = None
    action_status: str | None = None
    total_tokens: int | None = None
    output: object = None


def now():
    return time.time_ns() // 1_000_000


class _RunOptions(TypedDict, total=False):
    token_budget: int | None
    on_progress: Callable[[str], None] | None
    output: type | None
    images: Sequence[tuple[str, bytes]]
    instructions: str | None
    ephemeral: dict | None


class Agent:
    def __init__(self, model=None, *, reviewer=None, tools=(), storage=None, version=None):
        self.version = version
        self.storage = storage
        self.model = model
        self.reviewer = model if reviewer is None else reviewer
        self.tools = {fn.__name__: fn for fn in tools}
        if len(self.tools) != len(tools):
            raise ValueError("Duplicate tool name")

        self.actions = {name: fn for name, fn in self.tools.items() if hasattr(fn, "_prepare")}
        if model is None and not self.actions:
            raise ValueError("A model or action is required")
        if self.actions and (storage is None or not isinstance(version, str) or not version.strip()):
            raise ValueError("Actions need storage and a version")
        for name, fn in self.actions.items():
            if fn.in_chat:
                alias = "preview_" + name
                if alias in self.tools:
                    raise ValueError("Duplicate tool name")
                self.tools[alias] = fn

    def _description(self, name, fn):
        if not hasattr(fn, "_prepare"):
            return fn.__doc__
        if name in self.actions:
            return "Request a change requiring approval: " + (fn.__doc__ or name)
        return "Estimate only, without changing anything: " + (fn.__doc__ or name)

    def _spec(self, name, fn):
        return {
            "description": self._description(name, fn),
            "inputSchema": fn.inputs.model_json_schema(),
            "outputSchema": fn.outputs.json_schema(mode="serialization")
            if name == fn.__name__
            else {"type": "object", "required": ["summary", "changes"]},
        }

    async def run(self, question, *, context=None, prior=None, **options: Unpack[_RunOptions]):
        if self.model is None:
            if not isinstance(question, dict) or set(question) != {"name", "args"} or options or prior is not None:
                raise TypeError("Expected a direct action with name and args")
            return await _Thread(self, None)._request({"op": "propose", "proposal": deepcopy(question)}, context)
        if not isinstance(question, str):
            raise TypeError("Expected a question")
        if self.actions:
            return await self.thread()._request({"op": "run", "question": question}, context, prior=prior, **options)
        return await self._drive(question, context, None, None, prior=prior, **options)

    async def handle(self, scope, receive, send, *, context=None, token_budget=None, instructions=None, ephemeral=None):
        from ._http import serve

        await serve(
            self,
            scope,
            receive,
            send,
            context,
            token_budget=token_budget,
            instructions=instructions,
            ephemeral=ephemeral,
        )

    def thread(self, *, id=None):
        if self.model is None:
            if id is None:
                raise ValueError("A saved thread ID is required")
            return _ApprovalThread(self, id)
        return _ActionThread(self, id) if self.actions else Thread(self, id)

    def _visible_tools(self, context):
        return ((name, fn) for name, fn in self.tools.items() if fn._allowed(context))

    def _names(self, context):
        return [name for name, _ in self._visible_tools(context)]

    async def _drive(
        self,
        question,
        context,
        opening,
        save,
        *,
        token_budget=None,
        on_progress=None,
        output=None,
        images=(),
        instructions=None,
        ephemeral=None,
        prior=None,
    ):
        if self.model is None and (not opening or opening["op"] == "run"):
            raise TypeError("A model is required to run a question")
        if token_budget is not None and not token_count(token_budget):
            raise ValueError("Invalid token budget")
        from ._turn import Turn

        adapter = TypeAdapter(output) if output is not None else None
        options = {}
        if adapter:
            options["output"] = adapter.json_schema()
            if options["output"].get("type") != "object":
                raise TypeError("Expected object output")
        checked = []
        total_bytes = 0
        for media, data in images:
            total_bytes += len(data)
            if not isinstance(data, bytes) or not Turn.image(media, len(data), total_bytes, len(checked) + 1):
                raise ValueError("Invalid or oversized image")
            checked.append((media, data))
        images = tuple(checked)
        if images and isinstance(self.reviewer, ChoiceReviewer) and any(self._visible_tools(context)):
            return Result("error")
        question_bytes = len((question or "").encode())
        total = 0

        async def infer(method, *args, **kwargs):
            nonlocal total
            if "tools" in kwargs:
                kwargs.update(options)
            check_request(
                [args, kwargs], question_bytes=question_bytes, total=total, budget=token_budget, ensure_ascii=False
            )
            if on_progress:
                on_progress("generate" if "tools" in kwargs else "review")
            if images:
                kwargs["images"] = images
            response = await resolve(method(*args, **kwargs))
            value, tokens = response if isinstance(response, tuple) else (response, None)
            updated = total + tokens if total is not None and token_count(tokens) else None
            total = updated if token_count(updated) else None
            return value

        fields = dict(instructions=instructions, ephemeral=ephemeral, prior=prior)
        guidance = {key: value for key, value in fields.items() if value is not None}
        try:
            result = await self._loop(question, context, opening, save, infer, on_progress, adapter, guidance)
        except Limit:
            result = Result("limit")
        return replace(result, total_tokens=total)

    async def _loop(self, question, context, opening, save, infer, on_progress, adapter, guidance):
        from ._turn import Turn

        turn = Turn()
        value = {"open": opening, "guidance": guidance} if guidance else opening
        output = None
        while True:
            if opening and self._names(context) != opening["tools"]:
                raise PermissionError("Access denied")
            cmd = json.loads(turn.step(json.dumps(value, allow_nan=False)))
            if "save" in cmd:
                await save(cmd["save"])
            if "lookup" in cmd:
                fn = self.actions[cmd["lookup"]]
                if not fn._allowed(context):
                    raise PermissionError("Access denied")
                value = await fn._reconcile(context=context, action_id=cmd["actionId"])
                continue
            if "claim" in cmd:
                value = {"saved": True, "now": now()}
                continue
            if "empty" in cmd:
                return Result("completed")
            if "interrupt" in cmd:
                data = cmd["interrupt"]
                interrupt = Interrupt(data, data.pop("expiresAt"))
                return Result("interrupted", interrupt=interrupt, action_id=cmd["actionId"])
            if "preview" in cmd:
                call = cmd["preview"]
                terms, commit = await self.actions[call["name"]]._prepare(call["args"], context)
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                write = {"revision": cmd["revision"], "action_id": cmd["actionId"]}
                value = await commit(write)
                continue
            if "complete" in cmd:
                return Result(
                    "completed",
                    cmd["complete"],
                    action_status=cmd.get("status"),
                    action_id=cmd.get("actionId"),
                    output=output,
                )
            if "stop" in cmd:
                return Result(cmd["stop"])
            if "read" in cmd:
                if on_progress:
                    on_progress("read")
                call = cmd["read"]
                value = {"result": await self.tools[call["name"]]._invoke(call["args"], context)}
                continue
            value = await self._model_step(cmd, question, context, infer)
            if adapter and "generate" in cmd:
                if value is None:
                    return Result("error")
                if "text" in value:
                    try:
                        # Pydantic accepts non-finite literals and can serialize them as null.
                        raw = json.dumps(json.loads(value["text"]), allow_nan=False)
                        output = adapter.validate_json(raw, strict=True)
                        value = {"text": adapter.dump_json(output).decode()}
                    except (TypeError, ValueError):
                        return Result("error")

    async def _model_step(self, cmd, question, context, infer):
        if "screen" in cmd:
            question = cmd["screen"] + question
        history = cmd["history"]
        if any(not self.tools[row["call"]["name"]]._allowed(context) for row in history):
            raise PermissionError("Access denied")
        history = [{"user": q, "assistant": a} for q, a in cmd.get("prior", ())] + history
        if "review" in cmd:
            description = "Proposed answer"
            proposal = {"answer": cmd.get("answer")}
            if "call" in cmd:
                proposal = cmd["call"]
                fn = self.tools[proposal["name"]]
                if not fn._allowed(context):
                    raise PermissionError("Access denied")
                description = self._description(proposal["name"], fn)
            return await infer(
                self.reviewer.review,
                question,
                proposal,
                history=history,
                description=description,
                system=cmd["review"],
                **({"criteria": cmd["criteria"]} if isinstance(self.reviewer, ChoiceReviewer) else {}),
            )

        visible = dict(self._visible_tools(context))
        specs = {name: self._spec(name, fn) for name, fn in visible.items()}
        value = await infer(self.model.generate, question, tools=specs, system=cmd["generate"], history=history)
        if isinstance(value, dict) and "calls" in value:
            try:
                (call,) = value["calls"]
                visible[call["name"]].inputs.model_validate(call["args"])
                return {"calls": [{"name": call["name"], "args": call["args"]}]}
            except (ValueError, TypeError, KeyError):
                return None
        return value


class _Thread:
    def __init__(self, agent, id):
        if id is not None and (not agent.storage or not id.strip()):
            raise ValueError("Cannot reopen thread")
        self.id = str(uuid4()) if id is None else id
        self._agent = agent
        self._fresh = id is None
        self._memory = None
        self._lock = asyncio.Lock()

    @asynccontextmanager
    async def _row(self):
        if self._agent.storage:
            async with self._agent.storage(self.id) as row:
                yield await row.load(), row.save
        else:

            async def save(value):
                self._memory = value

            async with self._lock:
                yield self._memory, save

    async def _request(self, operation, context, **controls):
        async with self._row() as (saved, write):

            async def save(value):
                await write(value)
                self._fresh = False

            names = self._agent._names(context)
            opening = {
                **operation,
                "actions": {n: self._agent.actions[n].in_chat for n in names if n in self._agent.actions},
                "version": self._agent.version,
                "now": now(),
                "nextId": str(uuid4()),
                "id": self.id,
                "saved": saved,
                "fresh": self._fresh,
                "tools": names,
            }
            result = await self._agent._drive(operation.get("question"), context, opening, save, **controls)
            return result if self._fresh else replace(result, thread_id=self.id)


class Thread(_Thread):
    async def run(self, question, *, context=None, **options: Unpack[_RunOptions]):
        if "prior" in options:
            raise TypeError("Only Agent.run accepts prior")
        return await self._request({"op": "run", "question": question}, context, **options)


class _ApprovalThread(_Thread):
    async def resume(self, *, action_id, approved, context=None):
        return await self._request({"op": "resume", "decision": {"actionId": action_id, "approved": approved}}, context)

    async def restore(self, *, context=None):
        return await self._request({"op": "restore"}, context)


class _ActionThread(Thread, _ApprovalThread):
    pass

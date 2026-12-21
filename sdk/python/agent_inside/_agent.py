import asyncio
import json
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from inspect import isawaitable
from uuid import uuid4

from pydantic import TypeAdapter


@dataclass(frozen=True)
class Interrupt:
    id: str
    preview: dict
    expires_at: int


@dataclass(frozen=True)
class Result:
    finish_reason: str
    text: str | None = None
    thread_id: str | None = None
    interrupt: Interrupt | None = None
    action_status: str | None = None
    total_tokens: int | None = None
    output: object = None


async def resolve(value):
    return await value if isawaitable(value) else value


def now():
    return time.time_ns() // 1_000_000


def _token_count(value):
    return type(value) is int and 0 <= value < 2**53


class _Limit(Exception):
    pass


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

    async def run(
        self,
        question,
        *,
        context=None,
        token_budget=None,
        on_progress=None,
        output=None,
        images=(),
        instructions=None,
        ephemeral=None,
        prior=None,
    ):
        run = self.thread().run if self.actions else self._drive
        return await run(
            question,
            context=context,
            token_budget=token_budget,
            on_progress=on_progress,
            output=output,
            images=images,
            instructions=instructions,
            ephemeral=ephemeral,
            prior=prior,
        )

    async def handle(
        self, scope, receive, send, *, context=None, token_budget=None, instructions=None, ephemeral=None, prior=None
    ):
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
            prior=prior,
        )

    def thread(self, *, id=None):
        return Thread(self, id)

    def _names(self, context):
        return [name for name, fn in self.tools.items() if fn.allowed(context)]

    async def _drive(
        self,
        question,
        context,
        opening=None,
        save=None,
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
        if token_budget is not None and not _token_count(token_budget):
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
        question_bytes = len((question or "").encode())
        total = 0

        async def infer(method, *args, **kwargs):
            nonlocal total
            if "tools" in kwargs:
                kwargs.update(options)
            size = len(json.dumps([args, kwargs], ensure_ascii=False).encode())
            if not Turn.allows(question_bytes, size, total, token_budget):
                raise _Limit
            if on_progress:
                on_progress("generate" if "tools" in kwargs else "review")
            if images:
                kwargs["images"] = images
            response = await resolve(method(*args, **kwargs))
            value, tokens = response if isinstance(response, tuple) else (response, None)
            updated = total + tokens if total is not None and _token_count(tokens) else None
            total = updated if _token_count(updated) else None
            return value

        fields = dict(instructions=instructions, ephemeral=ephemeral, prior=prior)
        guidance = {key: value for key, value in fields.items() if value is not None}
        try:
            result = await self._loop(question, context, opening, save, infer, on_progress, adapter, guidance)
        except _Limit:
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
                if not fn.allowed(context):
                    raise PermissionError("Access denied")
                value = await fn._reconcile(context=context, idempotency_key=cmd["idempotencyKey"])
                continue
            if "claim" in cmd:
                value = {"saved": True, "now": now()}
                continue
            if "empty" in cmd:
                return Result("completed")
            if "interrupt" in cmd:
                data = cmd["interrupt"]
                interrupt = Interrupt(data.pop("interruptId"), data, data.pop("expiresAt"))
                return Result("interrupted", interrupt=interrupt)
            if "preview" in cmd:
                call = cmd["preview"]
                terms, commit = await self.actions[call["name"]]._prepare(call["args"], context)
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                write = {"expected_version": cmd["expectedVersion"], "idempotency_key": cmd["idempotencyKey"]}
                value = await commit(write)
                continue
            if "complete" in cmd:
                return Result("completed", cmd["complete"], action_status=cmd.get("status"), output=output)
            if "stop" in cmd:
                return Result(cmd["stop"])
            if "read" in cmd:
                if on_progress:
                    on_progress("read")
                call = cmd["read"]
                value = {"result": await self.tools[call["name"]].invoke(call["args"], context)}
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
            question = cmd["screen"] + "\nUser request: " + question
        history = cmd["history"]
        if any(not self.tools[row["call"]["name"]].allowed(context) for row in history):
            raise PermissionError("Access denied")
        history = [{"user": q, "assistant": a} for q, a in cmd.get("prior", ())] + history
        if "review" in cmd:
            description = "Proposed answer"
            proposal = {"answer": cmd.get("answer")}
            if "call" in cmd:
                proposal = cmd["call"]
                fn = self.tools[proposal["name"]]
                if not fn.allowed(context):
                    raise PermissionError("Access denied")
                description = self._description(proposal["name"], fn)
            return await infer(
                self.reviewer.review,
                question,
                proposal,
                history=history,
                description=description,
                system=cmd["review"],
            )

        visible = {name: fn for name, fn in self.tools.items() if fn.allowed(context)}
        specs = {
            name: {
                "description": self._description(name, fn),
                "inputSchema": fn.inputs.model_json_schema(),
                "outputSchema": fn.outputs.json_schema(mode="serialization")
                if name == fn.__name__
                else {"type": "object", "required": ["summary", "changes"]},
            }
            for name, fn in visible.items()
        }
        value = await infer(self.model.generate, question, tools=specs, system=cmd["generate"], history=history)
        if isinstance(value, dict) and "calls" in value:
            try:
                (call,) = value["calls"]
                visible[call["name"]].inputs.model_validate(call["args"])
                return {"calls": [{"name": call["name"], "args": call["args"]}]}
            except (ValueError, TypeError, KeyError):
                return None
        return value


class Thread:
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

    async def run(
        self,
        question,
        *,
        context=None,
        token_budget=None,
        on_progress=None,
        output=None,
        images=(),
        instructions=None,
        ephemeral=None,
        prior=None,
    ):
        return await self._request(
            "run",
            context,
            question,
            token_budget=token_budget,
            on_progress=on_progress,
            output=output,
            images=images,
            instructions=instructions,
            ephemeral=ephemeral,
            prior=prior,
        )

    async def resume(self, *, interrupt_id, approved, context=None):
        return await self._request("resume", context, decision={"interruptId": interrupt_id, "approved": approved})

    async def restore(self, *, context=None):
        return await self._request("restore", context)

    async def propose(self, name, args, *, context=None):
        return await self._request("propose", context, proposal={"name": name, "args": args})

    async def _propose(self, name, args, context, approve):
        offer = await self.propose(name, args, context=context)
        if not offer.interrupt:
            return offer
        interrupt_id = offer.interrupt.id
        approved = await resolve(approve(thread_id=self.id, interrupt=offer.interrupt, context=context))
        if type(approved) is not bool:
            raise TypeError("Expected a host decision")
        return await self.resume(interrupt_id=interrupt_id, approved=approved, context=context)

    async def _request(self, op, context, question=None, decision=None, proposal=None, **controls):
        async with self._row() as (saved, write):

            async def save(value):
                await write(value)
                self._fresh = False

            names = self._agent._names(context)
            opening = {
                "op": op,
                "decision": decision,
                "proposal": proposal,
                "actions": {n: self._agent.actions[n].in_chat for n in names if n in self._agent.actions},
                "version": self._agent.version,
                "now": now(),
                "nextId": str(uuid4()),
                "id": self.id,
                "saved": saved,
                "fresh": self._fresh,
                "question": question,
                "tools": names,
            }
            result = await self._agent._drive(question, context, opening, save, **controls)
            return result if self._fresh else replace(result, thread_id=self.id)

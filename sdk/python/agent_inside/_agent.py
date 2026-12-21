import asyncio
import json
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from inspect import isawaitable
from uuid import uuid4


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


async def resolve(value):
    return await value if isawaitable(value) else value


def now():
    return time.time_ns() // 1_000_000


class Agent:
    def __init__(self, model, *, tools=(), storage=None, version=None):
        self.version = version
        self.storage = storage
        self.model = model
        self.tools = {fn.__name__: fn for fn in tools}
        if len(self.tools) != len(tools):
            raise ValueError("Duplicate tool name")

        self.actions = {name: fn for name, fn in self.tools.items() if hasattr(fn, "_perform")}
        if self.actions and (storage is None or not isinstance(version, str) or not version.strip()):
            raise ValueError("Actions need storage and a version")
        for name, fn in self.actions.items():
            if fn.in_chat:
                alias = "preview_" + name
                if alias in self.tools:
                    raise ValueError("Duplicate tool name")
                self.tools[alias] = fn

    def _description(self, name, fn):
        if not hasattr(fn, "_perform"):
            return fn.__doc__
        if name in self.actions:
            return "Request a change requiring approval: " + (fn.__doc__ or name)
        return "Estimate only, without changing anything: " + (fn.__doc__ or name)

    async def run(self, question, *, context=None):
        if self.actions:
            return await self.thread().run(question, context=context)
        return await self._drive(question, context)

    def thread(self, *, id=None):
        return Thread(self, id)

    def _names(self, context):
        return sorted(name for name, fn in self.tools.items() if fn.allowed(context))

    async def _drive(self, question, context, opening=None, save=None):
        from ._turn import Turn

        turn = Turn()
        value = opening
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
                status = (
                    await resolve(fn._reconcile(context=context, idempotency_key=cmd["idempotencyKey"]))
                    if fn._reconcile
                    else "unknown"
                )
                value = {"status": status}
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
                terms = await self.actions[call["name"]]._perform(call["args"], context)
                value = {"terms": terms, "now": now()}
                continue
            if "execute" in cmd:
                call = cmd["execute"]
                write = {"expected_version": cmd["expectedVersion"], "idempotency_key": cmd["idempotencyKey"]}
                value = {"status": await self.actions[call["name"]]._perform(call["args"], context, write)}
                continue
            if "complete" in cmd:
                return Result("completed", cmd["complete"], action_status=cmd.get("status"))
            if "stop" in cmd:
                return Result(cmd["stop"])
            if "read" in cmd:
                call = cmd["read"]
                value = {"result": await self.tools[call["name"]].invoke(call["args"], context)}
                continue
            history = cmd["history"]
            if any(not self.tools[row["call"]["name"]].allowed(context) for row in history):
                raise PermissionError("Access denied")
            history = [{"user": q, "assistant": a} for q, a in cmd.get("prior", ())] + history
            if "review" in cmd:
                call = cmd["call"]
                fn = self.tools[call["name"]]
                if not fn.allowed(context):
                    raise PermissionError("Access denied")
                value = await resolve(
                    self.model.review(
                        question,
                        call,
                        history=history,
                        description=self._description(call["name"], fn),
                        system=cmd["review"],
                    )
                )
                continue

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
            value = await resolve(
                self.model.generate(question, tools=specs, system=cmd["generate"], history=history)
            )
            if isinstance(value, dict) and "calls" in value:
                try:
                    (call,) = value["calls"]
                    visible[call["name"]].inputs.model_validate(call["args"])
                    value = {"calls": [{"name": call["name"], "args": call["args"]}]}
                except (ValueError, TypeError, KeyError):
                    value = None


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

    async def run(self, question, *, context=None):
        return await self._request("run", context, question)

    async def resume(self, *, interrupt_id, approved, context=None):
        return await self._request(
            "resume", context, decision={"interruptId": interrupt_id, "approved": approved}
        )

    async def restore(self, *, context=None):
        result = await self._request("restore", context)
        if result.finish_reason == "outcome_unknown":
            return "outcome_unknown"
        return result.interrupt or result.action_status

    async def _request(self, op, context, question=None, decision=None):
        async with self._row() as (saved, write):

            async def save(value):
                await write(value)
                self._fresh = False

            names = self._agent._names(context)
            opening = {
                "op": op,
                "decision": decision,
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
            result = await self._agent._drive(question, context, opening, save)
            return replace(result, thread_id=self.id)

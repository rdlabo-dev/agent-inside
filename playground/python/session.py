import importlib
import json
from contextlib import asynccontextmanager
from time import perf_counter

from agent_inside import Agent


class Session:
    def __init__(self, source, infer=None):
        self.source = source
        self.infer = infer
        module = importlib.import_module(source)
        self.tools = module.tools
        self.snapshot = None
        self.booking = module.Booking() if source == "tables" and infer is None else None
        chat_tools = self.tools
        if self.booking:
            self.update = module.update
            chat_tools = [*self.tools, self.update]
        self.storage = self.store if self.booking or source == "walkthrough" else None
        self.agent = Agent(self, tools=chat_tools, version="1" if self.storage else None)
        self.thread = self.agent.thread()

    @asynccontextmanager
    async def store(self, key):
        yield self

    async def load(self):
        return self.snapshot

    async def save(self, snapshot):
        self.snapshot = snapshot

    async def definitions(self):
        result = []
        for fn in self.tools:
            if not hasattr(fn, "_invoke") or fn.enabled is None or not fn._allowed(None):
                continue
            schema = fn.outputs.json_schema(mode="serialization")
            if schema.get("type") != "object":
                schema = {"type": "object", "properties": {"result": schema}, "required": ["result"]}
            result.append(
                dict(
                    name=fn.__name__,
                    description=fn.__doc__,
                    inputSchema=fn.inputs.model_json_schema(),
                    outputSchema=schema,
                    annotations={"readOnlyHint": True},
                )
            )
        return json.dumps(result)

    async def request(self, **data):
        reply = json.loads(await self.infer(json.dumps(data)))
        return (reply["value"], reply["tokens"])

    async def generate(self, question, *, tools, history, system):
        self.trace["model"] = [dict(name=name, **tool) for name, tool in tools.items()]
        results = [history[-1]["result"]] if history and "result" in history[-1] else None
        if results:
            self.trace["result"] = results[0]
            self.trace["events"].append(dict(type="tool.completed"))
        if self.infer is not None:
            return await self.request(question=question, history=history, tools=self.trace["model"], system=system)
        if self.call.get("needsStock") and not any(row.get("assistant") == self.call["stockAnswer"] for row in history):
            raise ValueError("Missing history")
        if self.call.get("response"):
            text = self.call["response"]
        elif not results:
            args = (
                {"sku": self.call["wrongSku"]} if self.call.get("wrongSku") and not self.trace["reviews"] else self.args
            )
            return ({"calls": [{"name": self.name, "args": args}]}, 7)
        elif self.source == "tables":
            text = " or ".join(results[0]) if results[0] else "No tables available tonight."
        elif self.name == "preview_reserve":
            after = results[0]["changes"]["available"]["after"]
            text = f"Reserving one would leave {after} bottles. Nothing was saved."
        elif self.name == "shortage":
            text = f"{results[0]['sku']}: {results[0]['missing']} more needed."
        else:
            text = f"{results[0]['count']} {self.args['sku']} bottles in stock."
        return ({"text": text}, 7)

    async def review(self, question, proposal, *, system, description, history):
        if "args" in proposal:
            self.trace["args"] = proposal["args"]
        state = dict(question=question, proposal=proposal, history=history)
        if self.infer is None:
            wrong = self.call.get("wrongSku") and proposal.get("args", {}).get("sku") == self.call["wrongSku"]
            verdict = ("arguments" if wrong else "accept", 1)
        else:
            verdict = await self.request(**state, system=system, description=description)
        self.trace["reviews"].append(dict(state=state, decision=verdict[0]))
        return verdict

    async def ask(self, question, call="{}"):
        self.call = json.loads(call)
        self.args, self.name = self.call.get("args"), self.call.get("name")
        self.trace = dict(model=[], reviews=[], events=[])
        started = perf_counter()
        if self.call.get("reprice"):
            self.booking.change_price()
        if self.call.get("actionId"):
            reply = await self.agent.run(
                {"approve" if self.call["approved"] else "reject": self.call["actionId"]},
                context=self.booking,
                storage=self.storage,
            )
        else:
            reply = await self.thread.run(
                question,
                context=self.booking,
                storage=self.storage,
                token_budget=0 if self.call.get("exhausted") else 12000,
                on_progress=lambda stage: self.trace["events"].append(dict(type=stage + ".started")),
            )
        self.trace["events"].append(
            dict(type="run.completed", totalTokens=reply.total_tokens, durationMs=(perf_counter() - started) * 1000)
        )
        self.trace.update(actionId=reply.action_id, actionStatus=reply.action_status)
        if self.name == "update":
            self.trace["booking"] = dict(
                tool=self.update.id,
                saved=self.booking.saved,
                writes=len(self.booking.receipts),
            )
        if reply.finish_reason == "pending":
            self.trace["result"] = dict(summary=reply.summary, changes=reply.changes)
        answer = reply.text or {
            "pending": "Confirmation required. No action taken.",
        }.get(reply.finish_reason, "Run failed. Check provider settings or start a new conversation.")
        self.trace.update(answer=answer, finishReason=reply.finish_reason, usage=dict(total_tokens=reply.total_tokens))
        return json.dumps(self.trace)

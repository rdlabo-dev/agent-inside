import asyncio
import importlib
import json
from time import perf_counter

from agent_inside import Agent, AgentError, memory_storage


class Session:
    def __init__(self, source, infer=None):
        self.source = source
        self.infer = infer
        module = importlib.import_module(source)
        self.tools = module.tools
        self.store = memory_storage()
        self.booking = module.Booking() if source == "tables" and infer is None else None
        chat_tools = self.tools
        if self.booking:
            self.update_booking = module.update_booking
            chat_tools = [*self.tools, self.update_booking]

        self.agent = Agent(self, logger=self, tools=chat_tools, version="1")
        self.thread_id = None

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

    async def generate(self, question, *, tools, history, system):
        await asyncio.sleep(0)
        available = [dict(name=name, **tool) for name, tool in tools.items()]
        if available:
            self.trace["model"] = available
        results = [history[-1]["result"]] if history and "result" in history[-1] else None
        if results:
            self.trace["result"] = results[0]
            self.trace["events"].append(dict(type="tool.completed", name=self.name))
        if self.infer is not None:
            request = dict(question=question, history=history, tools=available, system=system)
            reply = json.loads(await self.infer(json.dumps(request)))
            value = reply["value"]
            if value.get("calls"):
                self.trace["args"] = value["calls"][0]["args"]
            return value, reply["tokens"]
        if self.call.get("needsStock") and not any(row.get("assistant") == self.call["stockAnswer"] for row in history):
            raise ValueError("Missing history")
        if self.call.get("response"):
            text = self.call["response"]
        elif not results:
            args = {} if self.call.pop("missingSku", False) else self.args
            self.trace["args"] = args
            return ({"calls": [{"name": self.name, "args": args}]}, 7)
        elif self.source == "tables":
            text = " or ".join(results[0]) if results[0] else "No tables available tonight."
        elif self.name == "estimate":
            after = results[0]["available"]
            text = f"Reserving one would leave {after} bottles. Nothing was saved."
        elif self.name == "shortage":
            text = f"{results[0]['sku']}: {results[0]['missing']} more needed."
        else:
            text = f"{results[0]['count']} {self.args['sku']} bottles in stock."
        return ({"text": text}, 7)

    def log(self, level, message, *, extra):
        entry = extra["agent_inside"]
        if entry["event"] == "turn":
            self.turn = entry

    async def ask(self, question, call="{}"):
        self.call = json.loads(call)
        self.args, self.name = self.call.get("args"), self.call.get("name")
        # The shared mock uses the TypeScript name. Python registers the function by its own name.
        changing_booking = self.name == "updateBooking"
        if changing_booking:
            self.name = self.update_booking.__name__
        self.trace = dict(model=[], events=[])
        started = perf_counter()
        if self.call.get("reprice"):
            self.booking.change_price()
        self.turn = {}
        reply = None
        try:
            if self.call.get("actionId"):
                reply = await self.agent.run(
                    action_id=self.call["actionId"],
                    action="approve" if self.call["approved"] else "reject",
                    context=self.booking,
                    storage=self.store,
                )
            else:
                streamed = self.agent.stream(
                    question,
                    thread_id=self.thread_id,
                    context=self.booking,
                    storage=self.store,
                    token_budget=0 if self.call.get("exhausted") else 12000,
                )
                async for event in streamed.stream:
                    if event["type"] == "progress":
                        self.trace["events"].append(dict(type=event["stage"] + ".started"))
                reply = await streamed.result
            self.thread_id = reply.thread_id or self.thread_id
        except AgentError as error:
            if error.reason != "limit":
                raise
        total = self.turn.get("totalTokens")
        reason = self.turn["finishReason"]
        self.trace["events"].append(
            dict(type="run.completed", totalTokens=total, durationMs=(perf_counter() - started) * 1000)
        )
        self.trace.update(actionId=reply.action_id if reply else None, actionStatus=self.turn.get("actionStatus"))
        if changing_booking:
            self.trace["booking"] = dict(
                tool=self.update_booking.id,
                saved=self.booking.saved,
                writes=len(self.booking.receipts),
            )
        if reply and reply.status == "pending":
            self.trace["result"] = dict(summary=reply.summary, changes=reply.changes)
        answer = (reply.output if reply else None) or {
            "pending": "Confirmation required. No action taken.",
        }.get(reason, "Run failed. Check provider settings or start a new conversation.")
        self.trace.update(answer=answer, finishReason=reason, usage=dict(total_tokens=total))
        return json.dumps(self.trace)

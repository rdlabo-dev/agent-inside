"""Adapt a chat completions client's create method. The caller owns the connection."""

import json

from ._agent import _Limit, resolve


def chat(create, *, model):
    def messages(system, question, history):
        rows = [{"role": "system", "content": system}]
        for entry in history:
            if "user" in entry:
                rows.extend(
                    [
                        {"role": "user", "content": entry["user"]},
                        {"role": "assistant", "content": entry["assistant"]},
                    ]
                )
        rows.append({"role": "user", "content": question})
        for i, entry in enumerate(history):
            if "call" not in entry:
                continue
            ref = f"read{i}"
            fn = {"name": entry["call"]["name"], "arguments": json.dumps(entry["call"]["args"])}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            rows.append({"role": "tool", "tool_call_id": ref, "content": json.dumps(entry["result"])})
        return rows

    async def request(rows, **options):
        from ._turn import Turn

        payload = dict(model=model, messages=rows, **options)
        if not Turn.allows(0, len(json.dumps(payload).encode()), None, None):
            raise _Limit
        response = await resolve(create(**payload))
        tokens = getattr(getattr(response, "usage", None), "total_tokens", None)
        if not response.choices:
            return None, tokens
        choice = response.choices[0]
        reason = getattr(choice, "finish_reason", None)
        if reason not in (None, "stop") and not (options.get("tools") and reason == "tool_calls"):
            return None, tokens
        return choice.message, tokens

    class Chat:
        async def generate(self, question, *, tools, system, history):
            functions = [
                {
                    "type": "function",
                    "function": {
                        "name": name,
                        "description": (spec["description"] or "") + "\nOutput: " + json.dumps(spec["outputSchema"]),
                        "parameters": spec["inputSchema"],
                    },
                }
                for name, spec in tools.items()
            ]
            reply, tokens = await request(
                messages(system, question, history), **({"tools": functions} if functions else {})
            )
            if reply is None:
                return None, tokens
            if not reply.tool_calls:
                return {"text": reply.content}, tokens
            try:
                return {
                    "calls": [
                        {"name": c.function.name, "args": json.loads(c.function.arguments)} for c in reply.tool_calls
                    ]
                }, tokens
            except (json.JSONDecodeError, TypeError):
                return None, tokens

        async def review(self, question, proposal, *, system, history, description):
            rows = messages(system, question, history)
            rows.append({"role": "user", "content": json.dumps({"proposal": proposal, "description": description})})
            message, tokens = await request(rows)
            verdict = None if message is None or message.tool_calls else (message.content or "").strip()
            return verdict, tokens

    return Chat()

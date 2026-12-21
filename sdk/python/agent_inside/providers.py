"""Adapt client-owned chat and decision connections."""

import json
from base64 import b64encode

from ._callbacks import ChoiceReviewer, resolve
from ._limits import check_request, token_count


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
        user = {"role": "user", "content": question}
        rows.append(user)
        for i, entry in enumerate(history):
            if "call" not in entry:
                continue
            ref = f"read{i}"
            fn = {"name": entry["call"]["name"], "arguments": json.dumps(entry["call"]["args"])}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            rows.append({"role": "tool", "tool_call_id": ref, "content": json.dumps(entry["result"])})
        return rows, user

    async def request(system, question, history, images, *, review=None, **options):
        rows, user = messages(system, question, history)
        if review is not None:
            rows.append(review)
        payload = dict(model=model, messages=rows, **options)
        check_request(payload)
        if images:
            user["content"] = [{"type": "text", "text": user["content"]}] + [
                {"type": "image_url", "image_url": {"url": f"data:{media};base64,{b64encode(data).decode()}"}}
                for media, data in images
            ]
        response = await resolve(create(**payload))
        tokens = getattr(getattr(response, "usage", None), "total_tokens", None)
        if not response.choices:
            return None, tokens
        choice = response.choices[0]
        reason = getattr(choice, "finish_reason", None)
        if reason not in (None, "stop") and not (options.get("tools") and reason == "tool_calls"):
            return None, tokens
        return (None if getattr(choice.message, "refusal", None) else choice.message), tokens

    class Chat:
        async def generate(self, question, *, tools, system, history, output=None, images=()):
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
            options = {"tools": functions} if functions else {}
            if output:
                options["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": "answer", "schema": output},
                }
            reply, tokens = await request(system, question, history, images, **options)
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

        async def review(self, question, proposal, *, system, history, description, images=()):
            review = {"role": "user", "content": json.dumps({"proposal": proposal, "description": description})}
            message, tokens = await request(system, question, history, images, review=review)
            verdict = None if message is None or message.tool_calls else (message.content or "").strip()
            return verdict, tokens

    return Chat()


def decision(resource, *, model):
    """Review text proposals with an OpenAI-compatible Decisions resource."""

    async def review(question, proposal, *, history, description, system, criteria, images=()):
        if images:
            return None
        state = dict(question=question, history=history, proposal=proposal, description=description)
        choices = [dict(value=k, description=v) for k, v in criteria.items()]
        questions = [dict(name="review", type="choice", instructions=system, choices=choices)]
        payload = dict(model=model, input=json.dumps(state, ensure_ascii=False), questions=questions)
        check_request(payload)
        result = await resolve(resource.create(**payload))
        usage = getattr(result, "usage", None)
        counts = (getattr(usage, "input_tokens", None), getattr(usage, "output_tokens", None))
        tokens = sum(counts) if all(map(token_count, counts)) else None
        answers = getattr(result, "answers", None)
        if getattr(result, "truncated", False) is not False or not isinstance(answers, list) or len(answers) != 1:
            return None, tokens
        answer = answers[0]
        if getattr(answer, "name", None) != "review" or getattr(answer, "type", None) != "choice":
            return None, tokens
        confidence = getattr(answer, "confidence", None)
        if confidence is not None and (type(confidence) not in (int, float) or not 0 <= confidence <= 1):
            return None, tokens
        choice = getattr(answer, "choice", None)
        return (choice if isinstance(choice, str) else None), tokens

    return ChoiceReviewer(review)

"""Adapt client-owned chat and decision connections."""

import json
from base64 import b64encode
from collections.abc import Callable
from typing import Any

from ._callbacks import ChoiceReviewer, ReviewAdapter, resolve
from ._limits import check_request
from ._limits import usage as add_tokens
from ._types import _Chat, _Provider


def _description(spec):
    from ._turn import Turn

    return Turn.describe(
        spec["description"] or "", json.dumps(spec["outputSchema"], ensure_ascii=False, separators=(",", ":"))
    )


def _chat_file(index, *, media_type, data, filename=None):
    encoded = b64encode(data).decode("ascii")
    if media_type.startswith("image/"):
        return {"type": "image_url", "image_url": {"url": f"data:{media_type};base64,{encoded}"}}
    if media_type in ("audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3"):
        fmt = "wav" if media_type.endswith("wav") else "mp3"
        return {"type": "input_audio", "input_audio": {"format": fmt, "data": encoded}}
    if media_type == "application/pdf":
        return {
            "type": "file",
            "file": {
                "filename": filename or f"document-{index + 1}.pdf",
                "file_data": f"data:{media_type};base64,{encoded}",
            },
        }
    raise ValueError(f"Unsupported Chat Completions attachment: {media_type}")


def _invalid_constant(token):
    raise ValueError(token)


def chat(create: Callable[..., Any], *, model: str) -> _Chat:
    """Adapt an async chat completion function for the selected model."""
    return _chat(create, model, openai=False)


def _review_input(question, history, proposal, description, brief):
    data = {"agentBrief": brief} if brief is not None else {}
    data.update(question=question, history=history, proposal=proposal, description=description)
    return json.dumps(data, ensure_ascii=False)


def _chat(create, model, *, openai):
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
            fn = {"name": entry["call"]["name"], "arguments": json.dumps(entry["call"]["args"], ensure_ascii=False)}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            rows.append(
                {"role": "tool", "tool_call_id": ref, "content": json.dumps(entry["result"], ensure_ascii=False)}
            )
        return rows, user

    async def request(system, question, history, files, **options):
        rows, user = messages(system, question, history)
        payload = dict(model=model, messages=rows, **options)
        check_request(payload)
        if files:
            user["content"] = [{"type": "text", "text": user["content"]}] + [
                _chat_file(i, **file) for i, file in enumerate(files)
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

    class Chat(ReviewAdapter):
        async def generate(self, question, *, tools, system, history, output=None, files=()):
            functions = [
                {
                    "type": "function",
                    "function": {
                        "name": name,
                        "description": _description(spec),
                        "parameters": spec["inputSchema"],
                    },
                }
                for name, spec in tools.items()
            ]
            options = {"tools": functions} if functions else {}
            if functions and openai:
                options["parallel_tool_calls"] = False
            if output:
                options["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": "answer", "schema": output},
                }
            reply, tokens = await request(system, question, history, files, **options)
            if reply is None:
                return None, tokens
            if not reply.tool_calls:
                return {"text": reply.content}, tokens
            try:
                return {
                    "calls": [
                        {
                            "name": c.function.name,
                            "args": json.loads(c.function.arguments, parse_constant=_invalid_constant),
                        }
                        for c in reply.tool_calls
                    ]
                }, tokens
            except (ValueError, TypeError):
                return None, tokens

        async def review(
            self, question, proposal, *, system, history, description, brief=None, verdict_request="", files=()
        ):
            review = _review_input(question, history, proposal, description, brief) + verdict_request
            message, tokens = await request(system, review, [], files)
            verdict = None if message is None or message.tool_calls else (message.content or "").strip()
            return verdict, tokens

    return Chat()


def decision(resource: Any, *, model: str) -> ChoiceReviewer:
    """Review text proposals with an OpenAI-compatible Decisions resource."""

    async def ask(state, system, criteria):
        choices = [dict(value=k, description=v) for k, v in criteria.items()]
        questions = [dict(name="review", type="choice", instructions=system, choices=choices)]
        payload = dict(model=model, input=state, questions=questions)
        check_request(payload)
        result = await resolve(resource.create(**payload))
        usage = getattr(result, "usage", None)
        counts = (getattr(usage, "input_tokens", None), getattr(usage, "output_tokens", None))
        tokens = add_tokens(*counts)
        answers = getattr(result, "answers", None)
        return result, answers if isinstance(answers, list) else None, tokens

    return _choice_reviewer(ask)


def _choice_reviewer(ask):
    async def review(question, proposal, *, history, description, system, criteria, brief=None, files=()):
        if files:
            return None
        from ._turn import Turn

        state = _review_input(question, history, proposal, description, brief)
        result, answers, tokens = await ask(state, system, criteria)
        if not answers:
            return None, tokens
        if isinstance(answers, list):
            answer = answers[0]
            name = getattr(answer, "name", None)
        else:
            name, answer = next(iter(answers.items()))
        facts = {
            "truncated": getattr(result, "truncated", False),
            "count": len(answers),
            "name": name,
            "type": getattr(answer, "type", None),
            "choice": getattr(answer, "choice", None),
        }
        # Preserve explicit nulls while ignoring defaults added by the client.
        fields = getattr(answer, "model_fields_set", None)
        supplied = "confidence" in fields if fields is not None else hasattr(answer, "confidence")
        if supplied:
            facts["confidence"] = answer.confidence
        try:
            return Turn.review_choice(json.dumps(facts, allow_nan=False)), tokens
        except (TypeError, ValueError):
            return None, tokens

    return ChoiceReviewer(review)


def create_openai(client: Any) -> _Provider:
    """Bind a caller-owned OpenAI-compatible client without requiring Decisions support for chat.

    Call the returned factory with a model ID for chat or use `factory.decision_model(model)` for reviews.
    """

    class OpenAI:
        def __call__(self, model: str):
            return _chat(client.chat.completions.create, model, openai=True)

        def decision_model(self, model: str):
            return decision(client.decisions, model=model)

    return OpenAI()


def create_google(client: Any) -> _Provider:
    """Bind an async Google Gen AI client. The caller owns its lifetime.

    Call the returned factory with a model ID for chat or use `factory.decision_model(model)` for reviews.
    """

    class Google:
        def __call__(self, model: str):
            return _Gemini(client.models, model)

        def decision_model(self, model: str):
            async def ask(state, system, criteria):
                question = dict(type="choice", instructions=system, criteria=criteria)
                payload = dict(model=model, input=state, questions={"review": question})
                check_request(payload)
                result = await client.decisions.create(**payload)
                answers = result.answers or {}
                blocked = getattr(result.prompt_feedback, "block_reason", None)
                answers = answers if not blocked and isinstance(answers, dict) else None
                return result, answers, getattr(result.usage, "total_tokens", None)

            return _choice_reviewer(ask)

    return Google()


class _Gemini(ReviewAdapter):
    def __init__(self, models, model):
        self.models = models
        self.model = model

    async def _request(self, system, question, history, files, **config):
        contents = []
        for row in history:
            if "user" in row:
                contents.append(dict(role="user", parts=[dict(text=row["user"])]))
                contents.append(dict(role="model", parts=[dict(text=row["assistant"])]))
        parts = [dict(text=question)]
        # Supply verified tool results without fabricating signed model turns.
        for row in history:
            if "call" in row:
                parts.append(dict(text=json.dumps(row, ensure_ascii=False)))
        contents.append(dict(role="user", parts=parts))
        config.update(system_instruction=system, automatic_function_calling={"disable": True})
        payload = dict(model=self.model, contents=contents, config=config)
        check_request(payload)
        for file in files:
            blob = dict(mime_type=file["media_type"], data=file["data"])
            if "filename" in file:
                blob["display_name"] = file["filename"]
            parts.append(dict(inline_data=blob))
        result = await self.models.generate_content(**payload)
        tokens = getattr(result.usage_metadata, "total_token_count", None)
        if getattr(result.prompt_feedback, "block_reason", None) or len(result.candidates or []) != 1:
            return None, tokens
        candidate = result.candidates[0]
        if candidate.finish_reason != "STOP" or not candidate.content:
            return None, tokens
        output = [p for p in candidate.content.parts or [] if not p.thought]
        calls = [dict(name=p.function_call.name, args=p.function_call.args or {}) for p in output if p.function_call]
        if calls:
            return {"calls": calls}, tokens
        return {"text": "".join(p.text or "" for p in output)}, tokens

    async def generate(self, question, *, tools, system, history, output=None, files=()):
        config = {}
        if tools:
            functions = [
                dict(
                    name=name,
                    description=_description(spec),
                    parameters_json_schema=spec["inputSchema"],
                )
                for name, spec in tools.items()
            ]
            config["tools"] = [{"function_declarations": functions}]
        if output:
            config.update(response_mime_type="application/json", response_json_schema=output)
        return await self._request(system, question, history, files, **config)

    async def review(
        self, question, proposal, *, system, history, description, brief=None, verdict_request="", files=()
    ):
        review = _review_input(question, history, proposal, description, brief) + verdict_request
        reply, tokens = await self._request(system, review, [], files)
        return (reply["text"].strip() if reply and "text" in reply else None), tokens

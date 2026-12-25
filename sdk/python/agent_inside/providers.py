"""Adapt client-owned chat and decision connections."""

import contextlib
import inspect
import json
from base64 import b64encode
from collections.abc import Callable
from typing import Any

from ._callbacks import ChoiceReviewer, ReviewAdapter, resolve
from ._limits import check_request
from ._limits import usage as add_tokens
from ._types import _Chat, _Provider

_TEXT_LIMIT = 16 * 1024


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

    def _build_options(tools, output):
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
        return options

    def _parse_message(reply, tokens):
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

    try:
        _params = inspect.signature(create).parameters
        _can_stream = "stream" in _params or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in _params.values())
    except (TypeError, ValueError):
        _can_stream = True

    class Chat(ReviewAdapter):
        async def generate(self, question, *, tools, system, history, output=None, files=()):
            options = _build_options(tools, output)
            reply, tokens = await request(system, question, history, files, **options)
            return _parse_message(reply, tokens)

        async def generate_stream(
            self, question, *, tools, system, history, output=None, files=(), allow_text=False, observer=None
        ):
            if not _can_stream:
                return await self.generate(
                    question, tools=tools, system=system, history=history, output=output, files=files
                )
            options = _build_options(tools, output)
            rows, user = messages(system, question, history)
            payload = dict(model=model, messages=rows, **options)
            check_request(payload)
            if files:
                user["content"] = [{"type": "text", "text": user["content"]}] + [
                    _chat_file(i, **file) for i, file in enumerate(files)
                ]
            payload["stream"] = True
            if openai:
                payload["stream_options"] = {"include_usage": True}
            response = await resolve(create(**payload))
            if not hasattr(response, "__aiter__"):
                tokens = getattr(getattr(response, "usage", None), "total_tokens", None)
                if not getattr(response, "choices", None):
                    return None, tokens
                choice = response.choices[0]
                reason = getattr(choice, "finish_reason", None)
                if reason not in (None, "stop") and not (options.get("tools") and reason == "tool_calls"):
                    return None, tokens
                reply = None if getattr(choice.message, "refusal", None) else choice.message
                return _parse_message(reply, tokens)
            tokens = None
            finish_reason = None
            refusal = False
            text_parts = []
            text_bytes = 0
            emitted = False
            saw_tool = False
            notified_tool = False
            tool_calls = {}

            def reset():
                nonlocal emitted
                if not emitted:
                    return
                emitted = False
                if observer and observer.on_reset:
                    observer.on_reset()

            def mark_tool(tool_name=None):
                nonlocal saw_tool, notified_tool
                if not saw_tool:
                    saw_tool = True
                    reset()
                if not notified_tool and tool_name and tool_name in tools:
                    notified_tool = True
                    if observer and observer.on_progress:
                        observer.on_progress("tool", tool_name)

            async def close_stream():
                aclose = getattr(response, "aclose", None)
                if callable(aclose):
                    with contextlib.suppress(BaseException):
                        await aclose()

            try:
                async for chunk in response:
                    usage_obj = getattr(chunk, "usage", None)
                    if usage_obj is not None:
                        total = getattr(usage_obj, "total_tokens", None)
                        if total is not None:
                            tokens = total
                    choices = getattr(chunk, "choices", None)
                    if not choices:
                        continue
                    choice = choices[0]
                    reason = getattr(choice, "finish_reason", None)
                    if reason is not None:
                        finish_reason = reason
                    delta = getattr(choice, "delta", None)
                    if delta is None:
                        continue
                    if getattr(delta, "refusal", None):
                        refusal = True
                    delta_calls = getattr(delta, "tool_calls", None)
                    if delta_calls:
                        matched_name = None
                        for tc in delta_calls:
                            raw_idx = getattr(tc, "index", None)
                            idx = 0 if raw_idx is None else raw_idx
                            entry = tool_calls.setdefault(idx, {"name": "", "arguments": ""})
                            fn = getattr(tc, "function", None)
                            if fn is not None:
                                if getattr(fn, "name", None):
                                    entry["name"] += fn.name
                                if getattr(fn, "arguments", None):
                                    entry["arguments"] += fn.arguments
                            if matched_name is None and entry["name"] in tools:
                                matched_name = entry["name"]
                        mark_tool(matched_name)
                    content = getattr(delta, "content", None)
                    if content:
                        text_parts.append(content)
                        text_bytes += len(content.encode())
                        if not saw_tool and allow_text:
                            if text_bytes > _TEXT_LIMIT:
                                reset()
                                await close_stream()
                                return {"text": "".join(text_parts)}, None
                            if observer and observer.on_text:
                                observer.on_text(content)
                            emitted = True
            except BaseException:
                reset()
                await close_stream()
                raise
            if saw_tool and not notified_tool:
                notified_tool = True
                if observer and observer.on_progress:
                    observer.on_progress("tool", None)
            if refusal or (
                finish_reason not in (None, "stop") and not (options.get("tools") and finish_reason == "tool_calls")
            ):
                reset()
                return None, tokens
            if tool_calls:
                reset()
                try:
                    return {
                        "calls": [
                            {
                                "name": entry["name"],
                                "args": json.loads(entry["arguments"], parse_constant=_invalid_constant),
                            }
                            for _, entry in sorted(tool_calls.items())
                        ]
                    }, tokens
                except (ValueError, TypeError):
                    return None, tokens
            text = "".join(text_parts)
            if emitted and not text.strip():
                reset()
            return {"text": text}, tokens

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

    def _payload(self, system, question, history, files, **config):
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
        return payload

    def _config(self, tools, output):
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
        return config

    async def _request(self, system, question, history, files, **config):
        payload = self._payload(system, question, history, files, **config)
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
        return await self._request(system, question, history, files, **self._config(tools, output))

    async def generate_stream(
        self, question, *, tools, system, history, output=None, files=(), allow_text=False, observer=None
    ):
        stream_fn = getattr(self.models, "generate_content_stream", None)
        if not callable(stream_fn):
            return await self.generate(
                question, tools=tools, system=system, history=history, output=output, files=files
            )
        payload = self._payload(system, question, history, files, **self._config(tools, output))
        stream = await resolve(stream_fn(**payload))
        tokens = None
        blocked = False
        finish_reason = None
        text_parts = []
        text_bytes = 0
        calls = []
        emitted = False
        saw_tool = False

        def reset():
            nonlocal emitted
            if not emitted:
                return
            emitted = False
            if observer and observer.on_reset:
                observer.on_reset()

        def mark_tool(tool_name=None):
            nonlocal saw_tool
            if saw_tool:
                return
            saw_tool = True
            reset()
            if observer and observer.on_progress:
                observer.on_progress("tool", tool_name if tool_name in tools else None)

        async def close_stream():
            aclose = getattr(stream, "aclose", None)
            if callable(aclose):
                with contextlib.suppress(BaseException):
                    await aclose()

        try:
            async for chunk in stream:
                total = getattr(getattr(chunk, "usage_metadata", None), "total_token_count", None)
                if total is not None:
                    tokens = total
                if getattr(getattr(chunk, "prompt_feedback", None), "block_reason", None):
                    blocked = True
                candidates = getattr(chunk, "candidates", None) or []
                if len(candidates) != 1:
                    continue
                candidate = candidates[0]
                if getattr(candidate, "finish_reason", None) is not None:
                    finish_reason = candidate.finish_reason
                content = getattr(candidate, "content", None)
                for p in (content.parts or []) if content else []:
                    if getattr(p, "thought", False):
                        continue
                    if getattr(p, "function_call", None):
                        mark_tool(p.function_call.name)
                        calls.append(dict(name=p.function_call.name, args=p.function_call.args or {}))
                    elif getattr(p, "text", None):
                        text_parts.append(p.text)
                        text_bytes += len(p.text.encode())
                        if not saw_tool and allow_text:
                            if text_bytes > _TEXT_LIMIT:
                                reset()
                                await close_stream()
                                return {"text": "".join(text_parts)}, None
                            if observer and observer.on_text:
                                observer.on_text(p.text)
                            emitted = True
        except BaseException:
            reset()
            await close_stream()
            raise
        if blocked or finish_reason != "STOP":
            reset()
            return None, tokens
        if calls:
            reset()
            return {"calls": calls}, tokens
        text = "".join(text_parts)
        if emitted and not text.strip():
            reset()
        return {"text": text}, tokens

    async def review(
        self, question, proposal, *, system, history, description, brief=None, verdict_request="", files=()
    ):
        review = _review_input(question, history, proposal, description, brief) + verdict_request
        reply, tokens = await self._request(system, review, [], files)
        return (reply["text"].strip() if reply and "text" in reply else None), tokens

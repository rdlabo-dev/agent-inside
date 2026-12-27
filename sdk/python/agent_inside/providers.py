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
from ._types import Usage, _Chat, _Provider


class _StreamBuffer:
    """Shared stream text/tool/reset state across Python provider adapters."""

    def __init__(self, stream, tools, *, output, allow_text, observer):
        from ._turn import Turn

        self._text_limit = Turn.text_limit()
        self._structured = output is not None
        self._stream = stream
        self._tools = tools
        self._allow_text = allow_text
        self._observer = observer
        self.parts: list[str] = []
        self.bytes = 0
        self.emitted = False
        self.saw_tool = False
        self.notified_tool = False

    def reset(self):
        if not self.emitted:
            return
        self.emitted = False
        if self._observer and self._observer.on_reset:
            self._observer.on_reset()

    def mark_tool(self, tool_name=None):
        if not self.saw_tool:
            self.saw_tool = True
            self.reset()
        if not self.notified_tool and tool_name and tool_name in self._tools:
            self.notified_tool = True
            if self._observer and self._observer.on_tool:
                self._observer.on_tool(tool_name)

    def flush_tool_progress(self):
        if self.saw_tool and not self.notified_tool:
            self.notified_tool = True
            if self._observer and self._observer.on_tool:
                self._observer.on_tool(None)

    async def aclose(self):
        aclose = getattr(self._stream, "aclose", None)
        if callable(aclose):
            with contextlib.suppress(Exception):
                await aclose()

    def add_text(self, chunk):
        if self.saw_tool or self.bytes > self._text_limit:
            return False
        if not self._structured:
            self.bytes += len(chunk.encode())
        if self.bytes > self._text_limit:
            # Hidden text can still turn out to be a discarded tool preamble.
            self.parts.clear()
            self.reset()
            return self._allow_text or not self._tools
        self.parts.append(chunk)
        if self._allow_text:
            if self._observer and self._observer.on_text:
                self._observer.on_text(chunk)
            self.emitted = True
        return False

    def finish_text(self):
        if self.bytes > self._text_limit:
            return {"textOverflow": True}
        text = "".join(self.parts)
        if self.emitted and not text.strip():
            self.reset()
        return {"text": text}


def _description(spec):
    from ._turn import Turn

    description = spec["description"] or ""
    if "outputSchema" not in spec:
        return description
    return Turn.describe(description, json.dumps(spec["outputSchema"], ensure_ascii=False, separators=(",", ":")))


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


def _chat_usage(report):
    return Usage(
        1,
        getattr(report, "prompt_tokens", None),
        getattr(report, "completion_tokens", None),
        getattr(report, "total_tokens", None),
    )


def _gemini_usage(report):
    return Usage(
        1,
        getattr(report, "prompt_token_count", None),
        getattr(report, "candidates_token_count", None),
        getattr(report, "total_token_count", None),
    )


def _stream_usage(previous, current):
    # Reports are cumulative. A trailing empty usage block does not revoke a reported count.
    if previous is not None:
        if current.input_tokens is None:
            current.input_tokens = previous.input_tokens
        if current.output_tokens is None:
            current.output_tokens = previous.output_tokens
        if current.total_tokens is None:
            current.total_tokens = previous.total_tokens
    return current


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

        def pair(entry, ref):
            fn = {"name": entry["call"]["name"], "arguments": json.dumps(entry["call"]["args"], ensure_ascii=False)}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            rows.append(
                {"role": "tool", "tool_call_id": ref, "content": json.dumps(entry["result"], ensure_ascii=False)}
            )

        prior = 0
        for entry in history:
            if "user" in entry:
                rows.append({"role": "user", "content": entry["user"]})
                for old in entry.get("previousReads", []):
                    pair(old, f"previous{prior}")
                    prior += 1
                rows.append({"role": "assistant", "content": entry["assistant"]})
        user = {"role": "user", "content": question}
        rows.append(user)
        for i, entry in enumerate(history):
            if "call" in entry:
                pair(entry, f"read{i}")
        return rows, user

    def _build_payload(system, question, history, files, options):
        rows, user = messages(system, question, history)
        payload = dict(model=model, messages=rows, **options)
        check_request(payload)
        if files:
            user["content"] = [{"type": "text", "text": user["content"]}] + [
                _chat_file(i, **file) for i, file in enumerate(files)
            ]
        return payload

    def _extract_message(response, options):
        tokens = _chat_usage(getattr(response, "usage", None))
        if not getattr(response, "choices", None):
            return None, tokens
        choice = response.choices[0]
        reason = getattr(choice, "finish_reason", None)
        if reason not in (None, "stop") and not (options.get("tools") and reason == "tool_calls"):
            return None, tokens
        return (None if getattr(choice.message, "refusal", None) else choice.message), tokens

    async def request(system, question, history, files, **options):
        payload = _build_payload(system, question, history, files, options)
        return _extract_message(await resolve(create(**payload)), options)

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
        async def _generate(self, question, *, tools, system, history, output=None, files=()):
            options = _build_options(tools, output)
            reply, tokens = await request(system, question, history, files, **options)
            return _parse_message(reply, tokens)

        async def _generate_stream(
            self, question, *, tools, system, history, output=None, files=(), allow_text=False, observer=None
        ):
            if not _can_stream:
                return await self._generate(
                    question, tools=tools, system=system, history=history, output=output, files=files
                )
            options = _build_options(tools, output)
            payload = _build_payload(system, question, history, files, options)
            payload["stream"] = True
            if openai:
                payload["stream_options"] = {"include_usage": True}
            response = await resolve(create(**payload))
            if not hasattr(response, "__aiter__"):
                return _parse_message(*_extract_message(response, options))
            tokens = None
            finish_reason = None
            refusal = False
            tool_calls = {}
            buf = _StreamBuffer(response, tools, output=output, allow_text=allow_text, observer=observer)

            try:
                async for chunk in response:
                    usage_obj = getattr(chunk, "usage", None)
                    if usage_obj is not None:
                        tokens = _stream_usage(tokens, _chat_usage(usage_obj))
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
                        buf.mark_tool(matched_name)
                    content = getattr(delta, "content", None)
                    if content and buf.add_text(content):
                        if refusal or finish_reason not in (None, "stop"):
                            return None, tokens
                        return buf.finish_text(), None
            except BaseException:
                buf.reset()
                raise
            finally:
                await buf.aclose()
            if (
                finish_reason is None
                or (finish_reason == "tool_calls" and not tool_calls)
                or (finish_reason == "stop" and tool_calls)
            ):
                buf.reset()
                raise RuntimeError("Incomplete model stream")
            buf.flush_tool_progress()
            if refusal or (finish_reason != "stop" and not (options.get("tools") and finish_reason == "tool_calls")):
                buf.reset()
                return None, tokens
            if tool_calls:
                buf.reset()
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
            return buf.finish_text(), tokens

        async def _review(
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
        tokens = Usage(1, *counts, add_tokens(*counts))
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
                report = getattr(result, "usage", None)
                return (
                    result,
                    answers,
                    Usage(
                        1,
                        getattr(report, "total_input_tokens", None),
                        getattr(report, "total_output_tokens", None),
                        getattr(report, "total_tokens", None),
                    ),
                )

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
                before = [dict(text=row["user"])]
                for pair in row.get("previousReads", []):
                    before.append(dict(text=json.dumps({"previousRead": pair}, ensure_ascii=False)))
                contents.append(dict(role="user", parts=before))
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
        tokens = _gemini_usage(getattr(result, "usage_metadata", None))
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

    async def _generate(self, question, *, tools, system, history, output=None, files=()):
        return await self._request(system, question, history, files, **self._config(tools, output))

    async def _generate_stream(
        self, question, *, tools, system, history, output=None, files=(), allow_text=False, observer=None
    ):
        stream_fn = getattr(self.models, "generate_content_stream", None)
        if not callable(stream_fn):
            return await self._generate(
                question, tools=tools, system=system, history=history, output=output, files=files
            )
        payload = self._payload(system, question, history, files, **self._config(tools, output))
        stream = await resolve(stream_fn(**payload))
        tokens = None
        blocked = False
        finish_reason = None
        calls = []
        buf = _StreamBuffer(stream, tools, output=output, allow_text=allow_text, observer=observer)

        try:
            async for chunk in stream:
                report = getattr(chunk, "usage_metadata", None)
                if report is not None:
                    tokens = _stream_usage(tokens, _gemini_usage(report))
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
                        buf.mark_tool(p.function_call.name)
                        calls.append(dict(name=p.function_call.name, args=p.function_call.args or {}))
                    elif getattr(p, "text", None) and buf.add_text(p.text):
                        if blocked or finish_reason not in (None, "STOP"):
                            return None, tokens
                        return buf.finish_text(), None
        except BaseException:
            buf.reset()
            raise
        finally:
            await buf.aclose()
        if finish_reason is None and not blocked:
            buf.reset()
            raise RuntimeError("Incomplete model stream")
        buf.flush_tool_progress()
        if blocked or finish_reason != "STOP":
            buf.reset()
            return None, tokens
        if calls:
            buf.reset()
            return {"calls": calls}, tokens
        return buf.finish_text(), tokens

    async def _review(
        self, question, proposal, *, system, history, description, brief=None, verdict_request="", files=()
    ):
        review = _review_input(question, history, proposal, description, brief) + verdict_request
        reply, tokens = await self._request(system, review, [], files)
        return (reply["text"].strip() if reply and "text" in reply else None), tokens

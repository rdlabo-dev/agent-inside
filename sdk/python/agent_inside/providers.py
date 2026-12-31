"""Adapt client-owned chat connections."""

import contextlib
import inspect
import json
from base64 import b64encode
from collections.abc import Callable
from copy import deepcopy
from typing import Any

from ._callbacks import ChatAdapter, _CalculatedRead, _IncompleteResponse, resolve
from ._limits import _InvalidUsage, check_request, usage
from ._types import Usage, _Chat, _Provider


class _StreamBuffer:
    """Shared stream text/tool/reset state across Python provider adapters."""

    def __init__(self, stream, tools, parse_usage, *, output, allow_text, observer):
        from ._turn import Turn

        self._text_limit = Turn.text_limit()
        self._structured = output is not None
        self._stream = stream
        self._tools = tools
        self._allow_text = allow_text
        self._observer = observer
        self.parts: list[str] = []
        self.bytes = 0
        self.input_bytes = 0
        self.saw_tool = False
        self.notified_tool = False
        self.response_id = None
        self.finish_reason = None
        self._parse_usage = parse_usage
        self._reported = {}
        self.final_usage = None
        self.tokens = None

    def choice(self, choices, response_id, report):
        # Never merge a late choice or another response into a completed call.
        if response_id is not None:
            if self.response_id not in (None, response_id):
                raise self.incomplete()
            self.response_id = response_id
        choice = None
        if choices:
            if self.finish_reason is not None:
                raise self.incomplete()
            choice = _single_choice(choices, stream=self)
            self.finish_reason = getattr(choice, "finish_reason", None)
        # Usage can also arrive on its own after the last choice.
        if report is not None:
            first = self.tokens is None
            self.tokens = self._parse_usage(self._reported, report)
            # Earlier partial reports alone cannot establish final usage on early exit.
            if self.finish_reason is not None and (
                self.final_usage is not None
                or (self.tokens if first else self._parse_usage({}, report)).total_tokens is not None
            ):
                self.final_usage = self.tokens
        return choice

    def incomplete(self):
        return _IncompleteResponse(self.final_usage, stream=True)

    def reset(self):
        if not self.parts:
            return
        self.parts.clear()
        if self._allow_text and self._observer and self._observer.on_reset:
            self._observer.on_reset()

    def mark_tool(self, tool_name=None):
        if not self.saw_tool:
            self.saw_tool = True
            self.reset()
        if not self.notified_tool and tool_name and tool_name in self._tools:
            self.notified_tool = True
            if self._observer and self._observer.on_tool:
                self._observer.on_tool(tool_name)

    def finish(self, *, complete, accepted):
        if not complete:
            self.reset()
            raise self.incomplete()
        if self.saw_tool and not self.notified_tool:
            self.notified_tool = True
            if self._observer and self._observer.on_tool:
                self._observer.on_tool(None)
        if not accepted:
            self.reset()
        return accepted

    async def aclose(self):
        aclose = getattr(self._stream, "aclose", None)
        if callable(aclose):
            with contextlib.suppress(Exception):
                await aclose()

    def add_input(self, call_id, name, arguments, count):
        # Bound tool names, IDs and arguments even if the provider never finishes.
        for part in (call_id, name, arguments):
            if part is not None:
                self.input_bytes += len(str(part).encode("utf-8", "surrogatepass"))
        # Empty fragments can still allocate one entry per distinct call index.
        if max(self.input_bytes, count) <= self._text_limit:
            return False
        self.reset()
        return True

    def add_text(self, chunk):
        if self.saw_tool or self.bytes > self._text_limit:
            return False
        if not self._structured:
            self.bytes += len(chunk.encode())
        if self.bytes > self._text_limit:
            # Hidden text can still turn out to be a discarded tool preamble.
            self.reset()
            return self._allow_text or not self._tools
        if self._allow_text and self._observer and self._observer.on_text:
            self._observer.on_text(chunk)
        self.parts.append(chunk)
        return False

    def finish_text(self):
        if self.bytes > self._text_limit:
            return {"textOverflow": True}
        return {"text": "".join(self.parts)}


def _compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _description(spec):
    from ._turn import Turn

    description = spec["description"] or ""
    if "outputSchema" not in spec:
        return description
    return Turn.describe(description, _compact_json(spec["outputSchema"]))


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


def _usage(reported, report, inputs, outputs, total):
    from ._turn import Turn

    # Each report is cumulative. Keep earlier components, including the largest total.
    # Only an omitted total can be inferred from the component counts.
    invalid = reported.setdefault("invalid", set())
    for key in (*inputs, *outputs, total):
        value = getattr(report, key, None)
        if value is None:
            continue
        if usage(0, value) is None:
            invalid.add(key)
            continue
        invalid.discard(key)
        if value < reported.get(key, 0):
            continue
        if key != total and value == reported.get(key):
            continue
        reported[key] = value
        reported["partial"] = key != total

    def count(base, extra=None):
        # An extra count alone cannot establish the sum.
        if base in invalid or extra in invalid:
            return None
        # Each count was checked on receipt. Only adding two counts can overflow.
        if extra not in reported:
            return reported.get(base)
        return usage(reported.get(base), reported[extra])

    incoming, outgoing = count(*inputs), count(*outputs)
    if invalid:
        return _InvalidUsage(1, incoming, outgoing, None)
    known = reported.get(total)
    if incoming is None or outgoing is None:
        # Gemini may report extra work without the corresponding base count.
        minimum = sum(reported.get(key, 0) for key in (*inputs, *outputs))
        if reported.get("partial") or minimum > (known or 0):
            known = None
    known = Turn.reported_tokens(incoming, outgoing, known)
    return Usage(1, incoming, outgoing, known)


def _chat_usage(reported, report):
    return _usage(reported, report, ("prompt_tokens",), ("completion_tokens",), "total_tokens")


def _gemini_usage(reported, report):
    return _usage(
        reported,
        report,
        ("prompt_token_count", "tool_use_prompt_token_count"),
        ("candidates_token_count", "thoughts_token_count"),
        "total_token_count",
    )


def _single_choice(choices, *, stream=None, usage=None):
    # Never complete a tool call with a finish signal from another candidate.
    if len(choices) == 1:
        index = getattr(choices[0], "index", None)
        if index is None or (type(index) is int and index == 0):
            return choices[0]
    raise stream.incomplete() if stream else _IncompleteResponse(usage)


def _gemini_call(call, *, stream=None, usage=None):
    # Only complete calls can omit args and use the tool's defaults.
    if getattr(call, "partial_args", None) or getattr(call, "will_continue", False):
        raise stream.incomplete() if stream else _IncompleteResponse(usage)
    return dict(name=call.name, args={} if call.args is None else call.args)


def _blocked(feedback):
    reason = getattr(feedback, "block_reason", None)
    return bool(reason) and reason not in ("BLOCK_REASON_UNSPECIFIED", "BLOCKED_REASON_UNSPECIFIED")


def _parse_calls(calls):
    from ._turn import Turn

    parsed = []
    try:
        for name, raw in calls:
            if not isinstance(raw, str) or not Turn.valid_model_json(raw):
                return None
            parsed.append({"name": name, "args": json.loads(raw)})
    except (ValueError, RecursionError):
        return None
    return {"calls": parsed}


def chat(create: Callable[..., Any], *, model: str) -> _Chat:
    """Adapt an async chat completion function for the selected model."""
    return _chat(create, model, openai=False)


def _chat(create, model, *, openai):
    def messages(system, question, history):
        rows = [{"role": "system", "content": system}]

        def pair(entry, ref):
            fn = {"name": entry["call"]["name"], "arguments": _compact_json(entry["call"]["args"])}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            result = entry["result"]
            # Chat flattens both text and JSON results into one string.
            if isinstance(result, _CalculatedRead):
                content = str(result)
            else:
                content = f"'{result}'" if isinstance(result, str) else _compact_json(result)
            rows.append({"role": "tool", "tool_call_id": ref, "content": content})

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

    def _build_payload(system, question, history, files, options, limits):
        rows, user = messages(system, question, history)
        payload = dict(model=model, messages=rows, **options)
        check_request(payload, **(limits or {}))
        if files:
            user["content"] = [{"type": "text", "text": user["content"]}] + [
                _chat_file(i, **file) for i, file in enumerate(files)
            ]
        return payload

    def _inconsistent(reason, calls, message):
        # The adapter supports tool_calls only. Never treat a legacy call as a text reply.
        if getattr(message, "function_call", None) is not None:
            return True
        return reason in ("stop", "function_call") if calls else reason == "tool_calls"

    def _finished(reason, options):
        return reason == "stop" or (reason == "tool_calls" and bool(options.get("tools")))

    def _parse_message(response, options):
        tokens = _chat_usage({}, getattr(response, "usage", None))
        if not getattr(response, "choices", None):
            return None, tokens
        choice = _single_choice(response.choices, usage=tokens)
        reason = getattr(choice, "finish_reason", None)
        message = getattr(choice, "message", None)
        calls = getattr(message, "tool_calls", None)
        # The OpenAI client can distinguish an explicit null from an omitted finish reason.
        if reason is None and "finish_reason" in getattr(choice, "model_fields_set", ()):
            raise _IncompleteResponse(tokens)
        if _inconsistent(reason, calls, message):
            raise _IncompleteResponse(tokens)
        if reason is not None and not _finished(reason, options):
            return None, tokens
        if message is None or getattr(message, "refusal", None):
            return None, tokens
        if not calls:
            return {"text": message.content}, tokens
        return _parse_calls(_message_calls(message)), tokens

    def _build_options(tools, output):
        functions = [
            {
                "type": "function",
                "function": {
                    "name": name,
                    "description": _description(spec),
                    "parameters": deepcopy(spec["inputSchema"]),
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
        return options

    def _message_calls(reply):
        for call in reply.tool_calls:
            yield call.function.name, call.function.arguments

    def _stream_calls(parts):
        for _, entry in sorted(parts.items()):
            yield entry["name"], entry["arguments"]

    try:
        _params = inspect.signature(create).parameters
        _can_stream = "stream" in _params or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in _params.values())
    except (TypeError, ValueError):
        _can_stream = True

    class Chat(ChatAdapter):
        async def _generate(self, question, *, tools, system, history, output=None, files=(), _limits=None):
            options = _build_options(tools, output)
            payload = _build_payload(system, question, history, files, options, _limits)
            return _parse_message(await resolve(create(**payload)), options)

        async def _generate_stream(
            self,
            question,
            *,
            tools,
            system,
            history,
            output=None,
            files=(),
            allow_text=False,
            observer=None,
            _limits=None,
        ):
            if not _can_stream:
                return await self._generate(
                    question, tools=tools, system=system, history=history, output=output, files=files, _limits=_limits
                )
            options = _build_options(tools, output)
            options["stream"] = True
            if openai:
                options["stream_options"] = {"include_usage": True}
            payload = _build_payload(system, question, history, files, options, _limits)
            response = await resolve(create(**payload))
            if not hasattr(response, "__aiter__"):
                return _parse_message(response, options)
            refusal = False
            tool_calls = {}
            buf = _StreamBuffer(response, tools, _chat_usage, output=output, allow_text=allow_text, observer=observer)

            try:
                async for chunk in response:
                    choice = buf.choice(
                        getattr(chunk, "choices", None), getattr(chunk, "id", None), getattr(chunk, "usage", None)
                    )
                    if choice is None:
                        continue
                    delta = getattr(choice, "delta", None)
                    if getattr(delta, "refusal", None):
                        refusal = True
                    delta_calls = getattr(delta, "tool_calls", None)
                    if delta_calls:
                        matched_name = None
                        for tc in delta_calls:
                            raw_idx = getattr(tc, "index", None)
                            idx = 0 if raw_idx is None else raw_idx
                            if type(idx) is not int or idx < 0:
                                raise buf.incomplete()
                            entry = tool_calls.setdefault(idx, {"name": "", "arguments": ""})
                            # Later deltas can omit the ID but cannot switch to another call.
                            call_id = getattr(tc, "id", None)
                            opening = None if "id" in entry else call_id
                            if call_id is not None and entry.setdefault("id", call_id) != call_id:
                                raise buf.incomplete()
                            fn = getattr(tc, "function", None)
                            name = getattr(fn, "name", None) or ""
                            arguments = getattr(fn, "arguments", None) or ""
                            if buf.add_input(opening, name, arguments, len(tool_calls)):
                                return {"textOverflow": True}, buf.final_usage
                            entry["name"] += name
                            entry["arguments"] += arguments
                            if matched_name is None and entry["name"] in tools:
                                matched_name = entry["name"]
                        buf.mark_tool(matched_name)
                    if _inconsistent(buf.finish_reason, tool_calls, delta):
                        raise buf.incomplete()
                    content = getattr(delta, "content", None)
                    if content and buf.add_text(content):
                        if refusal or buf.finish_reason not in (None, "stop"):
                            return None, buf.tokens
                        return buf.finish_text(), buf.final_usage
            except BaseException:
                buf.reset()
                raise
            finally:
                await buf.aclose()
            reason = buf.finish_reason
            if not buf.finish(complete=reason is not None, accepted=not refusal and _finished(reason, options)):
                return None, buf.tokens
            if tool_calls:
                return _parse_calls(_stream_calls(tool_calls)), buf.tokens
            return buf.finish_text(), buf.tokens

    return Chat()


def create_openai(client: Any) -> _Provider:
    """Bind a caller-owned OpenAI-compatible client. Call the returned factory with a model ID."""

    def select(model: str):
        return _chat(client.chat.completions.create, model, openai=True)

    return select


def create_google(client: Any) -> _Provider:
    """Bind a caller-owned async Google Gen AI client. Call the returned factory with a model ID."""

    def select(model: str):
        return _Gemini(client.models, model)

    return select


class _Gemini(ChatAdapter):
    def __init__(self, models, model):
        self.models = models
        self.model = model

    def _payload(self, system, question, history, files, config, limits):
        contents = []
        for row in history:
            if "user" in row:
                before = [dict(text=row["user"])]
                for pair in row.get("previousReads", []):
                    before.append(dict(text=_compact_json({"previousRead": pair})))
                contents.append(dict(role="user", parts=before))
                contents.append(dict(role="model", parts=[dict(text=row["assistant"])]))
        parts = [dict(text=question)]
        # Supply verified tool results without fabricating signed model turns.
        for row in history:
            if "call" in row:
                parts.append(dict(text=_compact_json(row)))
        contents.append(dict(role="user", parts=parts))
        config.update(system_instruction=system, automatic_function_calling={"disable": True})
        payload = dict(model=self.model, contents=contents, config=config)
        check_request(payload, **(limits or {}))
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
                    parameters_json_schema=deepcopy(spec["inputSchema"]),
                )
                for name, spec in tools.items()
            ]
            config["tools"] = [{"function_declarations": functions}]
        if output:
            config.update(response_mime_type="application/json", response_json_schema=output)
        return config

    async def _generate(self, question, *, tools, system, history, output=None, files=(), _limits=None):
        payload = self._payload(system, question, history, files, self._config(tools, output), _limits)
        result = await self.models.generate_content(**payload)
        tokens = _gemini_usage({}, getattr(result, "usage_metadata", None))
        if _blocked(result.prompt_feedback) or not result.candidates:
            return None, tokens
        candidate = _single_choice(result.candidates, usage=tokens)
        if candidate.finish_reason != "STOP" or not candidate.content:
            return None, tokens
        output = [p for p in candidate.content.parts or [] if not p.thought]
        calls = [_gemini_call(p.function_call, usage=tokens) for p in output if p.function_call]
        if calls:
            return {"calls": calls}, tokens
        return {"text": "".join(p.text or "" for p in output)}, tokens

    async def _generate_stream(
        self, question, *, tools, system, history, output=None, files=(), allow_text=False, observer=None, _limits=None
    ):
        stream_fn = getattr(self.models, "generate_content_stream", None)
        if not callable(stream_fn):
            return await self._generate(
                question, tools=tools, system=system, history=history, output=output, files=files, _limits=_limits
            )
        payload = self._payload(system, question, history, files, self._config(tools, output), _limits)
        stream = await resolve(stream_fn(**payload))
        blocked = False
        calls = []
        buf = _StreamBuffer(stream, tools, _gemini_usage, output=output, allow_text=allow_text, observer=observer)

        try:
            async for chunk in stream:
                if _blocked(getattr(chunk, "prompt_feedback", None)):
                    blocked = True
                candidate = buf.choice(
                    getattr(chunk, "candidates", None),
                    getattr(chunk, "response_id", None),
                    getattr(chunk, "usage_metadata", None),
                )
                if candidate is None:
                    continue
                content = getattr(candidate, "content", None)
                for p in (content.parts or []) if content else []:
                    if getattr(p, "thought", False):
                        continue
                    if getattr(p, "function_call", None):
                        call = _gemini_call(p.function_call, stream=buf)
                        call_id = getattr(p.function_call, "id", None)
                        args = _compact_json(call["args"])
                        if buf.add_input(call_id, call["name"], args, len(calls) + 1):
                            return {"textOverflow": True}, buf.final_usage
                        calls.append(call)
                        buf.mark_tool(call["name"])
                    elif getattr(p, "text", None) and buf.add_text(p.text):
                        if blocked or buf.finish_reason not in (None, "STOP"):
                            return None, buf.tokens
                        return buf.finish_text(), buf.final_usage
        except BaseException:
            buf.reset()
            raise
        finally:
            await buf.aclose()
        reason = buf.finish_reason
        if not buf.finish(complete=reason is not None or blocked, accepted=not blocked and reason == "STOP"):
            return None, buf.tokens
        if calls:
            return {"calls": calls}, buf.tokens
        return buf.finish_text(), buf.tokens

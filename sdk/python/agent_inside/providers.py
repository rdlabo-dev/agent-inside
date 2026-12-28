"""Adapt client-owned chat connections."""

import contextlib
import inspect
import json
import math
import re
from base64 import b64encode
from collections.abc import Callable
from typing import Any

from ._callbacks import ChatAdapter, _IncompleteResponse, resolve
from ._limits import check_request, usage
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
        self.input_bytes = 0
        self.saw_tool = False
        self.notified_tool = False
        self.response_id = None
        self.finish_reason = None

    def choice(self, choices, response_id):
        # Later chunks can omit the ID, but cannot complete another response.
        if self.finish_reason is not None:
            raise RuntimeError("Incomplete model stream")
        if response_id is not None:
            if self.response_id is not None and self.response_id != response_id:
                raise RuntimeError("Incomplete model stream")
            self.response_id = response_id
        choice = _single_choice(choices, stream=True)
        self.finish_reason = getattr(choice, "finish_reason", None)
        return choice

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

    def add_input(self, chunk):
        # Bound tool names, IDs and arguments even if the provider never finishes.
        self.input_bytes += len(chunk.encode("utf-8", "surrogatepass"))
        if self.input_bytes <= self._text_limit:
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
        text = "".join(self.parts)
        if self._allow_text and not text.strip():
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


def _usage(reported, report, inputs, outputs, total):
    # Each report is cumulative. Keep earlier components, including the largest total.
    for key in (*inputs, *outputs, total):
        value = getattr(report, key, None)
        if type(value) is not int or value < reported.get(key, 0):
            continue
        if key != total and value == reported.get(key):
            continue
        reported[key] = value
        reported["partial"] = key != total

    def count(base, extra=None):
        # An extra count alone cannot establish the sum.
        return usage(reported.get(base), reported.get(extra, 0))

    incoming, outgoing = count(*inputs), count(*outputs)
    summed = usage(incoming, outgoing)
    known = usage(0, reported.get(total))
    if total not in reported:
        known = summed
    elif known is not None:
        if summed is not None:
            known = max(known, summed)
        elif reported["partial"] or sum(reported.get(key, 0) for key in (*inputs, *outputs)) > known:
            # A stale or inconsistent total cannot fill an incomplete breakdown.
            known = None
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


def _incomplete(stream, usage):
    return RuntimeError("Incomplete model stream") if stream else _IncompleteResponse(usage)


def _single_choice(choices, *, stream=False, usage=None):
    # Never complete a tool call with a finish signal from another candidate.
    if len(choices) == 1:
        index = getattr(choices[0], "index", None)
        if index is None or (type(index) is int and index == 0):
            return choices[0]
    raise _incomplete(stream, usage)


def _gemini_call(call, *, stream=False, usage=None):
    # Only complete calls can omit args and use the tool's defaults.
    if getattr(call, "partial_args", None) or getattr(call, "will_continue", False):
        raise _incomplete(stream, usage)
    return dict(name=call.name, args={} if call.args is None else call.args)


def _blocked(feedback):
    reason = getattr(feedback, "block_reason", None)
    return bool(reason) and reason not in ("BLOCK_REASON_UNSPECIFIED", "BLOCKED_REASON_UNSPECIFIED")


def _json_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _require(condition):
    if not condition:
        raise RuntimeError("Incomplete model stream")


_PATH_SEGMENT = re.compile(r"\.([^.\[\]]+)|\[(\d+)\]")


def _segments(path):
    return [int(index) if index else name for name, index in _PATH_SEGMENT.findall(path)]


def _set_partial(args, path, has_value, value):
    """Apply one Gemini partial argument and return the added JSON. Reject dropped or overwritten values."""
    suffix = path[-2:] if not has_value and path.endswith(("[]", "{}")) else ""
    path = path.removesuffix(suffix)
    if path == "$" and not has_value:
        return ""
    _require(re.fullmatch(r"\$\.[^.\[\]]+(\.[^.\[\]]+|\[\d+\])*", path))
    segments = _segments(path)
    node, added = args, []
    for depth, key in enumerate(segments):
        if isinstance(node, list):
            if isinstance(key, str):
                _require(re.fullmatch(r"0|[1-9][0-9]*", key))
                key = int(key)
            _require(key <= len(node))
            found = key < len(node)
        else:
            _require(isinstance(node, dict))
            key = str(key)
            found = key in node
        last = depth == len(segments) - 1
        if found:
            _require(not (last and has_value))
            node = node[key]
            continue
        if last and has_value:
            child = value
        else:
            array = suffix == "[]" if last else type(segments[depth + 1]) is int
            child = [] if array else {}
        added.append("," if isinstance(node, list) else f",{_json_text(key)}:")
        added.append(_json_text(child))
        if isinstance(node, list):
            node.append(child)
        else:
            node[key] = child
        node = child
    if suffix:
        _require(isinstance(node, list if suffix == "[]" else dict))
    return "".join(added)


class _GeminiCalls:
    """Assemble streamed Gemini function calls. Continuations belong to the open named call."""

    def __init__(self, buf):
        self._buf = buf
        self._open = None
        self.calls = []

    @property
    def incomplete(self):
        return self._open is not None

    def add(self, call):
        """Return True when the tool input exceeds the limit."""
        name = getattr(call, "name", None)
        args = getattr(call, "args", None)
        fragments = getattr(call, "partial_args", None)
        more = bool(getattr(call, "will_continue", False))
        call_id = getattr(call, "id", None)
        if name is not None and fragments is None and not more:
            complete = _gemini_call(call, stream=True)
            if self._buf.add_input((call_id or "") + name + _json_text(complete["args"])):
                return True
            self.calls.append(complete)
            self._buf.mark_tool(name)
            return False
        _require(args is None)
        if name is not None:
            _require(self._open is None)
            if self._buf.add_input((call_id or "") + name):
                return True
            self._open = {"name": name, "id": None, "args": {}, "paths": set(), "string": None}
            self._buf.mark_tool(name)
        current = self._open
        _require(current is not None)
        if call_id is not None:
            _require(current["id"] in (None, call_id))
            current["id"] = call_id
        for fragment in fragments or []:
            more_fragments = bool(getattr(fragment, "will_continue", False))
            if self._buf.add_input(self._apply(current, fragment, more_fragments)):
                return True
            more = more or more_fragments
        if not more:
            _require(current["string"] is None)
            self.calls.append({"name": current["name"], "args": current["args"]})
            self._open = None
        return False

    def _apply(self, current, fragment, more):
        raw = getattr(fragment, "json_path", None)
        _require(isinstance(raw, str))
        path = re.sub(r"\[(\d+)\]", r".\1", raw)
        values = [
            value
            for key in ("string_value", "number_value", "bool_value")
            if (value := getattr(fragment, key, None)) is not None
        ]
        if getattr(fragment, "null_value", None) is not None:
            values.append(None)
        _require(len(values) <= 1)
        value = values[0] if values else None
        if type(value) is float:
            _require(math.isfinite(value))
            # The client types every number as float. Keep whole numbers as JSON integers.
            if value.is_integer() and abs(value) < 1e21:
                value = int(value)
        if current["string"] is not None:
            _require(path == current["string"] and (not values or isinstance(value, str)))
            if not more:
                current["string"] = None
            if not values:
                return ""
            *parents, key = _segments(raw)
            node = current["args"]
            for parent in parents:
                node = node[int(parent) if isinstance(node, list) else str(parent)]
            node[int(key) if isinstance(node, list) else str(key)] += value
            return _json_text(value)[1:-1]
        if values or not more:
            _require(not (values and path in current["paths"]))
            current["paths"].add(path)
            if isinstance(value, str) and more:
                current["string"] = path
        return _set_partial(current["args"], raw, bool(values), value)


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
            fn = {"name": entry["call"]["name"], "arguments": json.dumps(entry["call"]["args"], ensure_ascii=False)}
            rows.append({"role": "assistant", "tool_calls": [{"type": "function", "id": ref, "function": fn}]})
            result = entry["result"]
            # Chat flattens both text and JSON results into one string.
            content = f"'{result}'" if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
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

    def _parse_message(response, options):
        tokens = _chat_usage({}, getattr(response, "usage", None))
        if not getattr(response, "choices", None):
            return None, tokens
        choice = _single_choice(response.choices, usage=tokens)
        reason = getattr(choice, "finish_reason", None)
        message = getattr(choice, "message", None)
        calls = getattr(message, "tool_calls", None)
        # The OpenAI client can distinguish an explicit null from an omitted finish reason.
        if calls and reason is None and "finish_reason" in getattr(choice, "model_fields_set", ()):
            raise _IncompleteResponse(tokens)
        if _inconsistent(reason, calls, message):
            raise _IncompleteResponse(tokens)
        if reason not in (None, "stop") and not (options.get("tools") and reason == "tool_calls"):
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
            tokens = None
            reported = {}
            refusal = False
            tool_calls = {}
            buf = _StreamBuffer(response, tools, output=output, allow_text=allow_text, observer=observer)

            try:
                async for chunk in response:
                    usage_obj = getattr(chunk, "usage", None)
                    if usage_obj is not None:
                        tokens = _chat_usage(reported, usage_obj)
                    choices = getattr(chunk, "choices", None)
                    if not choices:
                        continue
                    choice = buf.choice(choices, getattr(chunk, "id", None))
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
                                raise RuntimeError("Incomplete model stream")
                            entry = tool_calls.setdefault(idx, {"name": "", "arguments": ""})
                            # Later deltas can omit the ID but cannot switch to another call.
                            call_id = getattr(tc, "id", None)
                            opening = "" if "id" in entry else str(call_id or "")
                            if call_id is not None and entry.setdefault("id", call_id) != call_id:
                                raise RuntimeError("Incomplete model stream")
                            fn = getattr(tc, "function", None)
                            name = getattr(fn, "name", None) or ""
                            arguments = getattr(fn, "arguments", None) or ""
                            entry["name"] += name
                            entry["arguments"] += arguments
                            if buf.add_input(opening + name + arguments):
                                return {"textOverflow": True}, None
                            if matched_name is None and entry["name"] in tools:
                                matched_name = entry["name"]
                        buf.mark_tool(matched_name)
                    if _inconsistent(buf.finish_reason, tool_calls, delta):
                        raise RuntimeError("Incomplete model stream")
                    content = getattr(delta, "content", None)
                    if content and buf.add_text(content):
                        if refusal or buf.finish_reason not in (None, "stop"):
                            return None, tokens
                        return buf.finish_text(), None
            except BaseException:
                buf.reset()
                raise
            finally:
                await buf.aclose()
            if buf.finish_reason is None:
                buf.reset()
                raise RuntimeError("Incomplete model stream")
            buf.flush_tool_progress()
            if refusal or (
                buf.finish_reason != "stop" and not (options.get("tools") and buf.finish_reason == "tool_calls")
            ):
                buf.reset()
                return None, tokens
            if tool_calls:
                return _parse_calls(_stream_calls(tool_calls)), tokens
            return buf.finish_text(), tokens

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
                    parameters_json_schema=spec["inputSchema"],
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
        tokens = None
        reported = {}
        blocked = False
        buf = _StreamBuffer(stream, tools, output=output, allow_text=allow_text, observer=observer)
        calls = _GeminiCalls(buf)

        try:
            async for chunk in stream:
                report = getattr(chunk, "usage_metadata", None)
                if report is not None:
                    tokens = _gemini_usage(reported, report)
                if _blocked(getattr(chunk, "prompt_feedback", None)):
                    blocked = True
                candidates = getattr(chunk, "candidates", None) or []
                if not candidates:
                    continue
                candidate = buf.choice(candidates, getattr(chunk, "response_id", None))
                content = getattr(candidate, "content", None)
                for p in (content.parts or []) if content else []:
                    if getattr(p, "thought", False):
                        continue
                    if getattr(p, "function_call", None):
                        if calls.add(p.function_call):
                            return {"textOverflow": True}, None
                    elif getattr(p, "text", None) and buf.add_text(p.text):
                        if blocked or buf.finish_reason not in (None, "STOP"):
                            return None, tokens
                        return buf.finish_text(), None
        except BaseException:
            buf.reset()
            raise
        finally:
            await buf.aclose()
        if (buf.finish_reason is None or calls.incomplete) and not blocked:
            buf.reset()
            raise RuntimeError("Incomplete model stream")
        buf.flush_tool_progress()
        if blocked or buf.finish_reason != "STOP":
            buf.reset()
            return None, tokens
        if calls.calls:
            return {"calls": calls.calls}, tokens
        return buf.finish_text(), tokens

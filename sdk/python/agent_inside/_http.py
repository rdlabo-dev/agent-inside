"""Optional Starlette response adapter. The host supplies all trusted options."""

import json
from contextlib import aclosing

from ._thread import _ThreadConflict, _ThreadUnavailable

_ERRORS = {
    "invalid_request": (400, "Invalid request."),
    "method_not_allowed": (405, "Use POST for assistant requests."),
    "unsupported_media_type": (415, "Unsupported request or attachment media type."),
    "forbidden": (403, "Access denied."),
    "thread_not_found": (404, "Thread not found."),
    "version_conflict": (409, "The record changed. Request a fresh preview."),
    "thread_conflict": (409, "Thread already exists."),
    "exhausted": (422, "Could not complete this request. Please clarify your question."),
    "budget_exceeded": (429, "The token budget has been exhausted."),
    "rate_limited": (429, "Too many requests. Please try again shortly."),
    "unavailable": (503, "Assistant unavailable."),
    "cancelled": (499, "Request cancelled."),
    "internal_error": (500, "Assistant request failed."),
}


def _failure(result):
    # Provider reasons are diagnostics. Never let one impersonate a local error.
    if result.finish_reason == "unavailable":
        return "rate_limited" if result.error_code == "rate_limit" else "unavailable"
    if result.error_code is not None:
        return result.error_code if result.error_code in _ERRORS else "internal_error"
    return None


def _event(name, payload):
    return f"event: {name}\ndata: {json.dumps(payload, allow_nan=False)}\n\n"


def _stream_error(code):
    status, message = _ERRORS[code]
    return _event("error", dict(status=status, code=code, message=message))


async def handle(
    self, request, *, thread_id=..., scope=None, output=None, serialize=None, serialize_proposal=None, **options
):
    """Handle a Starlette POST containing a message and return JSON or a server-sent event stream."""
    from starlette.responses import JSONResponse, StreamingResponse

    headers = {"Cache-Control": "no-store"}

    def error(code, *, status=None):
        default, message = _ERRORS[code]
        if default == 405:
            headers["Allow"] = "POST"
        return JSONResponse({"code": code, "message": message}, status_code=status or default, headers=headers)

    if request.method != "POST":
        return error("method_not_allowed")
    if output is not None and not callable(serialize):
        raise TypeError("Select the public fields of a structured response with serialize")
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        return error("unsupported_media_type")
    raw = bytearray()
    async for part in request.stream():
        if len(raw) + len(part) > 1024 * 1024:
            return error("invalid_request", status=413)
        raw.extend(part)
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        return error("invalid_request")
    if (
        not isinstance(body, dict)
        or set(body) != {"message"}
        or not isinstance(body["message"], str)
        or not body["message"].strip()
    ):
        return error("invalid_request")

    def public(result):
        meta = {"threadId": result.thread_id, "usage": {"totalTokens": result.usage.total_tokens}}
        if result.interrupt is not None:
            interrupt = result.interrupt
            meta["interrupt"] = {**interrupt.preview, "interruptId": interrupt.id, "expiresAt": interrupt.expires_at}
            data = {"text": interrupt.preview["summary"]}
        elif result.proposal is not None:
            data = {"proposal": serialize_proposal(result.proposal) if serialize_proposal else None}
        elif output is not None:
            data = serialize(result.output)
        else:
            data = {"text": result.text, "finishReason": result.finish_reason}
        return {"data": data, "meta": meta}

    target = self if thread_id is None else self.thread(id=None if thread_id is ... else thread_id, scope=scope)
    question = body["message"]

    def reply(result):
        code = _failure(result)
        return error(code) if code else JSONResponse(public(result), headers=headers)

    try:
        if "text/event-stream" not in request.headers.get("accept", "").lower():
            return reply(await target.run(question, output=output, **options))

        # Delay the HTTP headers until actual progress. Admission and lookup
        # failures still have an HTTP status even when the client requests SSE.
        stream = target.run_streamed(question, output=output, **options)
        initial = []
        async for event in stream:
            if "result" in event:
                await stream.aclose()
                return reply(event["result"])
            initial.append(event["type"])
            if event["type"] != "run.started":
                break
    except _ThreadUnavailable:
        return error("thread_not_found")
    except _ThreadConflict:
        return error("thread_conflict")
    except Exception:
        return error("internal_error")

    async def events():
        try:
            async with aclosing(stream):
                for kind in initial:
                    yield _event("progress", {"stage": kind})
                async for event in stream:
                    if "result" not in event:
                        yield _event("progress", {"stage": event["type"]})
                        continue
                    result = event["result"]
                    if code := _failure(result):
                        yield _stream_error(code)
                    else:
                        yield _event("reply", public(result))
                    return
        except Exception:
            yield _stream_error("internal_error")

    return StreamingResponse(events(), media_type="text/event-stream", headers=headers)

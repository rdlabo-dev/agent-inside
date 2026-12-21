"""Optional Starlette response adapter. The host supplies all trusted options."""

import asyncio
import json
import math
import re
from contextlib import aclosing

from ._http_errors import HTTP_ERRORS
from ._thread import _valid_decision
from ._utils import _deadline, _nonblank, _TurnTimeout

# The Python journal additionally distinguishes a stale record revision.
_ERRORS = {**HTTP_ERRORS, "version_conflict": (409, "The record changed. Request a fresh preview.")}


def _accepts_events(accept):
    # Explicit SSE only. More specific JSON preferences override wildcards.
    offers = {}
    entries = re.sub(r'"(?:[^"\\]|\\.)*"', '""', accept.lower()).split(",")
    for index, entry in enumerate(entries):
        media, *params = (part.strip() for part in entry.split(";"))
        weight = next((p[2:] for p in params if p.startswith("q=")), "1")
        quality = float(weight) if re.fullmatch(r"0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?", weight) else 0
        offers.setdefault(media, (quality, -index))
    events = offers.get("text/event-stream")
    if not events or not events[0]:
        return False
    for media in ("application/json", "application/*", "*/*"):
        if media in offers:
            return events > offers[media]
    return True


def _failure(result):
    # Provider reasons are diagnostics. Never let one impersonate a local error.
    if result._runtime_reason == "unavailable":
        return "rate_limited" if result.error_code == "rate_limit" else "unavailable"
    if result.error_code is not None:
        return result.error_code if result.error_code in _ERRORS else "internal_error"
    return None


def _event(name, payload):
    return f"event: {name}\ndata: {json.dumps(payload, allow_nan=False)}\n\n"


def _stream_error(code):
    status, message = _ERRORS[code]
    return _event("error", dict(status=status, code=code, message=message))


def _public(result, output, serialize, serialize_proposal):
    meta = {"threadId": result.thread_id, "usage": {"totalTokens": result.usage.total_tokens}}
    if result.action_status:
        meta["actionStatus"] = result.action_status
    if result.interrupt is not None:
        interrupt = result.interrupt
        meta["interrupt"] = interrupt.to_dict()
        data = {"text": interrupt.preview["summary"]}
    elif result.proposal is not None:
        data = {"proposal": serialize_proposal(result.proposal) if serialize_proposal else None}
    elif output is not None:
        data = serialize(result.output)
    else:
        data = {"text": result.text, "finishReason": result.finish_reason}
    return {"data": data, "meta": meta}


async def handle(
    self,
    request,
    *,
    thread_id: str | None = None,
    session: dict | None = None,
    output=None,
    serialize=None,
    serialize_proposal=None,
    **options,
):
    """Pass a session to start a chat or an authorized ID to continue one. Versioned agents always use a thread."""
    if "prior" in options:
        raise TypeError("Use run with external history")
    if "scope" in options:
        raise TypeError("Authorize the thread ID before calling handle")
    from starlette.responses import JSONResponse, StreamingResponse

    if session is not None:
        if not isinstance(session, dict) or thread_id is not None:
            raise TypeError("Supply a mutable chat session or a thread ID")
        thread_id = session.get("thread_id")
    if thread_id is not None and not isinstance(thread_id, str):
        raise TypeError("Invalid thread ID")
    headers = {"Cache-Control": "no-store"}

    def error(code, *, status=None):
        if code == "thread_not_found" and session is not None:
            session.pop("thread_id", None)
        default, message = _ERRORS[code]
        if code == "method_not_allowed":
            headers["Allow"] = "POST"
        return JSONResponse({"code": code, "message": message}, status_code=status or default, headers=headers)

    if request.method != "POST":
        return error("method_not_allowed")
    if output is not None and not callable(serialize):
        raise TypeError("Select the public fields of a structured response with serialize")
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        return error("unsupported_media_type")
    raw = bytearray()
    try:
        async with _deadline(options) as deadline:
            async for part in request.stream():
                if len(raw) + len(part) > 1024 * 1024:
                    return error("invalid_request", status=413)
                raw.extend(part)
    except _TurnTimeout:
        return error("cancelled")
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        return error("invalid_request")
    if not isinstance(body, dict):
        return error("invalid_request")
    if isinstance(thread_id, str) and not thread_id.strip():
        return error("thread_not_found")
    decision = body.keys() == {"interruptId", "approved"}
    if decision:
        if (
            not isinstance(thread_id, str)
            or not self._operations.supports_approvals
            or output is not None
            or not _valid_decision(body["interruptId"], body["approved"])
        ):
            return error("invalid_request")
    elif body.keys() != {"message"} or not _nonblank(body["message"]):
        return error("invalid_request")

    start_session = session is not None and thread_id is None
    target = self.thread(id=thread_id) if start_session or thread_id is not None else self

    def reply(result):
        code = _failure(result)
        if code:
            return error(code)
        response = JSONResponse(_public(result, output, serialize, serialize_proposal), headers=headers)
        if start_session:
            session["thread_id"] = result.thread_id
        return response

    # Pass only the remaining budget to the turn, including a streamed turn.
    if deadline is not None:
        remaining = math.ceil((deadline - asyncio.get_running_loop().time()) * 1000)
        if remaining <= 0:
            return error("cancelled")
        options["limits"]["timeout_ms"] = remaining
    try:
        if decision:
            return reply(
                await target.resume(
                    interrupt_id=body["interruptId"],
                    approved=body["approved"],
                    context=options.get("context"),
                    limits=options.get("limits"),
                )
            )
        question = body["message"]
        if start_session or not _accepts_events(",".join(request.headers.getlist("accept"))):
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
    except _TurnTimeout:
        return error("cancelled")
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
                        yield _event("reply", _public(result, output, serialize, serialize_proposal))
                    return
        except _TurnTimeout:
            yield _stream_error("cancelled")
        except Exception:
            yield _stream_error("internal_error")

    return StreamingResponse(events(), media_type="text/event-stream", headers=headers)

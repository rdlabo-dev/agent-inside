"""One ASGI endpoint. The application authenticates and scopes the store before calling it."""

import asyncio
import json

from ._types import _Stop, _StreamObserver


def wire(result, restoring):
    if result is None:
        return None
    if isinstance(result, _Stop):
        error = {"error": result.reason}
        if result.limit_reason is not None:
            error["limitReason"] = result.limit_reason
        return error
    response = {"status": result.status}
    if restoring:
        response["history"] = result.history
    if result.output is not None:
        response["output"] = result.output
    if result.thread_id:
        response["threadId"] = result.thread_id
    if result.status == "pending":
        response.update(
            actionId=result.action_id,
            toolId=result.tool_id,
            summary=result.summary,
            changes=result.changes,
            expiresAt=result.expires_at,
        )
        if result.warnings is not None:
            response["warnings"] = result.warnings
    elif restoring and result.status != "outcome_unknown" and result.action_id:
        response["actionId"] = result.action_id
    return response


async def serve(agent, scope, receive, send, context, storage, **controls):
    from ._turn import Turn

    if agent._actions and storage is None:
        raise ValueError("Actions need storage")
    headers = [(key.lower(), value) for key, value in scope["headers"]]

    async def start(status, mime=b"application/json"):
        fields = [(b"content-type", mime), (b"cache-control", b"no-store")]
        if status == 405:
            fields.append((b"allow", b"POST"))
        await send(
            {
                "type": "http.response.start",
                "status": status,
                "headers": fields,
            }
        )

    async def finish(status, body=b""):
        await start(status)
        await send({"type": "http.response.body", "body": body})

    if scope.get("method") != "POST":
        return await finish(405)
    media = b",".join(value for key, value in headers if key == b"content-type")
    if Turn.media_type(media.decode("latin-1")) != "application/json":
        return await finish(415)
    accept = b",".join([value for key, value in headers if key == b"accept"] or [b"*/*"])
    stream = Turn.stream(accept.decode("latin-1"))
    if stream is None:
        return await finish(406)
    limit = Turn.body_limit()
    body = bytearray()
    while True:
        packet = await receive()
        if packet["type"] == "http.disconnect":
            return
        chunk = packet.get("body", b"")
        if len(body) + len(chunk) > limit:
            return await finish(413)
        if not packet.get("more_body"):
            break
        body.extend(chunk)
    request = Turn.chat_request(
        b"".join((body, chunk)) if body else chunk, agent._model is not None, storage is not None, bool(agent._actions)
    )
    if request is None:
        return await finish(400)
    item = json.loads(request)
    queue = asyncio.Queue()

    observer = (
        _StreamObserver(
            on_progress=lambda stage, description=None: queue.put_nowait(
                ("progress", {"stage": stage, "description": description} if description else {"stage": stage})
            ),
            on_text=lambda text: queue.put_nowait(("text", text)),
            on_reset=lambda: queue.put_nowait(("reset", None)),
        )
        if stream
        else None
    )

    async def dispatch():
        if "error" in item:
            return item
        if "question" in item:
            if "newThreadId" in item:
                controls["new_thread_id"] = item["newThreadId"]
            result = await agent._run(
                item["question"],
                thread_id=item.get("threadId"),
                context=context,
                storage=storage,
                **controls,
                _observer=observer,
            )
        elif "restore" in item:
            result = await agent._restore(item["threadId"], context=context, storage=storage)
        else:
            result = await agent._run(
                action_id=item["actionId"], action=item["action"], context=context, storage=storage
            )
        return wire(result, "restore" in item)

    async def emit(name, data):
        value = f"event: {name}\ndata: {json.dumps(data)}\n\n".encode()
        await send({"type": "http.response.body", "body": value, "more_body": True})

    if stream:
        await start(200, b"text/event-stream")
    task = asyncio.create_task(dispatch())

    async def watch_disconnect():
        while True:
            if (await receive())["type"] == "http.disconnect":
                # Notify the approval task before another ready callback can claim a write.
                task.cancel()
                return

    disconnect = asyncio.create_task(watch_disconnect())
    event = None
    try:
        while not task.done() or not queue.empty():
            while not queue.empty():
                if disconnect.done():
                    return
                name, payload = queue.get_nowait()
                await emit(name, payload)
            if task.done():
                break
            event = asyncio.create_task(queue.get())
            done, _ = await asyncio.wait([task, disconnect, event], return_when=asyncio.FIRST_COMPLETED)
            if disconnect in done:
                return
            if event in done:
                name, payload = event.result()
                await emit(name, payload)
            else:
                event.cancel()
                event = None
        try:
            data = await task
        except Exception:
            data = {"error": "error"}
        error = data.get("error") if data else None
        if not stream:
            status = Turn.chat_status(error) if error else 200
            return await finish(status, json.dumps(data).encode())
        await emit("error" if error else "result", data)
        await send({"type": "http.response.body", "body": b""})
    finally:
        tasks = [t for t in (task, disconnect, event) if t]
        for child in tasks:
            child.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

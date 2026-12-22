"""One ASGI endpoint. The application authenticates and scopes the store before calling it."""

import asyncio
import json
from uuid import UUID


def parse(body):
    item = json.loads(body)
    if not isinstance(item, dict):
        raise ValueError()
    for key in ("threadId", "actionId"):
        if key in item and (not isinstance(item[key], str) or str(UUID(item[key])) != item[key]):
            raise ValueError()
    if set(item) in ({"question"}, {"question", "threadId"}):
        if isinstance(item["question"], str) and item["question"].strip():
            return item
    if set(item) == {"threadId", "restore"} and item["restore"] is True:
        return item
    if set(item) == {"threadId", "actionId", "approved"} and type(item["approved"]) is bool:
        return item
    raise ValueError()


def wire(result):
    response = {"finishReason": result.finish_reason, "text": result.text}
    if result.thread_id:
        response["threadId"] = result.thread_id
    if result.total_tokens is not None:
        response["totalTokens"] = result.total_tokens
    if result.action_status:
        response["actionStatus"] = result.action_status
    if event := result.interrupt:
        response["actionId"] = result.action_id
        response["interrupt"] = dict(event.preview, expiresAt=event.expires_at)
    return response


async def serve(agent, scope, receive, send, context, **controls):
    from ._turn import Turn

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
    body = bytearray()
    while True:
        packet = await receive()
        if packet["type"] == "http.disconnect":
            return
        body.extend(packet.get("body", b""))
        if len(body) > 65536:
            return await finish(413)
        if not packet.get("more_body"):
            break
    try:
        item = parse(body)
    except (ValueError, RecursionError):
        return await finish(400)
    queue = asyncio.Queue()

    async def dispatch():
        if "threadId" in item and not agent.storage:
            return {"finishReason": "thread_conflict", "text": None}
        thread = agent.thread(id=item.get("threadId"))
        if "question" in item:
            target = thread if agent.storage else agent
            result = await target.run(
                item["question"].strip(),
                context=context,
                **controls,
                on_progress=queue.put_nowait if stream else None,
            )
        elif not agent.actions:
            return {"finishReason": "thread_conflict", "text": None}
        elif "restore" in item:
            result = await thread.restore(context=context)
        else:
            result = await thread.resume(action_id=item["actionId"], approved=item["approved"], context=context)
        return wire(result)

    async def emit(name, data):
        value = f"event: {name}\ndata: {json.dumps(data)}\n\n".encode()
        await send({"type": "http.response.body", "body": value, "more_body": True})

    if stream:
        await start(200, b"text/event-stream")
    task = asyncio.create_task(dispatch())
    disconnect = asyncio.create_task(receive())
    event = None
    try:
        while not task.done() or not queue.empty():
            event = asyncio.create_task(queue.get())
            done, _ = await asyncio.wait([task, disconnect, event], return_when=asyncio.FIRST_COMPLETED)
            if disconnect in done:
                return
            if event in done:
                await emit("progress", event.result())
            else:
                event.cancel()
                break
        try:
            data = await task
        except Exception:
            if not stream:
                return await finish(500)
            await emit("error", {"finishReason": "error"})
        else:
            if not stream:
                status = {"limit": 429, "thread_conflict": 409}.get(data["finishReason"], 200)
                return await finish(status, json.dumps(data).encode())
            await emit("result", data)
        await send({"type": "http.response.body", "body": b""})
    finally:
        tasks = [t for t in (task, disconnect, event) if t]
        for child in tasks:
            child.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

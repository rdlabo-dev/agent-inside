"""Deliver turn events independently of when the caller awaits the result."""

import asyncio
from collections.abc import Callable, Coroutine
from typing import Any

from ._types import Result, StreamEvent, StreamResult, _StreamObserver


def stream_turn[T](run: Callable[[_StreamObserver], Coroutine[Any, Any, Result[T]]]) -> StreamResult[T]:
    queue: asyncio.Queue[StreamEvent | None] = asyncio.Queue()
    closed = False

    def push(event: StreamEvent) -> None:
        if not closed:
            queue.put_nowait(event)

    def push_progress(stage, description=None):
        event: StreamEvent = (
            {"type": "progress", "stage": stage, "description": description}
            if description
            else {"type": "progress", "stage": stage}
        )
        push(event)

    observer = _StreamObserver(
        on_progress=push_progress,
        on_text=lambda text: push({"type": "text", "text": text}),
        on_reset=lambda: push({"type": "reset"}),
    )

    def finish(task):
        # The task can be cancelled before the turn starts.
        nonlocal closed
        closed = True
        queue.put_nowait(None)
        if not task.cancelled():
            task.exception()

    task = asyncio.create_task(run(observer))
    task.add_done_callback(finish)

    async def close() -> None:
        nonlocal closed
        if not closed and not task.done():
            closed = True
            task.cancel()
        await asyncio.wait({task})

    class EventStream:
        def __init__(self):
            self.done = False
            self.read_lock = asyncio.Lock()

        def __aiter__(self):
            return self

        async def __anext__(self) -> StreamEvent:
            # Only one reader consumes the end marker. Later reads see done.
            async with self.read_lock:
                if self.done:
                    raise StopAsyncIteration
                item = await queue.get()
                if item is None:
                    self.done = True
                    raise StopAsyncIteration
                return item

        async def aclose(self) -> None:
            self.done = True
            await close()

    return StreamResult(stream=EventStream(), result=task, close=close)

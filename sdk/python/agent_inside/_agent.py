from collections import OrderedDict
from types import SimpleNamespace

from ._contracts import Result
from ._driver import run_turn
from ._thread import Thread, _dialogue, _stream
from ._tools import Operations as _Operations
from ._utils import _deadline


class Agent:
    """Bind a model to tools. Pass a separate reviewer for proposal review, storage for history and a version for approvals."""

    from ._http import handle

    def __init__(self, model, *, reviewer=None, tools=(), storage=None, version=None):
        if storage is not None and not callable(storage):
            raise TypeError("Expected a thread store")
        self._storage = storage
        self._threads = OrderedDict()
        self._running = {}
        if reviewer is not None:
            review = getattr(reviewer, "review", None)
            if not callable(review):
                raise TypeError("Expected a reviewer with a review method")
            model = SimpleNamespace(generate=model.generate, classify=getattr(model, "classify", None), review=review)
        self._model = model
        self._operations = _Operations(tools)
        if version is not None:
            if storage is None:
                raise ValueError("A contract version requires a thread store")
            self._operations = self._operations.with_version(version)

    def thread(self, *, id=None) -> Thread:
        """Bind a new or authorized existing ID. Storage is accessed only on use."""
        return Thread(self, id)

    def _target(self, thread_id, *, persist=None):
        if persist is None:
            persist = thread_id is not None or self._operations.version is not None
        if persist:
            return self.thread(id=thread_id)
        if self._operations.version is not None:
            raise ValueError("Versioned actions require a stored thread")
        return self

    def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        return _stream(self.run, question, options)

    async def run(self, question: str, *, thread_id: str | None = None, prior=(), **options) -> Result:
        """Continue an authorized thread by ID. Without one, only versioned agents start a thread."""
        target = self._target(thread_id)
        if target is not self:
            if prior != ():
                raise ValueError("A thread owns its history")
            return await target.run(question, **options)
        async with _deadline(options):
            return await run_turn(self._model, self._operations, question, _dialogue(prior), None, None, **options)

    def _existing(self, thread_id):
        if thread_id is None or self._operations.version is None:
            raise ValueError("Approvals require a versioned agent and a thread ID")
        return self.thread(id=thread_id)

    async def pending(self, *, thread_id: str, context=None):
        """Inspect an authorized thread's live approval without dispatch."""
        return await self._existing(thread_id).pending(context=context)

    async def resume(self, *, thread_id: str, interrupt_id, approved: bool, context=None, limits=None):
        """Apply an explicit decision to an authorized thread."""
        return await self._existing(thread_id).resume(
            interrupt_id=interrupt_id, approved=approved, context=context, limits=limits
        )

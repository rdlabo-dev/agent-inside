from collections import OrderedDict
from copy import copy

from ._contracts import Result
from ._driver import run_turn
from ._thread import Thread, _dialogue, _stream
from ._tools import Operations as _Operations
from ._utils import _deadline


class Agent:
    """Bind a model to application tools. Plain functions are reads."""

    from ._http import handle

    def __init__(self, model, *, tools=()):
        self._storage = None
        self._threads = OrderedDict()
        self._running = {}
        self._model = model
        self._operations = _Operations(tools)

    def threads(self, storage, *, version=None):
        """Store completed turns. Supply a version to enable action approvals."""
        if self._storage is not None:
            raise ValueError("Bind storage on the original agent")
        if not callable(storage):
            raise TypeError("Expected a thread store")
        agent = copy(self)
        agent._storage = storage
        if version is not None:
            agent._operations = self._operations.with_version(version)
        agent._threads = OrderedDict()
        agent._running = {}
        return agent

    def thread(self, *, id=None):
        """Bind a new or authorized existing ID. Storage is accessed only on use."""
        if id is not None and (not isinstance(id, str) or not id.strip()):
            raise ValueError("Invalid thread ID")
        return Thread(self, id)

    def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        return _stream(self.run, question, options)

    async def run(self, question: str, *, thread_id: str | None = None, prior=(), **options) -> Result:
        """Continue an authorized thread by ID. Without one, only versioned agents start a thread."""
        if thread_id is not None or self._operations.version is not None:
            if prior != ():
                raise ValueError("A thread owns its history")
            return await self.thread(id=thread_id).run(question, **options)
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

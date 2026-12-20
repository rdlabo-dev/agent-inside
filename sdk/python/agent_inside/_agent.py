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
        """Store completed turns. Supply a version to checkpoint reads and journal actions."""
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

    def thread(self, *, id=None, scope=None):
        """Start a conversation, or reopen one under its original owner scope."""
        if id is not None and (not isinstance(id, str) or not id.strip()):
            raise ValueError("Invalid thread ID")
        return Thread(self, id, scope=scope)

    def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        return _stream(self.run, question, options)

    async def run(self, question: str, *, prior=(), **options) -> Result:
        """Run one turn without retaining history. Supply completed pairs as prior."""
        if self._operations.version is not None:
            raise ValueError("Versioned actions require a stored thread")
        async with _deadline(options):
            return await run_turn(self._model, self._operations, question, _dialogue(prior), None, None, **options)

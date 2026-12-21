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
        if version is not None and storage is None:
            raise ValueError("A contract version requires a thread store")
        self._operations = _Operations(tools, version=version)

    def thread(self, *, id=None) -> Thread:
        """Bind a new or authorized existing ID. Storage is accessed only on use."""
        return Thread(self, id)

    def run_streamed(self, question: str, **options):
        """Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work."""
        return _stream(self.run, question, options)

    async def run(self, question: str, *, prior=(), **options) -> Result:
        """Run a single turn. Versioned agents automatically start a new thread."""
        if "thread_id" in options:
            raise TypeError("Use agent.thread(id=thread_id).run() to continue a conversation")
        if self._operations.version is not None:
            if prior != ():
                raise ValueError("A thread owns its history")
            return await self.thread().run(question, **options)
        async with _deadline(options):
            return await run_turn(self._model, self._operations, question, _dialogue(prior), None, None, **options)

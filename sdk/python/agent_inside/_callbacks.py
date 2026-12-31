from inspect import isawaitable


def tool_description(fn):
    description = (fn.__doc__ or "").strip()
    if not description:
        raise ValueError(f"{fn.__name__} needs a nonblank docstring for chat or MCP")
    return description


async def resolve(value):
    return await value if isawaitable(value) else value


async def _total(request):
    # Only the agent consumes the breakdown. Public provider methods return a total or None.
    value, usage = await request
    return value, usage.total_tokens if usage is not None else None


class _IncompleteResponse(RuntimeError):
    """A completed provider request with unusable content and an independent usage report."""

    def __init__(self, usage, *, stream=False):
        super().__init__("Incomplete model stream" if stream else "Incomplete model response")
        self.usage = usage


class _CalculatedRead(str):
    """The runtime has already formatted the original JSON and a calculation as model text."""


class ChatAdapter:
    """The agent records detailed usage while public methods return totals."""

    async def generate(self, *args, **kwargs):
        return await _total(self._generate(*args, **kwargs))

    async def generate_stream(self, *args, **kwargs):
        return await _total(self._generate_stream(*args, **kwargs))

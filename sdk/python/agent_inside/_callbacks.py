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
    response = await request
    if response is None:
        return None
    value, usage = response
    return value, usage.total_tokens if usage is not None else None


class ChatAdapter:
    """The agent records detailed usage while public methods return totals."""

    async def generate(self, *args, **kwargs):
        return await _total(self._generate(*args, **kwargs))

    async def generate_stream(self, *args, **kwargs):
        return await _total(self._generate_stream(*args, **kwargs))

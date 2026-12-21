from types import SimpleNamespace

from agent_inside import tool
from tools import booking, calls, tables

assert tables(4) == {"times": ["19:00", "20:00"], "totalJPY": 20000}
try:
    tables("4")
except ValueError:
    pass
else:
    raise AssertionError("Invalid count")
assert calls == [4]
ctx = SimpleNamespace(allowed=True)
assert booking(context=ctx) == ["19:00"]
ctx.allowed = False
try:
    booking(context=ctx)
except PermissionError:
    pass
else:
    raise AssertionError("Access revoked")


@tool()
def bad() -> list[str]:
    return [123]


try:
    bad()
except ValueError:
    pass
else:
    raise AssertionError("Invalid output")

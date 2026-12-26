"""Exercise real signatures before trusting a frozen consumer."""

from dataclasses import dataclass

from surface import accepts, attributes, changes, signature


def check():
    def original(id: int, *, label: str = "", limit: int | None = None) -> bool: ...

    def compatible(id: int, *, limit: None | int = None, label: str = "", extra: int = 0) -> bool: ...

    def renamed(name: int, *, label: str = "", limit: int | None = None) -> bool: ...

    def required(id: int, *, label: str, limit: int | None = None) -> bool: ...

    def changed_default(id: int, *, label: str = "new", limit: int | None = None) -> bool: ...

    def changed_return(id: int, *, label: str = "", limit: int | None = None) -> str: ...

    def added(id: int, *, label: str = "", limit: int | None = None, other: bool) -> bool: ...

    @dataclass
    class Usage:
        requests: int

    @dataclass
    class Extended(Usage):
        tokens: int | None = None

    assert accepts(signature(Usage.__init__), signature(Extended.__init__))
    assert accepts({"params": attributes(Usage)}, {"params": attributes(Extended)})
    assert not accepts({"params": attributes(Extended)}, {"params": attributes(Usage)})

    old = {"api.call": [signature(original)]}
    assert not list(changes(old, {"api.call": [signature(compatible)]}))
    assert list(changes(old, {}))
    for updated in (renamed, required, changed_default, changed_return, added):
        assert list(changes(old, {"api.call": [signature(updated)]})), updated.__name__


check()

from collections.abc import Callable
from dataclasses import dataclass
from types import ModuleType

type _Filter = Callable[[ModuleType, str], bool]


@dataclass(frozen=True, slots=True)
class _Settings:
    id: str
    accepts: _Filter | None

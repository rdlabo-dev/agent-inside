from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TypedDict


@dataclass(frozen=True)
class Interrupt:
    preview: dict
    expires_at: int


@dataclass(frozen=True)
class Result:
    finish_reason: str
    text: str | None = None
    thread_id: str | None = None
    interrupt: Interrupt | None = None
    action_id: str | None = None
    action_status: str | None = None
    total_tokens: int | None = None
    output: object = None


class _RunOptions(TypedDict, total=False):
    token_budget: int | None
    on_progress: Callable[[str], None] | None
    output: type | None
    images: Sequence[tuple[str, bytes]]
    instructions: str | None
    ephemeral: dict | None

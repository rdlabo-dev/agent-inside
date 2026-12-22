from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TypedDict


@dataclass(frozen=True)
class Interrupt:
    """Show the preview to the person deciding whether to approve the change."""

    preview: dict
    expires_at: int


@dataclass(frozen=True)
class Result:
    """Inspect finish_reason before using output. Restore the thread if the outcome is unknown."""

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
    files: Sequence[tuple[str, bytes] | tuple[str, bytes, str]]
    instructions: str | None
    ephemeral: dict | None


@dataclass
class _Approval:
    cancelled: Callable[[], bool]
    claiming: bool = False

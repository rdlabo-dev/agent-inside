"""Run results and provider responses shared by the Python host and adapters."""

import uuid
from dataclasses import dataclass, field
from typing import Literal


@dataclass(frozen=True)
class Usage:
    """Token counts and cost in USD for a turn, with per-call details. Unknown totals are None."""

    input_tokens: int | None
    output_tokens: int | None
    total_tokens: int | None
    cost: float | None
    calls: tuple = field(default=(), compare=False)


def _attach_usage(error, usage):
    # Keep the original exception even if the application forbids custom attributes.
    try:
        error.usage = usage
    except (AttributeError, TypeError):
        pass


@dataclass(frozen=True)
class Interrupt:
    """A decision identifier and the public change shown to the person approving it."""

    id: str
    preview: dict
    expires_at: int


@dataclass(frozen=True)
class Result:
    """The outcome of one turn, including its finish reason, usage and any answer or proposal."""

    text: str | None
    finish_reason: str
    usage: Usage
    run_id: str = field(default_factory=lambda: str(uuid.uuid4()), compare=False)
    error_code: str | None = None
    retry_after_ms: int | None = None
    output: object = None
    proposal: dict | None = None
    interrupt: Interrupt | None = None
    trace: tuple = field(default=(), compare=False, repr=False)
    thread_id: str | None = field(default=None, compare=False)
    action_status: Literal["completed", "declined", "not_executed"] | None = None

    @property
    def status(self) -> Literal["completed", "interrupted", "max_steps", "budget_exceeded", "cancelled", "error"]:
        """Group finish reasons for display, reporting proposals and pending approvals as interrupted."""
        if self.finish_reason in ("confirmation_required", "proposal"):
            return "interrupted"
        if self.finish_reason in ("completed", "max_steps", "budget_exceeded", "cancelled"):
            return self.finish_reason
        return "error"


@dataclass(frozen=True)
class Metered:
    """Wrap a provider response or failure with its token count and optional charge details."""

    value: object
    tokens: int | None
    charge: dict | None = None


@dataclass(frozen=True)
class ProviderFailure:
    """Report a failed provider call. Set replay_safe only when the generation can safely be retried."""

    reason: str | None = None
    retry_after_ms: int | None = None
    replay_safe: bool = False
    status: int | None = None
    code: str | None = None

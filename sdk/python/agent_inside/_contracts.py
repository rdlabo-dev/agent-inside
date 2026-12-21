"""Run results and provider responses shared by the Python host and adapters."""

import uuid
from dataclasses import dataclass, field
from typing import Literal

_COMPLETED_ACTION = "Action completed."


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

    def to_dict(self):
        """Return the same public preview as HTTP meta.interrupt."""
        return {**self.preview, "interruptId": self.id, "expiresAt": self.expires_at}


@dataclass(frozen=True)
class _Claim:
    id: str
    status: Literal["outcome_unknown"] = "outcome_unknown"

    def to_dict(self):
        return {"status": self.status, "interruptId": self.id}


@dataclass(frozen=True)
class Result:
    """Show interrupt when present. Only action_status of "completed" confirms a write. Use finish_reason for the turn itself."""

    text: str | None
    finish_reason: Literal["completed", "interrupted", "max_steps", "budget_exceeded", "cancelled", "error"]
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

    # Keep provider failures distinct from local faults even when error codes coincide.
    _runtime_reason: str | None = field(default=None, repr=False, compare=False)

    @classmethod
    def _from_runtime(cls, text, reason, usage, **details):
        if reason in ("confirmation_required", "proposal"):
            finish = "interrupted"
        elif reason in ("completed", "max_steps", "budget_exceeded", "cancelled"):
            finish = reason
        elif reason == "not_executed":
            finish = "completed"
            details["action_status"] = "not_executed"
            text = "Action was not executed. Submit a new request to proceed."
        else:
            finish = "error"
        if finish in ("completed", "interrupted"):
            details["error_code"] = None
        return cls(text, finish, usage, _runtime_reason=reason, **details)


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

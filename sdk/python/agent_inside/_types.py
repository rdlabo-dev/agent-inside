from collections.abc import Awaitable, Callable, Sequence
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import Any, Literal, Protocol, TypedDict

from pydantic import BaseModel


@dataclass(frozen=True)
class Result[T]:
    """Check finish_reason before using output. For pending, show summary, changes, warnings and expires_at
    for the identified tool_id. Use the displayed action_id for the decision.
    For outcome_unknown, verify the original operation in your service before retrying.
    """

    finish_reason: str
    text: str | None = None
    thread_id: str | None = None
    action_id: str | None = None
    action_status: str | None = None
    total_tokens: int | None = None
    output: T | None = None
    limit_reason: Literal["request_size", "token_budget"] | None = None
    tool_id: str | None = None
    summary: str | None = None
    changes: dict[str, Any] | None = None
    warnings: list[str] | None = None
    expires_at: int | None = None


class _RunOptions[T](TypedDict, total=False):
    preview: bool
    approval_timeout_ms: int | None
    token_budget: int | None
    on_progress: Callable[[str], None] | None
    output: type[T] | None
    files: Sequence[tuple[str, bytes] | tuple[str, bytes, str]]
    instructions: str | None
    ephemeral: dict[str, Any] | None


@dataclass
class _Approval:
    cancelled: Callable[[], bool]
    claiming: bool = False


class _Row(Protocol):
    async def load(self) -> dict[str, Any] | None: ...
    async def save(self, data: dict[str, Any], /) -> None: ...


type _Storage = Callable[[str], AbstractAsyncContextManager[_Row]]
type _ScopedStorage = Callable[[Any], _Storage]
type _Tools = Sequence[Callable[..., Any]]
type _Enabled = bool | Callable[[Any], bool] | None


class _Approve(Protocol):
    def __call__(self, *, offer: Result[None], context: Any) -> bool | Awaitable[bool]: ...


class _Read[R, **P](Protocol):
    inputs: type[BaseModel]

    async def _invoke(self, args: Any, context: Any) -> Any: ...
    def __call__(self, *args: P.args, **kwargs: P.kwargs) -> R: ...


class _ReadDecorator(Protocol):
    def __call__[**P, R](self, fn: Callable[P, R], /) -> _Read[R, P]: ...


class _Action(Protocol):
    inputs: type[BaseModel]

    async def run(self, decision: dict[str, str], *, storage: _Storage, context: Any = None) -> Result[None]: ...
    async def restore(self, thread_id: str, *, storage: _Storage, context: Any = None) -> Result[None]: ...

    def __call__(self, *args: Any, **kwargs: Any) -> Awaitable[Any]: ...


class _Chat(Protocol):
    async def generate(
        self, question: str, *, tools: Any, system: str, history: Any, output: Any = ..., files: Any = ...
    ) -> tuple[dict[str, Any] | None, int | None]: ...
    async def review(
        self,
        question: str,
        proposal: Any,
        *,
        system: str,
        history: Any,
        description: Any,
        brief: Any = ...,
        verdict_request: str = ...,
        files: Any = ...,
    ) -> tuple[str | None, int | None]: ...


class _Provider(Protocol):
    def __call__(self, model: str) -> _Chat: ...
    def decision_model(self, model: str) -> Any: ...

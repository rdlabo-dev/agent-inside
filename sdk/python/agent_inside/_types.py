from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine, Sequence
from dataclasses import dataclass
from typing import Any, Literal, Never, NotRequired, Protocol, TypedDict, overload

from pydantic import BaseModel, JsonValue


@dataclass(frozen=True)
class PluginTool:
    """A public tool definition without its implementation or application context."""

    name: str
    description: str
    input_schema: dict[str, Any]
    output_schema: dict[str, Any] | None = None


@dataclass(frozen=True)
class PluginRead:
    """One authorized lookup from this turn with the tool definition offered for that call."""

    tool: PluginTool
    args: dict[str, JsonValue]
    result: JsonValue


@dataclass(frozen=True)
class BeforeGenerateInput:
    """The original question and available tools for one model request.

    Step starts at zero and counts ordinary generations, including retries and
    the final answer-only request. Call get_reads() only during the hook. It
    returns complete, authorized public reads for this turn in execution order.
    Saved conversation data stays private.
    """

    question: str
    step: int
    tools: tuple[PluginTool, ...]
    get_reads: Callable[[], tuple[PluginRead, ...]]
    answer_only: bool


class PluginNote(TypedDict):
    """Append text to the model's view of a result at a zero-based index in get_reads()."""

    read_index: int
    text: str


class PluginReplacement(TypedDict):
    """Replace one model view by index in get_reads(). Other hooks still see the original."""

    read_index: int
    result: JsonValue


class BeforeGenerateOutput(TypedDict, total=False):
    """Narrow tools, annotate current reads or supply context for this request.

    An answer requires a new, complete batch of authorized reads. It skips
    model generation if no reviewer rejects it. Structured answers still
    go through the configured output validator.
    Replacements change only the model's view. Notes annotate that view.
    Conflicting replacements keep the original result.
    """

    active_tools: list[str] | tuple[str, ...]
    context: str
    notes: list[PluginNote] | tuple[PluginNote, ...]
    answer: str
    replacements: list[PluginReplacement] | tuple[PluginReplacement, ...]


class _Call(TypedDict):
    name: str
    args: dict[str, JsonValue]


@dataclass(frozen=True)
class AfterGenerateInput:
    """Review validated calls before execution and answers before delivery.

    Rejecting a direct answer falls back to the model. Review its response
    at the same step. The stream emits accepted answer text in one event.
    Calls contain the final wire arguments after any validation repair."""

    question: str
    step: int
    tools: tuple[PluginTool, ...]
    get_reads: Callable[[], tuple[PluginRead, ...]]
    calls: tuple[_Call, ...]
    text: str | None


class _Feedback(TypedDict):
    feedback: str


class AfterGenerateOutput(TypedDict):
    """Reject a direct answer to use the model, or request a bounded retry of a model response."""

    retry: _Feedback


@dataclass(frozen=True)
class _Issue:
    path: tuple[str | int, ...]
    message: str = "Invalid tool input"


@dataclass(frozen=True)
class ValidationErrorInput:
    """Inspect invalid tool inputs. A path is empty if no wire location is available.

    A single agreed correction to read arguments is revalidated once. If no
    correction succeeds, feedback is added to the normal validation hint."""

    question: str
    step: int
    tool: PluginTool
    args: dict[str, JsonValue]
    issue: _Issue


class _Correction(TypedDict):
    args: dict[str, JsonValue]


type ValidationErrorOutput = _Correction | _Feedback
"""Supply feedback or propose one correction to revalidate for a read."""


@dataclass(frozen=True)
class AgentHooks:
    """Register only the hooks you need. Return None to leave the request unchanged."""

    before_generate: Callable[[BeforeGenerateInput], BeforeGenerateOutput | None] | None = None
    after_generate: Callable[[AfterGenerateInput], AfterGenerateOutput | None] | None = None
    on_validation_error: Callable[[ValidationErrorInput], ValidationErrorOutput | None] | None = None


@dataclass(frozen=True)
class AsyncAgentHooks:
    """Register only the hooks you need. Return None to leave the request unchanged."""

    before_generate: (
        Callable[[BeforeGenerateInput], BeforeGenerateOutput | None | Coroutine[Any, Any, BeforeGenerateOutput | None]]
        | None
    ) = None
    after_generate: (
        Callable[[AfterGenerateInput], AfterGenerateOutput | None | Coroutine[Any, Any, AfterGenerateOutput | None]]
        | None
    ) = None
    on_validation_error: (
        Callable[
            [ValidationErrorInput], ValidationErrorOutput | None | Coroutine[Any, Any, ValidationErrorOutput | None]
        ]
        | None
    ) = None


@dataclass(frozen=True)
class AgentPlugin:
    """Trusted local hooks with a unique ID such as 'stock-check'.

    Start the ID with a lowercase ASCII letter. Use only lowercase ASCII letters
    and digits, optionally separating words with a single hyphen.
    Hooks run synchronously.
    """

    id: str
    hooks: AgentHooks


@dataclass(frozen=True)
class AsyncAgentPlugin:
    """Register trusted hooks that may return coroutines.

    Set timeout_ms from 1 to 60,000 for each coroutine. An expired hook
    cannot change its request. A synchronous callback cannot be preempted.
    """

    id: str
    hooks: AsyncAgentHooks
    timeout_ms: int


@dataclass
class Usage:
    """Model requests in this call. Missing totals use input plus output tokens. Unknown counts are None."""

    requests: int
    input_tokens: int | None
    output_tokens: int | None
    total_tokens: int | None


@dataclass(frozen=True, kw_only=True)
class _Result:
    usage: Usage
    thread_id: str | None = None


@dataclass(frozen=True)
class _Completed[T](_Result):
    output: T
    status: Literal["completed"] = "completed"
    action_id: None = None


@dataclass(frozen=True)
class _Pending(_Result):
    action_id: str
    tool_id: str
    summary: str
    changes: dict[str, Any]
    expires_at: int
    warnings: list[str] | None = None
    status: Literal["pending"] = "pending"
    output: None = None


@dataclass(frozen=True)
class _Receipt(_Result):
    status: Literal["executed", "rejected", "not_executed"]
    output: str
    action_id: str


@dataclass(frozen=True)
class _Unknown(_Result):
    action_id: str
    status: Literal["outcome_unknown"] = "outcome_unknown"
    output: None = None


type Result[T] = _Completed[T] | _Pending | _Receipt | _Unknown
"""Check status before reading output. A pending offer includes action_id, tool_id, summary,
changes, expires_at and optional warnings. Only executed confirms a write.
For outcome_unknown, check the action_id with the service before retrying."""


class _Message(TypedDict):
    role: Literal["user", "assistant"]
    content: str


@dataclass(frozen=True, kw_only=True)
class _History(_Result):
    history: list[_Message]


@dataclass(frozen=True)
class _TypedRestoredReply[T](_Completed[T], _History):
    pass


@dataclass(frozen=True)
class _RestoredReply(_TypedRestoredReply[str]):
    pass


@dataclass(frozen=True)
class _RestoredPending(_Pending, _History):
    pass


@dataclass(frozen=True)
class _RestoredReceipt(_Receipt, _History):
    pass


@dataclass(frozen=True)
class _RestoredUnknown(_Unknown, _History):
    pass


@dataclass(frozen=True)
class _HistoryOnly(_History):
    status: None = None
    action_id: None = None
    output: None = None


type Restored = _RestoredReply | _RestoredPending | _RestoredReceipt | _RestoredUnknown | _HistoryOnly
"""Saved chat messages and the latest result. Each history item has role and content.
A None status means no current result is available."""

type _TypedRestored[T] = _TypedRestoredReply[T] | _RestoredPending | _RestoredReceipt | _RestoredUnknown | _HistoryOnly


class Attachment(TypedDict):
    """A file for one turn. Supply media_type and data (bytes), with an optional filename."""

    media_type: str
    data: bytes
    filename: NotRequired[str]


type ProgressStage = Literal["compress", "generate", "tool", "read", "preview"]
"""A stage reported while a turn is running."""


class _ProgressEvent(TypedDict):
    type: Literal["progress"]
    stage: ProgressStage
    description: NotRequired[str]


class _TextEvent(TypedDict):
    type: Literal["text"]
    text: str


class _ResetEvent(TypedDict):
    type: Literal["reset"]


type StreamEvent = _ProgressEvent | _TextEvent | _ResetEvent
"""An event emitted while streaming a turn."""


@dataclass(frozen=True)
class StreamResult[T]:
    """A live turn stream paired with the authoritative final result. Call close when stopping early; it cancels the turn and waits for cleanup."""

    stream: AsyncIterator[StreamEvent]
    result: Awaitable[Result[T]]
    close: Callable[[], Awaitable[None]]


@dataclass(frozen=True)
class _StreamObserver:
    on_progress: Callable[[ProgressStage, str | None], None] | None = None
    on_tool: Callable[[str | None], None] | None = None
    on_text: Callable[[str], None] | None = None
    on_reset: Callable[[], None] | None = None


type _Reason = Literal["error", "limit", "max_steps", "thread_conflict"]
type _LimitReason = Literal["request_size", "token_budget"]


@dataclass(frozen=True)
class _Stop:
    reason: _Reason
    limit_reason: _LimitReason | None = None


class _AgentLimits(TypedDict, total=False):
    max_steps: int


class _QuestionOptions[T](TypedDict, total=False):
    new_thread_id: str
    preview: bool
    approval_timeout_ms: int | None
    token_budget: int | None
    output: type[T] | None
    files: Sequence[Attachment]
    instructions: str | None
    ephemeral: dict[str, Any] | None
    time_zone: str | None


class _RunOptions[T](_QuestionOptions[T], total=False):
    action_id: str
    action: Literal["approve", "reject"]


@dataclass
class _Approval:
    cancelled: Callable[[], bool]
    claiming: bool = False


class _SavedTool(TypedDict):
    name: str
    input: dict[str, Any]
    output: Any
    tool_id: NotRequired[str]


class Message(TypedDict):
    """Original text with a stable, increasing ID within this thread."""

    message_id: int
    role: Literal["user", "assistant"]
    content: str
    tools: NotRequired[list[_SavedTool]]


class CompressionGoal(TypedDict):
    """An open goal and its constraints."""

    goal: str
    constraints: list[str]


class Compression(TypedDict):
    """Unverified background and open goals through the indicated assistant message. Preserve version unchanged when present."""

    message_id: int
    version: NotRequired[int]
    summary: str
    goals: list[CompressionGoal]


class Thread(TypedDict):
    """Active messages and execution state. On save, version identifies the previous commit."""

    state: str
    messages: list[Message]
    compression: NotRequired[Compression]
    version: int


class ThreadStorage(Protocol):
    """Store threads scoped to the authorized caller."""

    async def load(self, thread_id: str, /) -> Thread | None:
        """Return the committed thread, or None if absent."""
        ...

    async def save(self, thread_id: str, thread: Thread, added: list[Message], /) -> bool:
        """Match version (zero creates) and commit the next version atomically. added contains only new messages. Return False only on conflict."""
        ...


type _ScopedStorage = Callable[[Any], ThreadStorage]
type _Tools = Sequence[Callable[..., Any]]
type _Enabled = bool | Callable[[Any], bool] | None


class _McpToolOptions[Request, Pending, Block](TypedDict, total=False):
    title: str
    icons: list[dict[str, Any]]
    annotations: dict[str, Any]
    _meta: dict[str, Any]
    request_input: Callable[[Request], Pending | None | Awaitable[Pending | None]]
    content: Callable[[Any], list[Block]]


class _Approve(Protocol):
    def __call__(self, *, offer: _Pending, context: Any) -> bool | Awaitable[bool]: ...


class _Read[R, **P](Protocol):
    inputs: type[BaseModel]

    async def _invoke(self, args: Any, context: Any) -> Any: ...
    @overload
    def __call__(self, *args: P.args, **kwargs: P.kwargs) -> R: ...
    @overload
    def __call__(self, *args: Any, storage: ThreadStorage, **kwargs: Any) -> R: ...


class _ReadDecorator(Protocol):
    def __call__[**P, R](self, fn: Callable[P, R], /) -> _Read[R, P]: ...


class _Action[R](Protocol):
    # Business inputs have arbitrary names. Never prevents **kwargs from swallowing misplaced controls.
    inputs: type[BaseModel]

    async def restore(
        self, thread_id: str, *, storage: ThreadStorage, context: Any = None, version: str = ...
    ) -> Result[None] | None: ...

    @overload
    async def __call__(
        self,
        *,
        action_id: str,
        action: Literal["approve", "reject"],
        storage: ThreadStorage,
        context: Any = None,
        version: str = ...,
    ) -> Result[None]: ...
    @overload
    async def __call__(
        self,
        *args: Any,
        storage: ThreadStorage,
        preview: Literal[True] = True,
        version: str = ...,
        approval_timeout_ms: int | None = None,
        action_id: Never = ...,
        action: Never = ...,
        revision: Never = ...,
        **kwargs: Any,
    ) -> Result[None]: ...
    @overload
    async def __call__(
        self,
        *args: Any,
        preview: Literal[False],
        storage: ThreadStorage | None = None,
        version: Never = ...,
        approval_timeout_ms: Never = ...,
        action_id: Never = ...,
        action: Never = ...,
        revision: Never = ...,
        **kwargs: Any,
    ) -> R: ...
    @overload
    async def __call__(
        self,
        *args: Any,
        preview: bool,
        storage: ThreadStorage,
        version: Never = ...,
        approval_timeout_ms: Never = ...,
        action_id: Never = ...,
        action: Never = ...,
        revision: Never = ...,
        **kwargs: Any,
    ) -> Result[None] | R: ...


class _ActionDecorator(Protocol):
    @overload
    def __call__[R](self, fn: Callable[..., Awaitable[R]], /) -> _Action[R]: ...
    @overload
    def __call__[R](self, fn: Callable[..., R], /) -> _Action[R]: ...


class _Chat(Protocol):
    async def generate(
        self,
        question: str,
        *,
        tools: Any,
        system: str,
        history: Any,
        output: Any = ...,
        files: Sequence[Attachment] = ...,
    ) -> tuple[dict[str, Any] | None, int | None]: ...


class _Provider(Protocol):
    def __call__(self, model: str) -> _Chat: ...


class _RedisClient(Protocol):
    def eval(self, script: str, numkeys: int, *keys_and_args: str) -> Awaitable[object]: ...

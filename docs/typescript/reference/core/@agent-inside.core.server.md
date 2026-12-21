[**@agent-inside/core**](README.md)

---

# @agent-inside/core/server

## Interfaces

### Interrupt

Display this preview to the user and return its interruptId with their decision before it expires.

#### Properties

##### changes?

```ts
readonly changes?: Readonly<Record<string, Change>>;
```

##### expiresAt

```ts
readonly expiresAt: number;
```

##### interruptId

```ts
readonly interruptId: string;
```

##### summary

```ts
readonly summary: string;
```

##### title?

```ts
readonly title?: string;
```

##### warnings?

```ts
readonly warnings?: readonly string[];
```

## Type Aliases

### AgentErrorCode

```ts
type AgentErrorCode = (typeof AgentErrorCode)[keyof typeof AgentErrorCode];
```

Stable machine-readable codes for assistant failures; clients translate these, not messages.

---

### AgentInput

```ts
type AgentInput =
  | string
  | {
      content: readonly InputPart[];
    };
```

A user message supplied as plain text or an ordered sequence of text and media parts.

---

### AgentOf

```ts
type AgentOf<O> = Agent<ThreadContext<O>, StorageMode<O>>;
```

Infer required services and approval capabilities from the agent options.

#### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-o"></a> `O` |

---

### AgentOptions

```ts
type AgentOptions<C extends object = object, N extends string = string> = (DirectOptions<C, N> | SdkOptions<C, N>) &
  Options;
```

Configure an AI SDK model or a direct transport with the same application tools.

#### Type Parameters

| Type Parameter                                       | Default type |
| ---------------------------------------------------- | ------------ |
| <a id="type-parameter-c"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-n"></a> `N` _extends_ `string` | `string`     |

---

### AgentStorage

```ts
type AgentStorage =
  | {
      storage?: ThreadStore;
      ttlMs?: undefined;
      version?: undefined;
    }
  | {
      storage: Required<ThreadStore>;
      ttlMs?: number;
      version: string;
    };
```

Store conversation history, or enable approvals with a locked store and a contract version.

#### Union Members

##### Type Literal

```ts
{
  storage?: ThreadStore;
  ttlMs?: undefined;
  version?: undefined;
}
```

---

##### Type Literal

```ts
{
  storage: Required<ThreadStore>;
  ttlMs?: number;
  version: string;
}
```

###### storage

```ts
storage: Required<ThreadStore>;
```

###### ttlMs?

```ts
readonly ttlMs?: number;
```

###### version

```ts
readonly version: string;
```

Change on incompatible handler or schema updates.

---

### FinishReason

```ts
type FinishReason = (typeof FinishReason)[keyof typeof FinishReason];
```

How a run ended. Check for interruption before treating the reply as complete.

---

### RunEvent

```ts
type RunEvent<T = never, I extends Id = Id> = StreamEvent<RunResult<T, I>>;
```

A streamed progress update or the final run.completed event carrying the result.

#### Type Parameters

| Type Parameter                                   | Default type |
| ------------------------------------------------ | ------------ |
| <a id="type-parameter-t"></a> `T`                | `never`      |
| <a id="type-parameter-i"></a> `I` _extends_ `Id` | `Id`         |

---

### RunOptions

```ts
type RunOptions<C extends object = object> = ThreadRunOptions<C> & object;
```

Settings for a single turn.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` | `object`     |

#### Type Declaration

##### prior?

```ts
prior?: readonly (readonly [string, string])[];
```

Authorized [user, assistant] pairs in chronological order, used only during this turn.

---

### ThreadRunOptions

```ts
type ThreadRunOptions<C extends object = object> = ExecutionOptions<C> & object;
```

Settings for one turn on a thread that already holds its ID.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object` | `object`     |

#### Type Declaration

##### output?

```ts
output?: never;
```

---

### ThreadStore

```ts
type ThreadStore = Store<string>;
```

Persist serialized conversations under the full opaque key. Durable execution also requires an exclusive lock.

---

### Usage

```ts
type Usage = Pick<TurnUsage, 'cost' | 'calls' | 'budgetStopped'> & object;
```

Calls and charges for the whole run, including review and retries. Incomplete totals are null.

#### Type Declaration

##### entries

```ts
entries: readonly UsageRecord[];
```

##### inputTokens

```ts
inputTokens: number | null;
```

Null if any call omitted its input count.

##### outputTokens

```ts
outputTokens: number | null;
```

Null if any call omitted its output count.

##### totalTokens

```ts
totalTokens: number | null;
```

## Variables

### AgentErrorCode

```ts
const AgentErrorCode: Readonly<{
  BudgetExceeded: 'budget_exceeded';
  Cancelled: 'cancelled';
  Exhausted: 'exhausted';
  Forbidden: 'forbidden';
  Internal: 'internal_error';
  InvalidRequest: 'invalid_request';
  MethodNotAllowed: 'method_not_allowed';
  RateLimited: 'rate_limited';
  ThreadConflict: 'thread_conflict';
  ThreadNotFound: 'thread_not_found';
  Unavailable: 'unavailable';
  UnsupportedMediaType: 'unsupported_media_type';
}>;
```

Stable machine-readable codes for assistant failures; clients translate these, not messages.

---

### FinishReason

```ts
const FinishReason: Readonly<{
  BudgetExceeded: 'budget_exceeded';
  Cancelled: 'cancelled';
  Completed: 'completed';
  Error: 'error';
  Interrupted: 'interrupted';
  MaxSteps: 'max_steps';
}>;
```

How a run ended. Check for interruption before treating the reply as complete.

## Functions

### agentError()

```ts
function agentError(code: AgentErrorCode, message?: string): Response;
```

Create a JSON error response with the HTTP status for the code and an optional public message.

#### Parameters

| Parameter  | Type                                |
| ---------- | ----------------------------------- |
| `code`     | [`AgentErrorCode`](#agenterrorcode) |
| `message?` | `string`                            |

#### Returns

`Response`

---

### errorMessage()

```ts
function errorMessage(code: AgentErrorCode): string;
```

Return the default display message for an agent error code.

#### Parameters

| Parameter | Type                                |
| --------- | ----------------------------------- |
| `code`    | [`AgentErrorCode`](#agenterrorcode) |

#### Returns

`string`

---

### memoryThreadStore()

```ts
function memoryThreadStore(maxThreads?: number): ThreadStore;
```

Keep up to 100 conversations by default, evicting the least recently saved when full.

#### Parameters

| Parameter     | Type     | Default value |
| ------------- | -------- | ------------- |
| `maxThreads?` | `number` | `100`         |

#### Returns

[`ThreadStore`](#threadstore)

---

### readAgentRequest()

```ts
function readAgentRequest(request: Request): Promise<{
  body: Record<string, unknown>;
  message: AgentInput;
}>;
```

Parse a JSON or multipart message and untrusted body fields. Authenticate and limit body size first.

#### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

#### Returns

`Promise`\<\{
`body`: `Record`\<`string`, `unknown`\>;
`message`: [`AgentInput`](#agentinput);
\}\>

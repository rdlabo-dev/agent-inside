[**@agent-inside/core**](README.md)

---

# @agent-inside/core

## Enumerations

### ToolKind

Identifies a read, an action that can change application state, or a proposal for the host to handle.

#### Enumeration Members

##### Action

```ts
Action: 'action';
```

##### Proposal

```ts
Proposal: 'proposal';
```

##### Read

```ts
Read: 'read';
```

## Interfaces

### Agent

Run individual turns, handle HTTP requests or continue a conversation through a thread.

#### Type Parameters

| Type Parameter                                       | Default type |
| ---------------------------------------------------- | ------------ |
| <a id="type-parameter-c"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-e"></a> `E` _extends_ `Mode`   | `undefined`  |

#### Properties

##### run

```ts
run:
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, Omit<RunOptions<C>, "output"> & object> & (T extends object ? object : unknown) & object) => Promise<RunResult<InferOutput<S>, null>>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) => Promise<RunResult<never, null>>)
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, Omit<ThreadRunOptions<C>, "output"> & object> & (T extends object ? object : unknown) & object) => Promise<RunResult<InferOutput<S>, E extends undefined ? null : string>>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, ThreadRunOptions<C>>>) => Promise<RunResult<never, E extends undefined ? null : string>>);
```

Run a turn with an output schema. Read output only when finishReason is completed.

###### Param

**message**

User input or an HTTP request containing the message.

###### Param

**options**

Context and turn settings, including the schema for the final answer.

###### Since

0.1.0

##### runStreamed

```ts
runStreamed:
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, Omit<RunOptions<C>, "output"> & object> & (T extends object ? object : unknown) & object) => StreamedRun<InferOutput<S>, null>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) => StreamedRun<never, null>)
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, Omit<ThreadRunOptions<C>, "output"> & object> & (T extends object ? object : unknown) & object) => StreamedRun<InferOutput<S>, E extends undefined ? null : string>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, ThreadRunOptions<C>>>) => StreamedRun<never, E extends undefined ? null : string>);
```

Start a turn and follow progress while waiting for the validated output or a stop reason.

###### Param

**message**

User input or an HTTP request containing the message.

###### Param

**options**

Context and turn settings, including the schema for the final answer.

###### Since

0.1.0

#### Methods

##### handle()

```ts
handle<T extends
  | NoTopLevelLimits & { instructions?: string | undefined; onEvent?: Observer | undefined; limits?: InvocationLimits | undefined; ephemeral?: Readonly<...> | undefined; output?: ModelSchema | undefined; signal?: AbortSignal | undefined; } & (({ ...; } | { ...; }) & ... 1 more ... & { ...; })
| NoTopLevelLimits & { instructions?: string | undefined; onEvent?: Observer | undefined; limits?: InvocationLimits | undefined; ephemeral?: Readonly<...> | undefined; output?: ModelSchema | undefined; signal?: AbortSignal | undefined; } & (({ ...; } | { ...; }) & ... 1 more ... & { ...; }) = HttpOptions<C>>(request: Request, ...args: Args<C, RunSettings<T, HttpOptions<C>>>): Promise<Response>;
```

Handle a single POST. Pass a server session to remember a conversation. Versioned actions always use storage.

###### Type Parameters

| Type Parameter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Default type         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| <a id="type-parameter-t"></a> `T` _extends_ \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) | `HttpOptions`\<`C`\> |

###### Parameters

| Parameter | Type                                                      | Description                                                                                                                  |
| --------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `request` | `Request`                                                 | A message or an explicit decision for a pending action on an existing thread. Request text/event-stream for progress events. |
| ...`args` | `Args`\<`C`, `RunSettings`\<`T`, `HttpOptions`\<`C`\>\>\> | Turn options. Supply context when required by your tools.                                                                    |

###### Returns

`Promise`\<`Response`\>

###### Since

0.3.0

##### thread()

```ts
thread<T extends object = ThreadOptions>(options?: T & ThreadOptions & ExactKeys<T, ThreadOptions>): Thread<C, E>;
```

Allocate a handle without saving, or reopen an ID authorized by the application.

###### Type Parameters

| Type Parameter                                         | Default type    |
| ------------------------------------------------------ | --------------- |
| <a id="type-parameter-t-1"></a> `T` _extends_ `object` | `ThreadOptions` |

###### Parameters

| Parameter  | Type                                                        |
| ---------- | ----------------------------------------------------------- |
| `options?` | `T` & `ThreadOptions` & `ExactKeys`\<`T`, `ThreadOptions`\> |

###### Returns

[`Thread`](#thread-1)\<`C`, `E`\>

---

### StreamedRun

A running turn with optional progress events, controls and an independently awaitable result.

#### Type Parameters

| Type Parameter                                   | Default type |
| ------------------------------------------------ | ------------ |
| <a id="type-parameter-t-2"></a> `T`              | `never`      |
| <a id="type-parameter-i"></a> `I` _extends_ `Id` | `Id`         |

#### Properties

##### events

```ts
events: AsyncIterable<RunEvent<T, I>>;
```

Iterate once for progress and the final result. Calling toResponse also consumes this stream.

##### result

```ts
result: Promise<RunResult<T, I>>;
```

Wait for the final result even if you skip the event stream.

#### Methods

##### cancel()

```ts
cancel(): boolean;
```

Request cancellation of pending work. Completed writes remain in effect.

###### Returns

`boolean`

##### steer()

```ts
steer(message: string): boolean;
```

Queue a correction for this turn. Returns false if the run can no longer accept changes.

###### Parameters

| Parameter | Type     | Description                                |
| --------- | -------- | ------------------------------------------ |
| `message` | `string` | The user’s correction to the current turn. |

###### Returns

`boolean`

###### Since

0.1.0

##### toResponse()

```ts
toResponse<B>(...args: [T] extends [never] ? [] : [Projection<T, B>]): Promise<Response>;
```

Consume the events as an HTTP stream. For structured output, serialize only fields the client may see.

###### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-b"></a> `B` |

###### Parameters

| Parameter | Type                                                                | Description                                                         |
| --------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| ...`args` | \[`T`\] _extends_ \[`never`\] ? \[\] : \[`Projection`\<`T`, `B`\>\] | A serializer that selects the public fields of a structured result. |

###### Returns

`Promise`\<`Response`\>

###### Since

0.3.0

---

### Thread

A conversation handle that keeps the same ID across turns.

#### Example

```ts
// With interrupts enabled, submit the decision for the displayed preview.
await thread.resume({ interruptId, approved }, options);
```

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-e-1"></a> `E` _extends_ `Mode`   | `undefined`  |

#### Properties

##### id

```ts
readonly id: string;
```

##### run

```ts
run: (<S, T>(
  message: AgentInput | Request,
  options: T &
    ExactKeys<T, Omit<ThreadRunOptions<C>, 'output'> & object> &
    (T extends object ? object : unknown) &
    object,
) => Promise<RunResult<InferOutput<S>, string>>) &
  (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, ThreadRunOptions<C>>>) =>
    Promise<RunResult<never, string>>);
```

Run a turn with an output schema. Read output only when finishReason is completed.

###### Param

**message**

User input or an HTTP request containing the message.

###### Param

**options**

Context and turn settings, including the schema for the final answer.

###### Since

0.1.0

##### runStreamed

```ts
runStreamed: (<S, T>(
  message: AgentInput | Request,
  options: T &
    ExactKeys<T, Omit<ThreadRunOptions<C>, 'output'> & object> &
    (T extends object ? object : unknown) &
    object,
) => StreamedRun<InferOutput<S>, string>) &
  (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, ThreadRunOptions<C>>>) =>
    StreamedRun<never, string>);
```

Start a turn and follow progress while waiting for the validated output or a stop reason.

###### Param

**message**

User input or an HTTP request containing the message.

###### Param

**options**

Context and turn settings, including the schema for the final answer.

###### Since

0.1.0

---

### ToolOperation

A reusable tool definition that receives its name from the key in the application's tool map.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object` | `object`     |

#### Properties

##### title?

```ts
readonly title?: string;
```

---

### ToolPreview

A read-only account of the effects the host can commit at this revision.

#### Properties

##### changes

```ts
readonly changes: Readonly<Record<string, Change>>;
```

##### revision

```ts
readonly revision: string;
```

##### summary

```ts
readonly summary: string;
```

##### warnings?

```ts
readonly warnings?: readonly string[];
```

## Type Aliases

### AgentEvent

```ts
type AgentEvent = EventMetadata & EventBody;
```

A sequenced observation delivered to the host's onEvent callback during a run.

---

### PortableAction

```ts
type PortableAction<
  C extends object,
  S extends ToolInput = ToolInput,
  Output = unknown,
  Preview extends boolean = boolean,
> = ToolOperation<C> & object;
```

An action registered with tool() that retains its input schema and required application context.

#### Type Parameters

| Type Parameter                                                    | Default type |
| ----------------------------------------------------------------- | ------------ |
| <a id="type-parameter-c-3"></a> `C` _extends_ `object`            | -            |
| <a id="type-parameter-s"></a> `S` _extends_ `ToolInput`           | `ToolInput`  |
| <a id="type-parameter-output"></a> `Output`                       | `unknown`    |
| <a id="type-parameter-preview"></a> `Preview` _extends_ `boolean` | `boolean`    |

---

### PortableRead

```ts
type PortableRead<
  C extends object,
  Value,
  S extends ToolInput = ToolInput,
  Paged extends boolean = boolean,
> = ToolOperation<C> & ReadCall<C, Value, S, Paged> & object;
```

A read registered with tool() that retains its input schema, result type and required context.

#### Type Parameters

| Type Parameter                                                | Default type |
| ------------------------------------------------------------- | ------------ |
| <a id="type-parameter-c-4"></a> `C` _extends_ `object`        | -            |
| <a id="type-parameter-value"></a> `Value`                     | -            |
| <a id="type-parameter-s-1"></a> `S` _extends_ `ToolInput`     | `ToolInput`  |
| <a id="type-parameter-paged"></a> `Paged` _extends_ `boolean` | `boolean`    |

---

### RunResult

```ts
type RunResult<T = never, I extends string | null = string | null> = TurnDetails<I> &
  ((object & Completed<T>) | I extends null ? never : (object & PublicResponse) | (object & PublicResponse));
```

Show interrupt when present. Only actionStatus of "completed" confirms a write. Use finishReason for the turn itself.

#### Type Parameters

| Type Parameter                                                   | Default type       |
| ---------------------------------------------------------------- | ------------------ |
| <a id="type-parameter-t-3"></a> `T`                              | `never`            |
| <a id="type-parameter-i-1"></a> `I` _extends_ `string` \| `null` | `string` \| `null` |

---

### Tools

```ts
type Tools<C extends object = never> = Record<string, ToolOperation<C>>;
```

Reusable tools. Use satisfies Tools to preserve each tool’s service requirements, or Tools<C> for a shared context.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-5"></a> `C` _extends_ `object` | `never`      |

---

### ToolServices

```ts
type ToolServices<T extends Tools> = T[keyof T & string] extends ToolOperation<infer C> ? C : never;
```

The combined application context required by every tool in a map.

#### Type Parameters

| Type Parameter                                                  |
| --------------------------------------------------------------- |
| <a id="type-parameter-t-4"></a> `T` _extends_ [`Tools`](#tools) |

## Functions

### createAgent()

```ts
function createAgent<O extends Connection>(
  input: O &
    (object extends O['tools'] ? unknown : O extends object ? unknown : never) &
    (HasAction<Entries<Required<O>>> extends false ? object : unknown) &
    ExactKeys<O, AgentOptions<object, string>> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions & Options & { tools: Record<string, ToolOperation<never>> }> &
    (O['model'] extends Readonly<Record<Tier, Model>> ? object : unknown),
): Agent<ThreadContext<O>, StorageMode<O>>;
```

Connect a model to optional tools once, then reuse the agent with each caller's context.

#### Type Parameters

| Type Parameter                                           |
| -------------------------------------------------------- |
| <a id="type-parameter-o"></a> `O` _extends_ `Connection` |

#### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Description                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `input`   | `O` & (`object` _extends_ `O`\[`"tools"`\] ? `unknown` : `O` _extends_ `object` ? `unknown` : `never`) & (`HasAction`\<`Entries`\<`Required`\<`O`\>\>\> _extends_ `false` ? `object` : `unknown`) & `ExactKeys`\<`O`, [`AgentOptions`](@agent-inside.core.server.md#agentoptions)\<`object`, `string`\>\> & `ExactKeys`\<`Exclude`\<`O`, `SdkSettings`\>, `DirectOptions` & Options & \{ tools: Record\<string, ToolOperation\<never\>\>; \}\> & (`O`\[`"model"`\] _extends_ `Readonly`\<`Record`\<`Tier`, `Model`\>\> ? `object` : `unknown`) | The model, tools and optional conversation storage. Supply a storage version for approvals. |

#### Returns

[`Agent`](#agent)\<`ThreadContext`\<`O`\>, `StorageMode`\<`O`\>\>

#### Since

0.1.0

---

### tool()

#### Call Signature

```ts
function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Output = FinalOutput<Result>,
  Raw = unknown,
  T extends object = object,
>(
  options: T &
    ToolKeys<T> &
    Explicit<S, Result, C, Output, Raw, ToolKind.Read, ActionContext<C>> & {
      outputSchema: StandardSchemaV1<Raw, Output>;
    },
): PortableRead<C extends object ? C : object, Output, InputOf<S>, Paging<T>>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type              |
| ------------------------------------------------------------------------ | ------------------------- |
| <a id="type-parameter-s-2"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`               |
| <a id="type-parameter-result"></a> `Result`                              | `unknown`                 |
| <a id="type-parameter-c-6"></a> `C` _extends_ `object` \| `undefined`    | `undefined`               |
| <a id="type-parameter-output-1"></a> `Output`                            | `FinalOutput`\<`Result`\> |
| <a id="type-parameter-raw"></a> `Raw`                                    | `unknown`                 |
| <a id="type-parameter-t-5"></a> `T` _extends_ `object`                   | `object`                  |

##### Parameters

| Parameter | Type                                                                                                                                                      | Description                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & `ToolKeys`\<`T`\> & Explicit\<S, Result, C, Output, Raw, ToolKind.Read, ActionContext\<C\>\> & \{ outputSchema: StandardSchemaV1\<Raw, Output\>; \} | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableRead`](#portableread)\<`C` _extends_ `object` ? `C` : `object`, `Output`, `InputOf`\<`S`\>, `Paging`\<`T`\>\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<S extends ToolInput | undefined = undefined, Result = unknown, C extends object | undefined = undefined, Raw = Fields, T extends object = object>(options: T & ToolKeys<T> & Explicit<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext<C> & { readonly expectedVersion: string; readonly idempotencyKey: string; }> & { ...; }): PortableAction<C extends object ? C : object, InputOf<S>, T extends object ? V : T extends object ? Awaited<V> : never, T extends
  | {
  preview: unknown;
}
  | {
  previewInChat: unknown;
} ? true : false>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-3"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-1"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-7"></a> `C` _extends_ `object` \| `undefined`    | `undefined`  |
| <a id="type-parameter-raw-1"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-6"></a> `T` _extends_ `object`                   | `object`     |

##### Parameters

| Parameter | Type                                                                                                                                                                                          | Description                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & `ToolKeys`\<`T`\> & Explicit\<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext\<C\> & \{ readonly expectedVersion: string; readonly idempotencyKey: string; \}\> & \{ ...; \} | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableAction`](#portableaction)\<`C` _extends_ `object` ? `C` : `object`, `InputOf`\<`S`\>, `T` _extends_ `object` ? `V` : `T` _extends_ `object` ? `Awaited`\<`V`\> : `never`, `T` _extends_
\| \{
`preview`: `unknown`;
\}
\| \{
`previewInChat`: `unknown`;
\} ? `true` : `false`\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Raw = Fields,
  T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext<C>>,
): PortableAction<
  C extends object ? C : object,
  InputOf<S>,
  T extends object ? V : T extends object ? Awaited<V> : never,
  T extends
    | {
        preview: unknown;
      }
    | {
        previewInChat: unknown;
      }
    ? true
    : false
>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-4"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-2"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-8"></a> `C` _extends_ `object` \| `undefined`    | `undefined`  |
| <a id="type-parameter-raw-2"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-7"></a> `T` _extends_ `object`                   | `object`     |

##### Parameters

| Parameter | Type                                                                                              | Description                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & Explicit\<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext\<C\>\> | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableAction`](#portableaction)\<`C` _extends_ `object` ? `C` : `object`, `InputOf`\<`S`\>, `T` _extends_ `object` ? `V` : `T` _extends_ `object` ? `Awaited`\<`V`\> : `never`, `T` _extends_
\| \{
`preview`: `unknown`;
\}
\| \{
`previewInChat`: `unknown`;
\} ? `true` : `false`\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<S extends ToolInput | undefined = undefined, Result = unknown, C extends object | undefined = undefined, Raw = Fields, T extends object = object>(options: T & ToolKeys<T> & (({ kind: ToolKind.Proposal; execute?: undefined; approval?: undefined; preview?: undefined; previewInChat?: undefined; reconcile?: undefined; toModelOutput?: undefined; reply?: undefined; } & { ...; } & { ...; } & { ...; }) | ... 12 more ... | ({ ...; } & ... 4 more ... & ([...] extends [...] ? { ...;...): ToolOperation<C extends object ? C : object>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-5"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-3"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-9"></a> `C` _extends_ `object` \| `undefined`    | `undefined`  |
| <a id="type-parameter-raw-3"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-8"></a> `T` _extends_ `object`                   | `object`     |

##### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                                                                      | Description                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & ((\{ kind: ToolKind.Proposal; execute?: undefined; approval?: undefined; preview?: undefined; previewInChat?: undefined; reconcile?: undefined; toModelOutput?: undefined; reply?: undefined; \} & \{ ...; \} & \{ ...; \} & \{ ...; \}) \| ... 12 more ... \| (\{ ...; \} & ... 4 more ... & (\[...\] extends \[...\] ? \{ ...;... | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`ToolOperation`](#tooloperation)\<`C` _extends_ `object` ? `C` : `object`\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Output = FinalOutput<Result>,
  Raw = unknown,
  T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, Output, Raw, ToolKind.Read, ActionContext<C>>,
): PortableRead<C extends object ? C : object, NoInfer<Output | FinalOutput<Result>>, InputOf<S>, Paging<T>>;
```

Register an existing read. Its argument is the object parsed by inputSchema.

##### Type Parameters

| Type Parameter                                                           | Default type              |
| ------------------------------------------------------------------------ | ------------------------- |
| <a id="type-parameter-s-6"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`               |
| <a id="type-parameter-result-4"></a> `Result`                            | `unknown`                 |
| <a id="type-parameter-c-10"></a> `C` _extends_ `object` \| `undefined`   | `undefined`               |
| <a id="type-parameter-output-2"></a> `Output`                            | `FinalOutput`\<`Result`\> |
| <a id="type-parameter-raw-4"></a> `Raw`                                  | `unknown`                 |
| <a id="type-parameter-t-9"></a> `T` _extends_ `object`                   | `object`                  |

##### Parameters

| Parameter | Type                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & Explicit\<S, Result, C, Output, Raw, ToolKind.Read, ActionContext\<C\>\> |

##### Returns

[`PortableRead`](#portableread)\<`C` _extends_ `object` ? `C` : `object`, `NoInfer`\<`Output` \| `FinalOutput`\<`Result`\>\>, `InputOf`\<`S`\>, `Paging`\<`T`\>\>

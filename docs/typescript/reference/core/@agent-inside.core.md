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

### ActionContext

Tool context with the business idempotency key and expected revision when available.

#### Extends

- [`ToolContext`](#toolcontext)\<`C`\>

#### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-c"></a> `C` |

#### Properties

##### abortSignal?

```ts
readonly abortSignal?: AbortSignal;
```

###### Inherited from

[`ToolContext`](#toolcontext).[`abortSignal`](#abortsignal-1)

##### context

```ts
readonly context: C;
```

Private server services. Never included in a model prompt.

###### Inherited from

[`ToolContext`](#toolcontext).[`context`](#context-1)

##### expectedVersion?

```ts
readonly expectedVersion?: string;
```

##### idempotencyKey?

```ts
readonly idempotencyKey?: string;
```

On confirmed writes, pass this key to the business API for idempotency.

##### progress?

```ts
readonly progress?: (stage: string, detail?: string) => Promise<void>;
```

Optional screen progress channel. Use only display-safe stage and detail values.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `stage`   | `string` |
| `detail?` | `string` |

###### Returns

`Promise`\<`void`\>

###### Inherited from

[`ToolContext`](#toolcontext).[`progress`](#progress-1)

##### toolCallId

```ts
readonly toolCallId: string;
```

Provider call ID, or a fresh ID for a local invocation.

###### Inherited from

[`ToolContext`](#toolcontext).[`toolCallId`](#toolcallid-1)

---

### Agent

Run individual turns, handle HTTP requests or continue a conversation through a thread.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` | `object`     |

#### Properties

##### run

```ts
run: (<S, T>(
  message: AgentInput | Request,
  options: T &
    ExactKeys<
      T,
      (
        | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
        | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
      ) &
        object
    > &
    (T extends object ? object : unknown) &
    object,
) =>
  Promise<
    RunResult<
      InferOutput<S>,
      T extends object
        ? string
        : 'threadId' extends keyof T
          ? T[keyof T & 'threadId'] extends undefined
            ? null
            : Id
          : null
    >
  >) &
  (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) =>
    Promise<
      RunResult<
        never,
        T extends object
          ? string
          : 'threadId' extends keyof T
            ? T[keyof T & 'threadId'] extends undefined
              ? null
              : Id
            : null
      >
    >);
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
    ExactKeys<
      T,
      (
        | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
        | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
      ) &
        object
    > &
    (T extends object ? object : unknown) &
    object,
) =>
  StreamedRun<
    InferOutput<S>,
    T extends object
      ? string
      : 'threadId' extends keyof T
        ? T[keyof T & 'threadId'] extends undefined
          ? null
          : Id
        : null
  >) &
  (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) =>
    StreamedRun<
      never,
      T extends object
        ? string
        : 'threadId' extends keyof T
          ? T[keyof T & 'threadId'] extends undefined
            ? null
            : Id
          : null
    >);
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

Handle a POST request and return JSON or a stream of server-sent events based on the Accept header.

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
thread<T extends object = ThreadOptions>(options?: T & ThreadOptions & ExactKeys<T, ThreadOptions>): Thread<C, undefined>;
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

[`Thread`](#thread-3)\<`C`, `undefined`\>

---

### AgentOf

Agent with the context requirements and thread capabilities inferred from its tool definitions.

#### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-o"></a> `O` |

#### Properties

##### run

```ts
run: (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, (
  | StructuredOptions<NoTopLevelLimits & object & (object extends Services<Entries<...>> ? object : object) & object & object>
  | StructuredOptions<NoTopLevelLimits & object & (object extends Services<Entries<...>> ? object : object) & object & object>) & object> & (T extends object ? object : unknown) & object) => Promise<RunResult<InferOutput<S>, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>>) & (<T>(message: AgentInput | Request, ...args: Args<Services<Entries<O>>, RunSettings<T, RunOptions<Services<Entries<O>>>>>) => Promise<RunResult<never, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>>);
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
runStreamed: (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, (
  | StructuredOptions<NoTopLevelLimits & object & (object extends Services<Entries<...>> ? object : object) & object & object>
  | StructuredOptions<NoTopLevelLimits & object & (object extends Services<Entries<...>> ? object : object) & object & object>) & object> & (T extends object ? object : unknown) & object) => StreamedRun<InferOutput<S>, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>) & (<T>(message: AgentInput | Request, ...args: Args<Services<Entries<O>>, RunSettings<T, RunOptions<Services<Entries<O>>>>>) => StreamedRun<never, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>);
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
| NoTopLevelLimits & { instructions?: string | undefined; onEvent?: Observer | undefined; limits?: InvocationLimits | undefined; ephemeral?: Readonly<...> | undefined; output?: ModelSchema | undefined; signal?: AbortSignal | undefined; } & (({ ...; } | { ...; }) & ... 1 more ... & { ...; }) = HttpOptions<Services<Entries<O>>>>(request: Request, ...args: Args<Services<Entries<O>>, RunSettings<T, HttpOptions<Services<Entries<O>>>>>): Promise<Response>;
```

Handle a POST request and return JSON or a stream of server-sent events based on the Accept header.

###### Type Parameters

| Type Parameter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Default type                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| <a id="type-parameter-t-2"></a> `T` _extends_ \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) | `HttpOptions`\<`Services`\<`Entries`\<`O`\>\>\> |

###### Parameters

| Parameter | Type                                                                                                            | Description                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `request` | `Request`                                                                                                       | A message or an explicit decision for a pending action on an existing thread. Request text/event-stream for progress events. |
| ...`args` | `Args`\<`Services`\<`Entries`\<`O`\>\>, `RunSettings`\<`T`, `HttpOptions`\<`Services`\<`Entries`\<`O`\>\>\>\>\> | Turn options. Supply context when required by your tools.                                                                    |

###### Returns

`Promise`\<`Response`\>

###### Since

0.3.0

##### thread()

```ts
thread<T extends object = ThreadOptions>(options?: T & ThreadOptions & ExactKeys<T, ThreadOptions>): Thread<Services<Entries<O>>, undefined>;
```

Allocate a handle without saving, or reopen an ID authorized by the application.

###### Type Parameters

| Type Parameter                                         | Default type    |
| ------------------------------------------------------ | --------------- |
| <a id="type-parameter-t-3"></a> `T` _extends_ `object` | `ThreadOptions` |

###### Parameters

| Parameter  | Type                                                        |
| ---------- | ----------------------------------------------------------- |
| `options?` | `T` & `ThreadOptions` & `ExactKeys`\<`T`, `ThreadOptions`\> |

###### Returns

[`Thread`](#thread-3)\<`Services`\<`Entries`\<`O`\>\>, `undefined`\>

##### threads()

###### Call Signature

```ts
threads(storage: AgentStorage): StoredAgent<Services<Entries<O>>, undefined>;
```

Attach a conversation store for authorized thread IDs.

###### Parameters

| Parameter | Type                            | Description     |
| --------- | ------------------------------- | --------------- |
| `storage` | [`AgentStorage`](#agentstorage) | A thread store. |

###### Returns

[`StoredAgent`](#storedagent)\<`Services`\<`Entries`\<`O`\>\>, `undefined`\>

###### Since

0.3.0

###### Call Signature

```ts
threads<E extends ExecutionConfig>(storage: LockedStorage, execution: E & ExactKeys<E, ExecutionConfig> & (HasAction<Entries<O>> extends false ? never : unknown)): StoredAgent<Services<Entries<O>>, E>;
```

Use a store with exclusive locking to support action approvals.

###### Type Parameters

| Type Parameter                                                                    |
| --------------------------------------------------------------------------------- |
| <a id="type-parameter-e"></a> `E` _extends_ [`ExecutionConfig`](#executionconfig) |

###### Parameters

| Parameter   | Type                                                                                                                                        | Description                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `storage`   | `LockedStorage`                                                                                                                             | A store that locks the conversation during each turn. |
| `execution` | `E` & `ExactKeys`\<`E`, [`ExecutionConfig`](#executionconfig)\> & (`HasAction`\<`Entries`\<`O`\>\> _extends_ `false` ? `never` : `unknown`) | Versioning and approval settings for durable actions. |

###### Returns

[`StoredAgent`](#storedagent)\<`Services`\<`Entries`\<`O`\>\>, `E`\>

###### Since

0.3.0

---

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

---

### PortableRead

A read registered with tool() that retains its input schema, result type and required context.

#### Extends

- [`ToolOperation`](#tooloperation)\<`C`\>

#### Type Parameters

| Type Parameter                                                | Default type |
| ------------------------------------------------------------- | ------------ |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object`        | -            |
| <a id="type-parameter-value"></a> `Value`                     | -            |
| <a id="type-parameter-s"></a> `S` _extends_ `ToolInput`       | `ToolInput`  |
| <a id="type-parameter-paged"></a> `Paged` _extends_ `boolean` | `boolean`    |

#### Properties

##### \[publicOutput\]?

```ts
readonly [publicOutput]?: () => Record<string, unknown> | undefined;
```

###### Returns

`Record`\<`string`, `unknown`\> \| `undefined`

###### Inherited from

[`ToolOperation`](#tooloperation).[`[publicOutput]`](#publicoutput-1)

##### \[readDefinition\]

```ts
readonly [readDefinition]: true;
```

##### \[readInput\]?

```ts
readonly [readInput]?: object;
```

###### paged

```ts
paged: Paged;
```

###### schema

```ts
schema: S;
```

###### value

```ts
value: Value;
```

##### \[requiresContext\]?

```ts
readonly [requiresContext]?: (context: C) => void;
```

###### Parameters

| Parameter | Type |
| --------- | ---- |
| `context` | `C`  |

###### Returns

`void`

###### Inherited from

[`ToolOperation`](#tooloperation).[`[requiresContext]`](#requirescontext-1)

##### title?

```ts
readonly title?: string;
```

###### Inherited from

[`ToolOperation`](#tooloperation).[`title`](#title-2)

#### Methods

##### \[bind\]()

```ts
[bind](name: string, io: SchemaView):
  | {
  approval?: undefined;
  description: string;
  execute: (call: ToolCall, ctx: unknown) => Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "proposed";
   }
    | undefined>;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Proposal;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
}
  | {
  approval?: undefined;
  description: string;
  hasPreview?: boolean;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Action;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
  execute(call: ToolCall, ctx: unknown): Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "confirmation_required";
   }
     | {
     result: unknown;
     status: "completed";
   }
    | undefined>;
}
  | ReadTool & object;
```

###### Parameters

| Parameter | Type         |
| --------- | ------------ |
| `name`    | `string`     |
| `io`      | `SchemaView` |

###### Returns

###### Type Literal

```ts
{
  approval?: undefined;
  description: string;
  execute: (call: ToolCall, ctx: unknown) => Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "proposed";
   }
    | undefined>;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Proposal;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
}
```

###### approval?

```ts
approval?: undefined;
```

###### description

```ts
description: string;
```

###### execute

```ts
execute: (call: ToolCall, ctx: unknown) =>
  Promise<
    | {
        proposal: {
          args: object & object;
          name: string;
        };
        status: 'proposed';
      }
    | undefined
  >;
```

###### Parameters

| Parameter | Type       |
| --------- | ---------- |
| `call`    | `ToolCall` |
| `ctx`     | `unknown`  |

###### Returns

`Promise`\<
\| \{
`proposal`: \{
`args`: `object` & `object`;
`name`: `string`;
\};
`status`: `"proposed"`;
\}
\| `undefined`\>

###### kind?

```ts
kind?: undefined;
```

###### name

```ts
name: string;
```

###### needsApproval?

```ts
needsApproval?: undefined;
```

###### operationKind

```ts
operationKind: Proposal;
```

###### paginate?

```ts
paginate?: undefined;
```

###### parameters

```ts
parameters: object;
```

###### preview?

```ts
preview?: undefined;
```

###### strict

```ts
strict: boolean;
```

###### validate

```ts
validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | (Promise<boolean>);
```

Validate the proposed call and optionally report invalid fields.

###### Parameters

| Parameter  | Type                             |
| ---------- | -------------------------------- |
| `call`     | `ToolCall`                       |
| `invalid?` | (`fields`: `string`[]) => `void` |

###### Returns

`boolean` \| `Promise`\<`boolean`\>

---

###### Type Literal

```ts
{
  approval?: undefined;
  description: string;
  hasPreview?: boolean;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Action;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
  execute(call: ToolCall, ctx: unknown): Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "confirmation_required";
   }
     | {
     result: unknown;
     status: "completed";
   }
    | undefined>;
}
```

###### approval?

```ts
approval?: undefined;
```

###### description

```ts
description: string;
```

###### hasPreview?

```ts
hasPreview?: boolean = !!options.preview;
```

###### kind?

```ts
kind?: undefined;
```

###### name

```ts
name: string;
```

###### needsApproval?

```ts
needsApproval?: undefined;
```

###### operationKind

```ts
operationKind: Action;
```

###### paginate?

```ts
paginate?: undefined;
```

###### parameters

```ts
parameters: object;
```

###### preview?

```ts
preview?: undefined;
```

###### strict

```ts
strict: boolean;
```

###### validate

```ts
validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | (Promise<boolean>);
```

Validate the proposed call and optionally report invalid fields.

###### Parameters

| Parameter  | Type                             |
| ---------- | -------------------------------- |
| `call`     | `ToolCall`                       |
| `invalid?` | (`fields`: `string`[]) => `void` |

###### Returns

`boolean` \| `Promise`\<`boolean`\>

###### execute()

```ts
execute(call: ToolCall, ctx: unknown): Promise<
  | {
  proposal: {
     args: object & object;
     name: string;
  };
  status: "confirmation_required";
}
  | {
  result: unknown;
  status: "completed";
}
| undefined>;
```

###### Parameters

| Parameter | Type       |
| --------- | ---------- |
| `call`    | `ToolCall` |
| `ctx`     | `unknown`  |

###### Returns

`Promise`\<
\| \{
`proposal`: \{
`args`: `object` & `object`;
`name`: `string`;
\};
`status`: `"confirmation_required"`;
\}
\| \{
`result`: `unknown`;
`status`: `"completed"`;
\}
\| `undefined`\>

---

`ReadTool` & `object`

###### Inherited from

[`ToolOperation`](#tooloperation).[`[bind]`](#bind-1)

---

### StoredAgent

A configured conversation store can also support resumable operations.

#### Type Parameters

| Type Parameter                                         | Default type                          |
| ------------------------------------------------------ | ------------------------------------- |
| <a id="type-parameter-c-3"></a> `C` _extends_ `object` | -                                     |
| <a id="type-parameter-e-1"></a> `E` _extends_ `Mode`   | [`ExecutionConfig`](#executionconfig) |

#### Properties

##### run

```ts
run:
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, (
  | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
  | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>) & object> & (T extends object ? object : unknown) & object) => Promise<RunResult<InferOutput<S>, T extends object ? string : "threadId" extends keyof T ? T[keyof ... & "threadId"] extends undefined ? null : Id : null>>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) => Promise<RunResult<never, T extends object ? string : "threadId" extends keyof T ? T[keyof ... & "threadId"] extends undefined ? null : Id : null>>)
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, StructuredOptions<Omit<RunOptions<C>, "prior">> & object> & (T extends object ? object : unknown) & object) => Promise<RunResult<InferOutput<S>, string>>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, Omit<RunOptions<C>, "prior">>>) => Promise<RunResult<never, string>>);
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
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, (
  | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>
  | StructuredOptions<NoTopLevelLimits & object & (object extends C ? object : object) & object & object>) & object> & (T extends object ? object : unknown) & object) => StreamedRun<InferOutput<S>, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, RunOptions<C>>>) => StreamedRun<never, T extends object ? string : "threadId" extends keyof T ? T[keyof T & "threadId"] extends undefined ? null : Id : null>)
  | (<S, T>(message: AgentInput | Request, options: T & ExactKeys<T, StructuredOptions<Omit<RunOptions<C>, "prior">> & object> & (T extends object ? object : unknown) & object) => StreamedRun<InferOutput<S>, string>) & (<T>(message: AgentInput | Request, ...args: Args<C, RunSettings<T, Omit<RunOptions<C>, "prior">>>) => StreamedRun<never, string>);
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
| NoTopLevelLimits & { instructions?: string | undefined; onEvent?: Observer | undefined; limits?: InvocationLimits | undefined; ephemeral?: Readonly<...> | undefined; output?: ModelSchema | undefined; signal?: AbortSignal | undefined; } & (({ ...; } | { ...; }) & ... 1 more ... & { ...; }) = HttpOptions<C> & (E extends undefined ? unknown : object)>(request: Request, ...args: Args<C, RunSettings<T, HttpOptions<C> & (E extends undefined ? unknown : object)>>): Promise<Response>;
```

Handle a POST request and return JSON or a stream of server-sent events based on the Accept header.

###### Type Parameters

| Type Parameter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Default type                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| <a id="type-parameter-t-4"></a> `T` _extends_ \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) \| NoTopLevelLimits & \{ instructions?: string \| undefined; onEvent?: Observer \| undefined; limits?: InvocationLimits \| undefined; ephemeral?: Readonly\<...\> \| undefined; output?: ModelSchema \| undefined; signal?: AbortSignal \| undefined; \} & ((\{ ...; \} \| \{ ...; \}) & ... 1 more ... & \{ ...; \}) | `HttpOptions`\<`C`\> & (`E` _extends_ `undefined` ? `unknown` : `object`) |

###### Parameters

| Parameter | Type                                                                                                           | Description                                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `request` | `Request`                                                                                                      | A message or an explicit decision for a pending action on an existing thread. Request text/event-stream for progress events. |
| ...`args` | `Args`\<`C`, `RunSettings`\<`T`, `HttpOptions`\<`C`\> & (`E` _extends_ `undefined` ? `unknown` : `object`)\>\> | Turn options. Supply context when required by your tools.                                                                    |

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
| <a id="type-parameter-t-5"></a> `T` _extends_ `object` | `ThreadOptions` |

###### Parameters

| Parameter  | Type                                                        |
| ---------- | ----------------------------------------------------------- |
| `options?` | `T` & `ThreadOptions` & `ExactKeys`\<`T`, `ThreadOptions`\> |

###### Returns

[`Thread`](#thread-3)\<`C`, `E`\>

---

### StreamedRun

A running turn with optional progress events, controls and an independently awaitable result.

#### Type Parameters

| Type Parameter                                   | Default type |
| ------------------------------------------------ | ------------ |
| <a id="type-parameter-t-6"></a> `T`              | `never`      |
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
| <a id="type-parameter-c-4"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-e-2"></a> `E` _extends_ `Mode`   | `undefined`  |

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
    ExactKeys<T, StructuredOptions<ThreadRunOptions<C>> & object> &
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
    ExactKeys<T, StructuredOptions<ThreadRunOptions<C>> & object> &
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

### ToolContext

Private application services, call ID and optional cancellation and progress channels for one invocation.

#### Extends

- `CallChannels`

#### Extended by

- [`ActionContext`](#actioncontext)

#### Type Parameters

| Type Parameter                      |
| ----------------------------------- |
| <a id="type-parameter-c-5"></a> `C` |

#### Properties

##### abortSignal?

```ts
readonly abortSignal?: AbortSignal;
```

###### Inherited from

`CallChannels.abortSignal`

##### context

```ts
readonly context: C;
```

Private server services. Never included in a model prompt.

##### progress?

```ts
readonly progress?: (stage: string, detail?: string) => Promise<void>;
```

Optional screen progress channel. Use only display-safe stage and detail values.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `stage`   | `string` |
| `detail?` | `string` |

###### Returns

`Promise`\<`void`\>

###### Inherited from

`CallChannels.progress`

##### toolCallId

```ts
readonly toolCallId: string;
```

Provider call ID, or a fresh ID for a local invocation.

---

### ToolOperation

A reusable tool definition that receives its name from the key in the application's tool map.

#### Extended by

- [`PortableRead`](#portableread)

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-6"></a> `C` _extends_ `object` | `object`     |

#### Properties

##### \[publicOutput\]?

```ts
readonly [publicOutput]?: () => Record<string, unknown> | undefined;
```

###### Returns

`Record`\<`string`, `unknown`\> \| `undefined`

##### \[requiresContext\]?

```ts
readonly [requiresContext]?: (context: C) => void;
```

###### Parameters

| Parameter | Type |
| --------- | ---- |
| `context` | `C`  |

###### Returns

`void`

##### title?

```ts
readonly title?: string;
```

#### Methods

##### \[bind\]()

```ts
[bind](name: string, io: SchemaView):
  | {
  approval?: undefined;
  description: string;
  execute: (call: ToolCall, ctx: unknown) => Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "proposed";
   }
    | undefined>;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Proposal;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
}
  | {
  approval?: undefined;
  description: string;
  hasPreview?: boolean;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Action;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
  execute(call: ToolCall, ctx: unknown): Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "confirmation_required";
   }
     | {
     result: unknown;
     status: "completed";
   }
    | undefined>;
}
  | ReadTool & object;
```

###### Parameters

| Parameter | Type         |
| --------- | ------------ |
| `name`    | `string`     |
| `io`      | `SchemaView` |

###### Returns

###### Type Literal

```ts
{
  approval?: undefined;
  description: string;
  execute: (call: ToolCall, ctx: unknown) => Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "proposed";
   }
    | undefined>;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Proposal;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
}
```

###### approval?

```ts
approval?: undefined;
```

###### description

```ts
description: string;
```

###### execute

```ts
execute: (call: ToolCall, ctx: unknown) =>
  Promise<
    | {
        proposal: {
          args: object & object;
          name: string;
        };
        status: 'proposed';
      }
    | undefined
  >;
```

###### Parameters

| Parameter | Type       |
| --------- | ---------- |
| `call`    | `ToolCall` |
| `ctx`     | `unknown`  |

###### Returns

`Promise`\<
\| \{
`proposal`: \{
`args`: `object` & `object`;
`name`: `string`;
\};
`status`: `"proposed"`;
\}
\| `undefined`\>

###### kind?

```ts
kind?: undefined;
```

###### name

```ts
name: string;
```

###### needsApproval?

```ts
needsApproval?: undefined;
```

###### operationKind

```ts
operationKind: Proposal;
```

###### paginate?

```ts
paginate?: undefined;
```

###### parameters

```ts
parameters: object;
```

###### preview?

```ts
preview?: undefined;
```

###### strict

```ts
strict: boolean;
```

###### validate

```ts
validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | (Promise<boolean>);
```

Validate the proposed call and optionally report invalid fields.

###### Parameters

| Parameter  | Type                             |
| ---------- | -------------------------------- |
| `call`     | `ToolCall`                       |
| `invalid?` | (`fields`: `string`[]) => `void` |

###### Returns

`boolean` \| `Promise`\<`boolean`\>

---

###### Type Literal

```ts
{
  approval?: undefined;
  description: string;
  hasPreview?: boolean;
  kind?: undefined;
  name: string;
  needsApproval?: undefined;
  operationKind: Action;
  paginate?: undefined;
  parameters: object;
  preview?: undefined;
  strict: boolean;
  validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | Promise<boolean>;
  execute(call: ToolCall, ctx: unknown): Promise<
     | {
     proposal: {
        args: object & object;
        name: string;
     };
     status: "confirmation_required";
   }
     | {
     result: unknown;
     status: "completed";
   }
    | undefined>;
}
```

###### approval?

```ts
approval?: undefined;
```

###### description

```ts
description: string;
```

###### hasPreview?

```ts
hasPreview?: boolean = !!options.preview;
```

###### kind?

```ts
kind?: undefined;
```

###### name

```ts
name: string;
```

###### needsApproval?

```ts
needsApproval?: undefined;
```

###### operationKind

```ts
operationKind: Action;
```

###### paginate?

```ts
paginate?: undefined;
```

###### parameters

```ts
parameters: object;
```

###### preview?

```ts
preview?: undefined;
```

###### strict

```ts
strict: boolean;
```

###### validate

```ts
validate: (call: ToolCall, invalid?: (fields: string[]) => void) => boolean | (Promise<boolean>);
```

Validate the proposed call and optionally report invalid fields.

###### Parameters

| Parameter  | Type                             |
| ---------- | -------------------------------- |
| `call`     | `ToolCall`                       |
| `invalid?` | (`fields`: `string`[]) => `void` |

###### Returns

`boolean` \| `Promise`\<`boolean`\>

###### execute()

```ts
execute(call: ToolCall, ctx: unknown): Promise<
  | {
  proposal: {
     args: object & object;
     name: string;
  };
  status: "confirmation_required";
}
  | {
  result: unknown;
  status: "completed";
}
| undefined>;
```

###### Parameters

| Parameter | Type       |
| --------- | ---------- |
| `call`    | `ToolCall` |
| `ctx`     | `unknown`  |

###### Returns

`Promise`\<
\| \{
`proposal`: \{
`args`: `object` & `object`;
`name`: `string`;
\};
`status`: `"confirmation_required"`;
\}
\| \{
`result`: `unknown`;
`status`: `"completed"`;
\}
\| `undefined`\>

---

`ReadTool` & `object`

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

### AgentErrorCode

```ts
type AgentErrorCode = (typeof AgentErrorCode)[keyof typeof AgentErrorCode];
```

Stable machine-readable codes for assistant failures; clients translate these, not messages.

---

### AgentEvent

```ts
type AgentEvent = EventMetadata & EventBody;
```

A sequenced observation delivered to the host's onEvent callback during a run.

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

### AgentOptions

```ts
type AgentOptions<C extends object = object, N extends string = string> = DirectOptions<C, N> | SdkOptions<C, N>;
```

Configure an AI SDK model or a direct transport with the same application tools.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-7"></a> `C` _extends_ `object` | `object`     |
| <a id="type-parameter-n"></a> `N` _extends_ `string`   | `string`     |

---

### AgentResponse

```ts
type AgentResponse<
  T = {
    finishReason: 'completed';
    text: string;
  },
> =
  | {
      data: T;
      meta: ResponseMetadata & object;
    }
  | {
      data: {
        text: string;
      };
      meta: ResponseMetadata & object;
    };
```

Successful JSON body or terminal SSE reply, before client validation.

#### Type Parameters

| Type Parameter                      | Default type |
| ----------------------------------- | ------------ |
| <a id="type-parameter-t-7"></a> `T` | `object`     |

---

### AgentStorage

```ts
type AgentStorage = object;
```

Conversation storage for an agent's threads.

#### Properties

##### conversations

```ts
conversations: ThreadStore;
```

---

### ExecutionConfig

```ts
type ExecutionConfig = object;
```

Configure versioned action approvals on a locked thread store.

#### Properties

##### ttlMs?

```ts
readonly ttlMs?: number;
```

##### version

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
| <a id="type-parameter-c-8"></a> `C` _extends_ `object`            | -            |
| <a id="type-parameter-s-1"></a> `S` _extends_ `ToolInput`         | `ToolInput`  |
| <a id="type-parameter-output"></a> `Output`                       | `unknown`    |
| <a id="type-parameter-preview"></a> `Preview` _extends_ `boolean` | `boolean`    |

#### Type Declaration

##### \[actionDefinition\]

```ts
readonly [actionDefinition]: true;
```

##### \[actionInput\]?

```ts
readonly [actionInput]?: object;
```

###### \[actionInput\].output

```ts
output: Output;
```

###### \[actionInput\].preview

```ts
preview: Preview;
```

###### \[actionInput\].schema

```ts
schema: S;
```

---

### Provider

```ts
type Provider = Transport & object;
```

A provider that also ships default model ids per tier.

#### Type Declaration

##### models

```ts
models: Record<Tier, string>;
```

---

### RunEvent

```ts
type RunEvent<T = never, I extends Id = Id> = StreamEvent<RunResult<T, I>>;
```

A streamed progress update or the final run.completed event carrying the result.

#### Type Parameters

| Type Parameter                                     | Default type |
| -------------------------------------------------- | ------------ |
| <a id="type-parameter-t-8"></a> `T`                | `never`      |
| <a id="type-parameter-i-1"></a> `I` _extends_ `Id` | `Id`         |

---

### RunOptions

```ts
type RunOptions<C extends object = object> = ThreadRunOptions<C> &
  (
    | {
        prior?: never;
        threadId?: string;
      }
    | {
        prior?: readonly (readonly [string, string])[];
        threadId?: undefined;
      }
  );
```

Settings for a single turn or an authorized existing conversation.

#### Type Parameters

| Type Parameter                                         | Default type |
| ------------------------------------------------------ | ------------ |
| <a id="type-parameter-c-9"></a> `C` _extends_ `object` | `object`     |

---

### RunResult

```ts
type RunResult<T = never, I extends string | null = string | null> = TurnDetails<I> &
  ((object & Completed<T>) | I extends null ? never : (object & PublicResponse) | (object & PublicResponse));
```

Inspect finishReason to distinguish a completed reply, a pending decision or a stopped run.

#### Type Parameters

| Type Parameter                                                   | Default type       |
| ---------------------------------------------------------------- | ------------------ |
| <a id="type-parameter-t-9"></a> `T`                              | `never`            |
| <a id="type-parameter-i-2"></a> `I` _extends_ `string` \| `null` | `string` \| `null` |

---

### ThreadRunOptions

```ts
type ThreadRunOptions<C extends object = object> = ExecutionOptions<C> & object;
```

Settings for one turn on a thread that already holds its ID.

#### Type Parameters

| Type Parameter                                          | Default type |
| ------------------------------------------------------- | ------------ |
| <a id="type-parameter-c-10"></a> `C` _extends_ `object` | `object`     |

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

### Tools

```ts
type Tools<C extends object = never> = Record<string, ToolOperation<C>>;
```

Reusable tools. Use satisfies Tools to preserve each tool’s service requirements, or Tools<C> for a shared context.

#### Type Parameters

| Type Parameter                                          | Default type |
| ------------------------------------------------------- | ------------ |
| <a id="type-parameter-c-11"></a> `C` _extends_ `object` | `never`      |

---

### ToolServices

```ts
type ToolServices<T extends Tools> = T[keyof T & string] extends ToolOperation<infer C> ? C : never;
```

The combined application context required by every tool in a map.

#### Type Parameters

| Type Parameter                                                   |
| ---------------------------------------------------------------- |
| <a id="type-parameter-t-10"></a> `T` _extends_ [`Tools`](#tools) |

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

### createAgent()

#### Call Signature

```ts
function createAgent<O extends object>(
  input: O &
    (object extends O['tools']
      ? unknown
      : O extends PortableOptions<object> | PortableOptions<never>
        ? unknown
        : never) &
    ExactKeys<O, DirectOptions<object, string>> &
    (O['model'] extends Readonly<Record<Tier, Model>> ? object : unknown),
): AgentOf<ToolOptions<O>>;
```

Connect a model to optional tools once, then reuse the agent with each caller's context.

##### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-o-1"></a> `O` _extends_ `object` |

##### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                                    | Description                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `input`   | `O` & (`object` _extends_ `O`\[`"tools"`\] ? `unknown` : `O` _extends_ `PortableOptions`\<`object`\> \| `PortableOptions`\<`never`\> ? `unknown` : `never`) & `ExactKeys`\<`O`, `DirectOptions`\<`object`, `string`\>\> & (`O`\[`"model"`\] _extends_ `Readonly`\<`Record`\<`Tier`, `Model`\>\> ? `object` : `unknown`) | The model and the named tools available to the agent. |

##### Returns

[`AgentOf`](#agentof)\<`ToolOptions`\<`O`\>\>

##### Since

0.1.0

#### Call Signature

```ts
function createAgent<O extends ModelFacts & object & object>(
  input: O &
    (object extends O['tools'] ? unknown : O extends SdkOptions | SdkOptions<never> ? unknown : never) &
    ExactKeys<O, SdkOptions> &
    (O['model'] extends Readonly<Record<Tier, Model>> ? object : unknown),
): AgentOf<ToolOptions<O>>;
```

Connect an AI SDK model or three tiers. Omit decide to use the routine model for judgments.

##### Type Parameters

| Type Parameter                                                                   |
| -------------------------------------------------------------------------------- |
| <a id="type-parameter-o-2"></a> `O` _extends_ `ModelFacts` & `object` & `object` |

##### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `input`   | `O` & (`object` _extends_ `O`\[`"tools"`\] ? `unknown` : `O` _extends_ `SdkOptions` \| `SdkOptions`\<`never`\> ? `unknown` : `never`) & `ExactKeys`\<`O`, `SdkOptions`\> & (`O`\[`"model"`\] _extends_ `Readonly`\<`Record`\<`Tier`, `Model`\>\> ? `object` : `unknown`) |

##### Returns

[`AgentOf`](#agentof)\<`ToolOptions`\<`O`\>\>

#### Call Signature

```ts
function createAgent<O extends AgentOptions<object, string> | AgentOptions<never, string>>(
  input: O &
    ExactKeys<O, AgentOptions<object, string>> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions<object, string>> &
    ((Provider & ModelFacts) | Model | Readonly<Record<Tier, Model>> extends O['model'] ? unknown : never),
): AgentOf<ToolOptions<O>>;
```

Connect a model to optional tools once, then reuse the agent with each caller's context.

##### Type Parameters

| Type Parameter                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <a id="type-parameter-o-3"></a> `O` _extends_ \| [`AgentOptions`](#agentoptions)\<`object`, `string`\> \| [`AgentOptions`](#agentoptions)\<`never`, `string`\> |

##### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                       | Description                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `input`   | `O` & `ExactKeys`\<`O`, [`AgentOptions`](#agentoptions)\<`object`, `string`\>\> & `ExactKeys`\<`Exclude`\<`O`, `SdkSettings`\>, `DirectOptions`\<`object`, `string`\>\> & (Provider & ModelFacts \| `Model` \| `Readonly`\<`Record`\<`Tier`, `Model`\>\> _extends_ `O`\[`"model"`\] ? `unknown` : `never`) | The model and the named tools available to the agent. |

##### Returns

[`AgentOf`](#agentof)\<`ToolOptions`\<`O`\>\>

##### Since

0.1.0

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
| <a id="type-parameter-c-12"></a> `C` _extends_ `object` \| `undefined`   | `undefined`               |
| <a id="type-parameter-output-1"></a> `Output`                            | `FinalOutput`\<`Result`\> |
| <a id="type-parameter-raw"></a> `Raw`                                    | `unknown`                 |
| <a id="type-parameter-t-11"></a> `T` _extends_ `object`                  | `object`                  |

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
function tool<
  S extends ToolInput | undefined = undefined,
  Result = unknown,
  C extends object | undefined = undefined,
  Output = FinalOutput<Result>,
  Raw = unknown,
  T extends object = object,
>(
  options: T & ToolKeys<T> & Explicit<S, Result, C, Output, Raw, ToolKind.Read, ActionContext<C>>,
): PortableRead<C extends object ? C : object, NoInfer<Output>, InputOf<S>, Paging<T>>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type              |
| ------------------------------------------------------------------------ | ------------------------- |
| <a id="type-parameter-s-3"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`               |
| <a id="type-parameter-result-1"></a> `Result`                            | `unknown`                 |
| <a id="type-parameter-c-13"></a> `C` _extends_ `object` \| `undefined`   | `undefined`               |
| <a id="type-parameter-output-2"></a> `Output`                            | `FinalOutput`\<`Result`\> |
| <a id="type-parameter-raw-1"></a> `Raw`                                  | `unknown`                 |
| <a id="type-parameter-t-12"></a> `T` _extends_ `object`                  | `object`                  |

##### Parameters

| Parameter | Type                                                                                           | Description                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & Explicit\<S, Result, C, Output, Raw, ToolKind.Read, ActionContext\<C\>\> | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableRead`](#portableread)\<`C` _extends_ `object` ? `C` : `object`, `NoInfer`\<`Output`\>, `InputOf`\<`S`\>, `Paging`\<`T`\>\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<S extends ToolInput | undefined = undefined, Result = unknown, C extends object | undefined = undefined, Raw = Fields, T extends object = object>(options: T & ToolKeys<T> & Explicit<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext<C> & { readonly expectedVersion: string; readonly idempotencyKey: string; }> & { ...; }): PortableAction<C extends object ? C : object, InputOf<S>, T extends object ? V : T extends object ? Awaited<V> : never, T extends object ? true : false>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-4"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-2"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-14"></a> `C` _extends_ `object` \| `undefined`   | `undefined`  |
| <a id="type-parameter-raw-2"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-13"></a> `T` _extends_ `object`                  | `object`     |

##### Parameters

| Parameter | Type                                                                                                                                                                                          | Description                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & `ToolKeys`\<`T`\> & Explicit\<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext\<C\> & \{ readonly expectedVersion: string; readonly idempotencyKey: string; \}\> & \{ ...; \} | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableAction`](#portableaction)\<`C` _extends_ `object` ? `C` : `object`, `InputOf`\<`S`\>, `T` _extends_ `object` ? `V` : `T` _extends_ `object` ? `Awaited`\<`V`\> : `never`, `T` _extends_ `object` ? `true` : `false`\>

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
  T extends object ? true : false
>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-5"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-3"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-15"></a> `C` _extends_ `object` \| `undefined`   | `undefined`  |
| <a id="type-parameter-raw-3"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-14"></a> `T` _extends_ `object`                  | `object`     |

##### Parameters

| Parameter | Type                                                                                              | Description                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & Explicit\<S, Result, C, unknown, Raw, ToolKind.Action, ActionContext\<C\>\> | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`PortableAction`](#portableaction)\<`C` _extends_ `object` ? `C` : `object`, `InputOf`\<`S`\>, `T` _extends_ `object` ? `V` : `T` _extends_ `object` ? `Awaited`\<`V`\> : `never`, `T` _extends_ `object` ? `true` : `false`\>

##### Since

0.1.0

#### Call Signature

```ts
function tool<S extends ToolInput | undefined = undefined, Result = unknown, C extends object | undefined = undefined, Raw = Fields, T extends object = object>(options: T & ToolKeys<T> & (({ kind: ToolKind.Proposal; execute?: undefined; approval?: undefined; preview?: undefined; reconcile?: undefined; toModelOutput?: undefined; reply?: undefined; } & { ...; } & { ...; } & { ...; }) | ... 8 more ... | ({ ...; } & ... 4 more ... & ([...] extends [...] ? { ...; } : never)))): ToolOperation<C extends object ? C : object>;
```

Declare a portable read, proposal or confirmed action. The map key supplies its name.

##### Type Parameters

| Type Parameter                                                           | Default type |
| ------------------------------------------------------------------------ | ------------ |
| <a id="type-parameter-s-6"></a> `S` _extends_ `ToolInput` \| `undefined` | `undefined`  |
| <a id="type-parameter-result-4"></a> `Result`                            | `unknown`    |
| <a id="type-parameter-c-16"></a> `C` _extends_ `object` \| `undefined`   | `undefined`  |
| <a id="type-parameter-raw-4"></a> `Raw`                                  | `Fields`     |
| <a id="type-parameter-t-15"></a> `T` _extends_ `object`                  | `object`     |

##### Parameters

| Parameter | Type                                                                                                                                                                                                                                                                                                                                     | Description                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `options` | `T` & ToolKeys\<T\> & ((\{ kind: ToolKind.Proposal; execute?: undefined; approval?: undefined; preview?: undefined; reconcile?: undefined; toModelOutput?: undefined; reply?: undefined; \} & \{ ...; \} & \{ ...; \} & \{ ...; \}) \| ... 8 more ... \| (\{ ...; \} & ... 4 more ... & (\[...\] extends \[...\] ? \{ ...; \} : never))) | An execute handler declares a read. Preview or approval declares an action. Use ToolKind.Proposal for drafts. |

##### Returns

[`ToolOperation`](#tooloperation)\<`C` _extends_ `object` ? `C` : `object`\>

##### Since

0.1.0

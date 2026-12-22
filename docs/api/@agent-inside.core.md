[**TypeScript API**](README.md)

***

# @agent-inside/core

## Interfaces

### ThreadStorage

Store opaque thread snapshots under IDs scoped to the authorized caller.

#### Methods

##### load()

```ts
load(id: string): Promise<string | undefined>;
```

Return the saved snapshot, or undefined for a new thread.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `id` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### save()

```ts
save(id: string, data: string): Promise<void>;
```

Replace the snapshot atomically before resolving.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `id` | `string` |
| `data` | `string` |

###### Returns

`Promise`\<`void`\>

##### withLock()

```ts
withLock<T>(id: string, work: () => Promise<T>): Promise<T>;
```

Run work exclusively for this thread until it settles, including across workers.

###### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t"></a> `T` |

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `id` | `string` |
| `work` | () => `Promise`\<`T`\> |

###### Returns

`Promise`\<`T`\>

## Type Aliases

### Access

```ts
type Access<C> = RunAccess<C, ToolContext<C>>;
```

Arguments for a direct read. Supply { context } when the tool requires application state.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-c"></a> `C` |

***

### Action

```ts
type Action<C, I extends ObjectSchema = ObjectSchema> = Omit<Read<C>, "invoke" | "inputSchema"> & object;
```

A proposed change. The host must approve the preview before the tool can commit.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-c-1"></a> `C` | - |
| <a id="type-parameter-i"></a> `I` *extends* `ObjectSchema` | `ObjectSchema` |

#### Type Declaration

##### inputSchema

```ts
readonly inputSchema: I;
```

***

### DecisionProvider

```ts
type DecisionProvider = (input: Review, signal?: AbortSignal) => Promise<{
  choice: string | null;
  tokens?: number;
}>;
```

Select a review criterion or return a null choice when the decision is inconclusive.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `Review` |
| `signal?` | `AbortSignal` |

#### Returns

`Promise`\<\{
  `choice`: `string` \| `null`;
  `tokens?`: `number`;
\}\>

***

### Interrupt

```ts
type Interrupt = object;
```

Show the summary, changes and warnings to the person deciding whether to approve.

#### Properties

##### changes

```ts
changes: Record<string, unknown>;
```

##### expiresAt

```ts
expiresAt: number;
```

##### summary

```ts
summary: string;
```

##### warnings?

```ts
warnings?: string[];
```

***

### Read

```ts
type Read<C> = object;
```

A lookup shared by chat and MCP. Set enabled explicitly to allow MCP access.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-c-2"></a> `C` |

#### Properties

##### description

```ts
readonly description: string;
```

##### enabled?

```ts
readonly enabled?: boolean | ((context: C) => boolean);
```

##### inputSchema

```ts
readonly inputSchema: ObjectSchema;
```

##### outputSchema

```ts
readonly outputSchema: Schema;
```

***

### Result

```ts
type Result<T = unknown> = object & (
  | {
  actionId: string;
  actionStatus?: never;
  finishReason: "interrupted";
  interrupt: Interrupt;
}
  | {
  actionId: string;
  actionStatus: "completed" | "declined" | "not_executed";
  finishReason: "completed";
  interrupt?: never;
}
  | {
  actionId?: never;
  actionStatus?: never;
  finishReason:   | "completed"
     | "thread_conflict"
     | "outcome_unknown"
     | "error"
     | "max_steps"
     | "limit";
  interrupt?: never;
});
```

Inspect finishReason before reading output. For outcome_unknown, restore the thread before retrying a write.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-t-1"></a> `T` | `unknown` |

#### Type Declaration

##### output?

```ts
output?: T;
```

##### text

```ts
text: string | null;
```

##### threadId?

```ts
threadId?: string;
```

##### totalTokens?

```ts
totalTokens?: number;
```

***

### ToolContext

```ts
type ToolContext<C> = object;
```

Trusted per-call application state passed to tool callbacks.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-c-3"></a> `C` |

#### Properties

##### context

```ts
context: C;
```

## Functions

### createAgent()

#### Call Signature

```ts
function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(options: ActionOptions<C, T> & object & (T extends Record<string, Read<C>> ? never : unknown)): Direct<C, T>;
```

Supply tools, storage and a version to propose changes without a model. Pass `{ name, args }` to `run`.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-c-4"></a> `C` *extends* `object` | `object` |
| <a id="type-parameter-t-2"></a> `T` *extends* `Tools`\<`C`\> | `Tools`\<`C`\> |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `ActionOptions`\<`C`, `T`\> & `object` & (`T` *extends* `Record`\<`string`, [`Read`](#read)\<`C`\>\> ? `never` : `unknown`) |

##### Returns

`Direct`\<`C`, `T`\>

#### Call Signature

```ts
function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(options: ModelOptions & ActionOptions<C, T>): Chat<C, ChatThread<C, T>>;
```

Chat with actions by adding a model to the tools, storage and version.
Open `thread({ id })` and call `resume({ actionId, approved })` for a human decision or `restore()` for recovery.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-c-5"></a> `C` *extends* `object` | `object` |
| <a id="type-parameter-t-3"></a> `T` *extends* `Tools`\<`C`\> | `Tools`\<`C`\> |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `ModelOptions` & `ActionOptions`\<`C`, `T`\> |

##### Returns

`Chat`\<`C`, `ChatThread`\<`C`, `T`\>\>

#### Call Signature

```ts
function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(options: ModelOptions & Partial<ActionOptions<C, T>> & (HasKnownAction<T> extends true ? never : unknown)): Chat<C>;
```

Create a chat agent with a model and optional tools and reviewer.
Use `run(question)` for one turn, `thread().run(question)` for conversation, or `handle(request)` for HTTP.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-c-6"></a> `C` *extends* `object` | `object` |
| <a id="type-parameter-t-4"></a> `T` *extends* `Tools`\<`C`\> | `Tools`\<`C`\> |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `ModelOptions` & `Partial`\<`ActionOptions`\<`C`, `T`\>\> & (`HasKnownAction`\<`T`\> *extends* `true` ? `never` : `unknown`) |

##### Returns

`Chat`\<`C`\>

***

### tool()

#### Call Signature

```ts
function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(options: Writer<I, O, C>): Action<C, I>;
```

Define a change with a description, inputSchema, outputSchema and execute.
Use `preview` for human confirmation only, or `previewInChat` when the model may see an estimate.
Check the revision in `execute` and reconcile uncertain writes by actionId using `reconcile`.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-i-1"></a> `I` *extends* `ObjectSchema` | - |
| <a id="type-parameter-o"></a> `O` *extends* `Schema` | - |
| <a id="type-parameter-c-7"></a> `C` *extends* `object` | `object` |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `Writer`\<`I`, `O`, `C`\> |

##### Returns

[`Action`](#action)\<`C`, `I`\>

#### Call Signature

```ts
function tool<I extends ObjectSchema, O extends Schema, C extends object = object>(options: Reader<I, O, C>): Omit<Read<C>, "inputSchema" | "outputSchema"> & object & ((input: Input<I>, ...access: Access<C>) => Promise<Output<O>>);
```

Wrap a lookup as a callable function. Supply a description, inputSchema, outputSchema and execute.
Both direct and model calls validate the input and output schemas. Set `enabled` explicitly for MCP.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-i-2"></a> `I` *extends* `ObjectSchema` | - |
| <a id="type-parameter-o-1"></a> `O` *extends* `Schema` | - |
| <a id="type-parameter-c-8"></a> `C` *extends* `object` | `object` |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `Reader`\<`I`, `O`, `C`\> |

##### Returns

`Omit`\<[`Read`](#read)\<`C`\>, `"inputSchema"` \| `"outputSchema"`\> & `object` & ((`input`: `Input`\<`I`\>, ...`access`: [`Access`](#access)\<`C`\>) => `Promise`\<`Output`\<`O`\>\>)

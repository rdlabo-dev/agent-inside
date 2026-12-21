[**@agent-inside/core**](README.md)

---

# @agent-inside/core/tools

## Interfaces

### ToolContext

Private application services, call ID and optional cancellation and progress channels for one invocation.

#### Extends

- `CallChannels`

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

## Type Aliases

### BoundTools

```ts
type BoundTools<T extends Tools, P extends boolean = false> = { readonly [K in keyof T]: BoundCall<T, K, P> };
```

Named application calls that can also be passed to chat and MCP.
Each key keeps its original tool name. Call reads directly and use an action's preview when available.

#### Type Parameters

| Type Parameter                                                                     | Default type |
| ---------------------------------------------------------------------------------- | ------------ |
| <a id="type-parameter-t"></a> `T` _extends_ [`Tools`](@agent-inside.core.md#tools) | -            |
| <a id="type-parameter-p"></a> `P` _extends_ `boolean`                              | `false`      |

## Functions

### bindTools()

#### Call Signature

```ts
function bindTools<T extends Record<string, BindableTool>>(tools: T): BoundTools<T>;
```

Call tools by name or pass the same map to an agent or MCP server.
Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only.

##### Type Parameters

| Type Parameter                                                                     |
| ---------------------------------------------------------------------------------- |
| <a id="type-parameter-t-1"></a> `T` _extends_ `Record`\<`string`, `BindableTool`\> |

##### Parameters

| Parameter | Type |
| --------- | ---- |
| `tools`   | `T`  |

##### Returns

[`BoundTools`](#boundtools)\<`T`\>

#### Call Signature

```ts
function bindTools<T extends Record<string, BindableTool & object>, P extends boolean = false>(
  tools: T,
  options?: object,
): BoundTools<T, P>;
```

Call tools by name or pass the same map to an agent or MCP server.
Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only.

##### Type Parameters

| Type Parameter                                                                                | Default type |
| --------------------------------------------------------------------------------------------- | ------------ |
| <a id="type-parameter-t-2"></a> `T` _extends_ `Record`\<`string`, `BindableTool` & `object`\> | -            |
| <a id="type-parameter-p-1"></a> `P` _extends_ `boolean`                                       | `false`      |

##### Parameters

| Parameter          | Type                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| `tools`            | `T`                                                                                                |
| `options?`         | \{ `preview?`: `P` & (\[`WithoutPreview`\<`T`\>\] _extends_ \[`never`\] ? `boolean` : `false`); \} |
| `options.preview?` | `P` & (\[`WithoutPreview`\<`T`\>\] _extends_ \[`never`\] ? `boolean` : `false`)                    |

##### Returns

[`BoundTools`](#boundtools)\<`T`, `P`\>

---

### pageToolResult()

```ts
function pageToolResult<T>(
  value: T,
  cursor?: string | null,
): Promise<
  | T
  | {
      nextCursor: string | null;
      restarted: boolean;
      text: string;
    }
>;
```

Call with a freshly authorized JSON result. A cursor identifies content, never access.

#### Type Parameters

| Type Parameter                      |
| ----------------------------------- |
| <a id="type-parameter-t-3"></a> `T` |

#### Parameters

| Parameter | Type               |
| --------- | ------------------ |
| `value`   | `T`                |
| `cursor?` | `string` \| `null` |

#### Returns

`Promise`\<
\| `T`
\| \{
`nextCursor`: `string` \| `null`;
`restarted`: `boolean`;
`text`: `string`;
\}\>

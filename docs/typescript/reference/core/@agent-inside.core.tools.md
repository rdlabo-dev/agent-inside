[**@agent-inside/core**](README.md)

---

# @agent-inside/core/tools

## Type Aliases

### ActionProjection

```ts
type ActionProjection<T> = (result: T) => Record<string, unknown> | Promise<Record<string, unknown>>;
```

Select the fields of a private action result that may be shared with the model.

#### Type Parameters

| Type Parameter                    |
| --------------------------------- |
| <a id="type-parameter-t"></a> `T` |

#### Parameters

| Parameter | Type |
| --------- | ---- |
| `result`  | `T`  |

#### Returns

\| `Record`\<`string`, `unknown`\>
\| `Promise`\<`Record`\<`string`, `unknown`\>\>

## Functions

### bindTools()

#### Call Signature

```ts
function bindTools<T extends PortableTools>(tools: T, options?: BindingOptions): object[];
```

Bind named tools for direct invocation with argument validation, access checks and approval handling.

##### Type Parameters

| Type Parameter                                                                                       |
| ---------------------------------------------------------------------------------------------------- |
| <a id="type-parameter-t-1"></a> `T` _extends_ [`PortableTools`](@agent-inside.core.md#portabletools) |

##### Parameters

| Parameter  | Type             |
| ---------- | ---------------- |
| `tools`    | `T`              |
| `options?` | `BindingOptions` |

##### Returns

`object`[]

#### Call Signature

```ts
function bindTools<C extends object>(tools: Record<string, ToolOperation<C>>, options?: BindingOptions): object[];
```

Bind named tools for direct invocation with argument validation, access checks and approval handling.

##### Type Parameters

| Type Parameter                                       |
| ---------------------------------------------------- |
| <a id="type-parameter-c"></a> `C` _extends_ `object` |

##### Parameters

| Parameter  | Type                                                                                |
| ---------- | ----------------------------------------------------------------------------------- |
| `tools`    | `Record`\<`string`, [`ToolOperation`](@agent-inside.core.md#tooloperation)\<`C`\>\> |
| `options?` | `BindingOptions`                                                                    |

##### Returns

`object`[]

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
| <a id="type-parameter-t-2"></a> `T` |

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

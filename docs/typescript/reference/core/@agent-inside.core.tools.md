[**@agent-inside/core**](README.md)

---

# @agent-inside/core/tools

## Type Aliases

### BoundTools

```ts
type BoundTools<T extends Tools, P extends boolean = false> = {
  readonly [K in keyof T]: T[K] extends { [boundTool]: true }
    ? T[K]
    : T[K] & { [boundTool]: true } & Direct<T[K], P> & ReturnType<typeof bindEntry>['bound'];
};
```

Named application calls that can also be passed to chat and MCP.

#### Type Parameters

| Type Parameter                                                                     | Default type |
| ---------------------------------------------------------------------------------- | ------------ |
| <a id="type-parameter-t"></a> `T` _extends_ [`Tools`](@agent-inside.core.md#tools) | -            |
| <a id="type-parameter-p"></a> `P` _extends_ `boolean`                              | `false`      |

## Functions

### bindTools()

#### Call Signature

```ts
function bindTools<T extends Record<string, Pick<ToolOperation<object>, typeof bind>>>(tools: T): BoundTools<T>;
```

Call tools by name or pass the same map to an agent or MCP server.
Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only.

##### Type Parameters

| Type Parameter                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <a id="type-parameter-t-1"></a> `T` _extends_ `Record`\<`string`, `Pick`\<[`ToolOperation`](@agent-inside.core.md#tooloperation)\<`object`\>, _typeof_ `bind`\>\> |

##### Parameters

| Parameter | Type |
| --------- | ---- |
| `tools`   | `T`  |

##### Returns

[`BoundTools`](#boundtools)\<`T`\>

#### Call Signature

```ts
function bindTools<
  T extends Record<string, Pick<ToolOperation<object>, typeof bind> & object>,
  P extends boolean = false,
>(tools: T, options?: object): BoundTools<T, P>;
```

Call tools by name or pass the same map to an agent or MCP server.
Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only.

##### Type Parameters

| Type Parameter                                                                                                                                                               | Default type |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| <a id="type-parameter-t-2"></a> `T` _extends_ `Record`\<`string`, `Pick`\<[`ToolOperation`](@agent-inside.core.md#tooloperation)\<`object`\>, _typeof_ `bind`\> & `object`\> | -            |
| <a id="type-parameter-p-1"></a> `P` _extends_ `boolean`                                                                                                                      | `false`      |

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

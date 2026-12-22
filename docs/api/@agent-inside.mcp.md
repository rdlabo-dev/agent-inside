[**TypeScript API**](README.md)

***

# @agent-inside/mcp

## Functions

### createMcpServer()

```ts
function createMcpServer<C extends object = object>(options: object & (
  | {
  approve?: undefined;
  storage?: undefined;
  tools: Record<string, Read<C>>;
}
  | {
  approve: (offer: Interrupt & object) => Promise<boolean>;
  storage: ThreadStorage;
  tools: Record<string, Read<C> | Action<C>>;
})): object;
```

Pass a server name, version and tools. Call `handle(request, { context })` with the authenticated caller.
For actions, provide durable storage and an approval callback that obtains a human decision.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-c"></a> `C` *extends* `object` | `object` |

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `options` | `object` & ( \| \{ `approve?`: `undefined`; `storage?`: `undefined`; `tools`: `Record`\<`string`, `Read`\<`C`\>\>; \} \| \{ `approve`: (`offer`: `Interrupt` & `object`) => `Promise`\<`boolean`\>; `storage`: `ThreadStorage`; `tools`: `Record`\<`string`, `Read`\<`C`\> \| `Action`\<`C`\>\>; \}) |

#### Returns

##### handle()

```ts
handle(request: Request, ...__namedParameters: Access<C>): Promise<Response>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `request` | `Request` |
| ...`__namedParameters` | `Access`\<`C`\> |

###### Returns

`Promise`\<`Response`\>

##### register()

```ts
register(server: McpServer, ...__namedParameters: Access<C>): McpServer;
```

Bind a caller-scoped server before it connects to its transport.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `server` | `McpServer` |
| ...`__namedParameters` | `Access`\<`C`\> |

###### Returns

`McpServer`

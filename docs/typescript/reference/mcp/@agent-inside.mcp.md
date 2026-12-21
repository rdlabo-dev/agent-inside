[**@agent-inside/mcp**](README.md)

---

# @agent-inside/mcp

## Interfaces

### AuthenticatedMcpServer

Handles HTTP requests using the configured bearer authenticator to determine tool access.

#### Methods

##### handle()

```ts
handle(request: Request): Promise<Response>;
```

Authenticate and handle an MCP request.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

###### Returns

`Promise`\<`Response`\>

---

### McpAuth

Resolve bearer credentials to a current tool context or an HTTP denial.
Pass this verifier to createMcpServer. Change accessVersion whenever effective access changes.

#### Type Parameters

| Type Parameter                                       |
| ---------------------------------------------------- |
| <a id="type-parameter-c"></a> `C` _extends_ `object` |

#### Methods

##### authenticate()

```ts
authenticate(request: Request): Promise<Response | AuthenticatedAccess<C> & object>;
```

Check credentials and resolve access for this request.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

###### Returns

`Promise`\<`Response` \| `AuthenticatedAccess`\<`C`\> & `object`\>

---

### McpServer

Handles requests or registers tools on a fresh SDK server using access supplied by the host.

#### Type Parameters

| Type Parameter                                      |
| --------------------------------------------------- |
| <a id="type-parameter-t"></a> `T` _extends_ `Tools` |

#### Methods

##### handle()

```ts
handle<A extends McpRequestOptions<T>>(request: Request, options: AccessOptions<T, A>): Promise<Response>;
```

Handle an MCP request with caller-provided access.

###### Type Parameters

| Type Parameter                                                                               |
| -------------------------------------------------------------------------------------------- |
| <a id="type-parameter-a"></a> `A` _extends_ [`McpRequestOptions`](#mcprequestoptions)\<`T`\> |

###### Parameters

| Parameter | Type                        |
| --------- | --------------------------- |
| `request` | `Request`                   |
| `options` | `AccessOptions`\<`T`, `A`\> |

###### Returns

`Promise`\<`Response`\>

##### register()

```ts
register<S extends SdkServer, A extends McpRequestOptions<T> = McpRequestOptions<T>>(sdk: S, access: A & Record<Exclude<A extends unknown ? keyof A : never, keyof McpRequestOptions<T>>, never> & object): S;
```

Attach to a fresh official McpServer before connecting an SDK transport.

###### Type Parameters

| Type Parameter                                                                                 | Default type                                     |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| <a id="type-parameter-s"></a> `S` _extends_ `SdkServer`                                        | -                                                |
| <a id="type-parameter-a-1"></a> `A` _extends_ [`McpRequestOptions`](#mcprequestoptions)\<`T`\> | [`McpRequestOptions`](#mcprequestoptions)\<`T`\> |

###### Parameters

| Parameter | Type                                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sdk`     | `S`                                                                                                                                                      |
| `access`  | `A` & `Record`\<`Exclude`\<`A` _extends_ `unknown` ? keyof `A` : `never`, keyof [`McpRequestOptions`](#mcprequestoptions)\<`T`\>\>, `never`\> & `object` |

###### Returns

`S`

## Type Aliases

### AuthenticatedMcpServerOptions

```ts
type AuthenticatedMcpServerOptions<T extends Tools> = ServerOptions<T> & object;
```

Configures an HTTP MCP server with an authenticator that resolves access from each request.

#### Type Parameters

| Type Parameter                                        |
| ----------------------------------------------------- |
| <a id="type-parameter-t-1"></a> `T` _extends_ `Tools` |

#### Type Declaration

##### auth

```ts
auth: McpAuth<ToolServices<NoInfer<T>>>;
```

---

### McpRequestOptions

```ts
type McpRequestOptions<T extends Tools> = RequestAccess<ToolServices<T>>;
```

Supplies trusted tool context and approval handling. Omit consumeApproval to hide actions.

#### Type Parameters

| Type Parameter                                        |
| ----------------------------------------------------- |
| <a id="type-parameter-t-2"></a> `T` _extends_ `Tools` |

---

### McpServerOptions

```ts
type McpServerOptions<T extends Tools> = ServerOptions<T> & object;
```

Configures portable tools for a host that supplies trusted access on each request or SDK registration.

#### Type Parameters

| Type Parameter                                        |
| ----------------------------------------------------- |
| <a id="type-parameter-t-3"></a> `T` _extends_ `Tools` |

#### Type Declaration

##### auth?

```ts
auth?: never;
```

## Functions

### createMcpServer()

#### Call Signature

```ts
function createMcpServer<T extends Tools>(options: AuthenticatedMcpServerOptions<T>): AuthenticatedMcpServer;
```

Serves portable tools over HTTP using the supplied bearer authenticator.

##### Type Parameters

| Type Parameter                                        |
| ----------------------------------------------------- |
| <a id="type-parameter-t-4"></a> `T` _extends_ `Tools` |

##### Parameters

| Parameter | Type                                                                     |
| --------- | ------------------------------------------------------------------------ |
| `options` | [`AuthenticatedMcpServerOptions`](#authenticatedmcpserveroptions)\<`T`\> |

##### Returns

[`AuthenticatedMcpServer`](#authenticatedmcpserver)

#### Call Signature

```ts
function createMcpServer<T extends Tools>(options: McpServerOptions<T>): McpServer<T>;
```

Serves portable tools with host-provided access over HTTP or an existing MCP SDK transport.

##### Type Parameters

| Type Parameter                                        |
| ----------------------------------------------------- |
| <a id="type-parameter-t-5"></a> `T` _extends_ `Tools` |

##### Parameters

| Parameter | Type                                           |
| --------- | ---------------------------------------------- |
| `options` | [`McpServerOptions`](#mcpserveroptions)\<`T`\> |

##### Returns

[`McpServer`](#mcpserver)\<`T`\>

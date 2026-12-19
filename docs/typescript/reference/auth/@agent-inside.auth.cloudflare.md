[**@agent-inside/auth**](README.md)

---

# @agent-inside/auth/cloudflare

## Interfaces

### WorkspaceStore

Live records only. Conditional writes and deletes must be atomic on the primary.

#### Methods

##### approve()

```ts
approve(owner: string, id: string): Promise<boolean>;
```

Compare the current record id and state. A stale approval cannot consume a replacement.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `owner`   | `string` |
| `id`      | `string` |

###### Returns

`Promise`\<`boolean`\>

##### decline()

```ts
decline(owner: string, id: string): Promise<boolean>;
```

Atomically delete only an unapproved action.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `owner`   | `string` |
| `id`      | `string` |

###### Returns

`Promise`\<`boolean`\>

##### get()

```ts
get(key: string): Promise<WorkspaceRecord | undefined>;
```

Load a workspace record by key.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `key`     | `string` |

###### Returns

`Promise`\<[`WorkspaceRecord`](#workspacerecord) \| `undefined`\>

##### insert()

```ts
insert(
   key: string,
   owner: string,
   value: WorkspaceRecord
): Promise<boolean>;
```

Insert if absent or expired.

###### Parameters

| Parameter | Type                                  |
| --------- | ------------------------------------- |
| `key`     | `string`                              |
| `owner`   | `string`                              |
| `value`   | [`WorkspaceRecord`](#workspacerecord) |

###### Returns

`Promise`\<`boolean`\>

##### list()

```ts
list(owner: string, includeExpiredTokens?: boolean): Promise<readonly WorkspaceRecord[]>;
```

Management may also display recently expired personal tokens.

###### Parameters

| Parameter               | Type      |
| ----------------------- | --------- |
| `owner`                 | `string`  |
| `includeExpiredTokens?` | `boolean` |

###### Returns

`Promise`\<readonly [`WorkspaceRecord`](#workspacerecord)[]\>

##### recordTokenUse()?

```ts
recordTokenUse?(id: string, at: number): Promise<void>;
```

Record the last use of a token at the given time.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `id`      | `string` |
| `at`      | `number` |

###### Returns

`Promise`\<`void`\>

##### remove()

```ts
remove(owner: string, id: string): Promise<boolean>;
```

Remove a connection belonging to the specified owner.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `owner`   | `string` |
| `id`      | `string` |

###### Returns

`Promise`\<`boolean`\>

## Type Aliases

### WorkersAuthOptions

```ts
type WorkersAuthOptions<Env, C extends object> = Omit<
  OAuthProviderOptions<Env>,
  'resourceMetadata' | 'apiRoute' | 'apiHandler' | 'apiHandlers' | 'resolveExternalToken'
> &
  object;
```

Use a manual MCP server with Cloudflare's OAuth provider.

#### Type Parameters

| Type Parameter                                       |
| ---------------------------------------------------- |
| <a id="type-parameter-env"></a> `Env`                |
| <a id="type-parameter-c"></a> `C` _extends_ `object` |

#### Type Declaration

##### mcp

```ts
mcp: object;
```

###### mcp.handle

```ts
handle: (request: Request, access: Omit<Dispatch<C>, 'accessVersion'> & object) => Promise<Response>;
```

Dispatch the authenticated MCP request with the resolved access.

###### Parameters

| Parameter | Type                                                      |
| --------- | --------------------------------------------------------- |
| `request` | `Request`                                                 |
| `access`  | `Omit`\<`Dispatch`\<`C`\>, `"accessVersion"`\> & `object` |

###### Returns

`Promise`\<`Response`\>

###### mcp.register

```ts
register: (...args: never[]) => unknown;
```

Only a server with host-supplied access supports SDK registration.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| ...`args` | `never`[] |

###### Returns

`unknown`

##### resourceMetadata

```ts
resourceMetadata: ((OAuthProviderOptions < Env) > ['resourceMetadata']) & object;
```

###### Type Declaration

###### scopes\_supported?

```ts
scopes_supported?: never;
```

##### authorize()

```ts
authorize(principal: Principal, env: Env): Promise<Access<NoInfer<C>> | null>;
```

Resolve the principal's access using the current Workers environment.

###### Parameters

| Parameter   | Type                                             |
| ----------- | ------------------------------------------------ |
| `principal` | [`Principal`](@agent-inside.auth.md#principal-2) |
| `env`       | `Env`                                            |

###### Returns

`Promise`\<[`Access`](@agent-inside.auth.md#access)\<`NoInfer`\<`C`\>\> \| `null`\>

##### storage()?

```ts
storage?(env: Env): TokenStore;
```

Select the token store for this environment.

###### Parameters

| Parameter | Type  |
| --------- | ----- |
| `env`     | `Env` |

###### Returns

[`TokenStore`](@agent-inside.auth.md#tokenstore)

---

### WorkspaceOptions

```ts
type WorkspaceOptions<C extends object> = Omit<WorkerOptions<C>, 'store' | 'authorize'>;
```

Set the workspace URLs, MCP server and access rules shared across requests.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` |

---

### WorkspaceRecord

```ts
type WorkspaceRecord =
  | PersonalToken
  | PendingAction
  | {
      expiresAt: number;
      id: string;
      kind: 'issuance';
    };
```

Represents a personal token, an action awaiting consumption or a temporary token issuance record.

## Functions

### createWorkersOAuthProvider()

```ts
function createWorkersOAuthProvider<Env, C extends object>(options: WorkersAuthOptions<Env, C>): OAuthProvider<Env>;
```

Creates a Workers OAuth provider that checks current access before forwarding requests to the host MCP handler.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-env-1"></a> `Env`                |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object` |

#### Parameters

| Parameter | Type                                                      |
| --------- | --------------------------------------------------------- |
| `options` | [`WorkersAuthOptions`](#workersauthoptions)\<`Env`, `C`\> |

#### Returns

`OAuthProvider`\<`Env`\>

---

### createWorkspaceHandler()

```ts
function createWorkspaceHandler<C extends object>(options: WorkspaceOptions<C>): object;
```

Bind static routes once. The Cloudflare provider and authorized services are request-local.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-3"></a> `C` _extends_ `object` |

#### Parameters

| Parameter | Type                                           |
| --------- | ---------------------------------------------- |
| `options` | [`WorkspaceOptions`](#workspaceoptions)\<`C`\> |

#### Returns

##### managementPath

```ts
managementPath: string;
```

##### paths

```ts
paths: string[];
```

##### handle()

```ts
handle(request: Request, runtime: Pick<WorkspaceOptions<C>, "store" | "authorize"> & object): Promise<Response>;
```

Serve a workspace request with request-local services. Management requests require a principal.

###### Parameters

| Parameter | Type                                                                       |
| --------- | -------------------------------------------------------------------------- |
| `request` | `Request`                                                                  |
| `runtime` | `Pick`\<`WorkspaceOptions`\<`C`\>, `"store"` \| `"authorize"`\> & `object` |

###### Returns

`Promise`\<`Response`\>

---

### workersGrant()

```ts
function workersGrant(principal: Principal, credentialVersion: string, resourceIds?: readonly string[]): object;
```

Builds matching grant metadata and protected properties for a single Workers OAuth consent.

#### Parameters

| Parameter           | Type                                             |
| ------------------- | ------------------------------------------------ |
| `principal`         | [`Principal`](@agent-inside.auth.md#principal-2) |
| `credentialVersion` | `string`                                         |
| `resourceIds?`      | readonly `string`[]                              |

#### Returns

`object`

##### metadata

```ts
metadata:
  | {
  grantId: `${string}-${string}-${string}-${string}-${string}`;
  resourceIds?: undefined;
}
  | {
  grantId: `${string}-${string}-${string}-${string}-${string}`;
  resourceIds: string[];
};
```

##### props

```ts
props:
  | {
  credentialVersion: string;
  grantId: `${string}-${string}-${string}-${string}-${string}`;
  resourceIds?: undefined;
  scopeId: string | null | undefined;
  tenantId: string | undefined;
}
  | {
  credentialVersion: string;
  grantId: `${string}-${string}-${string}-${string}-${string}`;
  resourceIds: string[];
  scopeId: string | null | undefined;
  tenantId: string | undefined;
};
```

##### userId

```ts
userId: string;
```

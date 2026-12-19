[**@agent-inside/auth**](README.md)

---

# @agent-inside/auth/client

## Interfaces

### TokenForm

Request a personal token for exactly these scopes and resources.

#### Extends

- [`Grant`](@agent-inside.auth.md#grant)

#### Properties

##### label

```ts
label: string;
```

##### lifetime?

```ts
lifetime?: Lifetime;
```

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

###### Inherited from

[`Grant`](@agent-inside.auth.md#grant).[`resourceIds`](@agent-inside.auth.md#resourceids-1)

##### scopes

```ts
readonly scopes: readonly string[];
```

###### Inherited from

[`Grant`](@agent-inside.auth.md#grant).[`scopes`](@agent-inside.auth.md#scopes-1)

---

### TokenIssuer

Issues a personal token within the current dialog.
Keep the dialog open until the user has saved the secret.

#### Properties

##### options

```ts
readonly options: TokenOptions;
```

#### Methods

##### issue()

```ts
issue(form: TokenForm): Promise<void>;
```

Create a personal token from the submitted form.

###### Parameters

| Parameter | Type                      |
| --------- | ------------------------- |
| `form`    | [`TokenForm`](#tokenform) |

###### Returns

`Promise`\<`void`\>

##### subscribe()

```ts
subscribe(listener: (state:
  | Readonly<Pick<WorkspaceState, "busy" | "failed"> & object>
  | null) => void): () => void;
```

Scoped to this dialog. Receives null when the session or dialog closes.

###### Parameters

| Parameter  | Type                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `listener` | (`state`: \| `Readonly`\<`Pick`\<[`WorkspaceState`](#workspacestate), `"busy"` \| `"failed"`\> & `object`\> \| `null`) => `void` |

###### Returns

() => `void`

---

### WorkspaceApproval

Shows the requesting client, preview and expiry for an action awaiting the user’s decision.

#### Properties

##### client

```ts
client: string;
```

##### expiresAt

```ts
expiresAt: number;
```

##### id

```ts
id: string;
```

##### name

```ts
name: string;
```

##### preview

```ts
preview: Omit<ToolPreview, 'revision'>;
```

---

### WorkspaceClient

Manages consent, connections and pending actions for one active workspace session.

#### Methods

##### approve()

```ts
approve(item: WorkspaceApproval): Promise<void>;
```

Approve the pending request.

###### Parameters

| Parameter | Type                                      |
| --------- | ----------------------------------------- |
| `item`    | [`WorkspaceApproval`](#workspaceapproval) |

###### Returns

`Promise`\<`void`\>

##### close()

```ts
close(): void;
```

Close the workspace and stop watching the session.

###### Returns

`void`

##### decide()

```ts
decide(allow: boolean, resourceIds?: readonly string[]): Promise<string | undefined>;
```

Accept or reject the authorization request and return the redirect when available.

###### Parameters

| Parameter      | Type                |
| -------------- | ------------------- |
| `allow`        | `boolean`           |
| `resourceIds?` | readonly `string`[] |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### decline()

```ts
decline(item: WorkspaceApproval): Promise<void>;
```

Decline the pending request.

###### Parameters

| Parameter | Type                                      |
| --------- | ----------------------------------------- |
| `item`    | [`WorkspaceApproval`](#workspaceapproval) |

###### Returns

`Promise`\<`void`\>

##### open()

```ts
open(fragment?: string): Promise<void>;
```

Open the workspace with an optional authorization fragment.

###### Parameters

| Parameter   | Type     |
| ----------- | -------- |
| `fragment?` | `string` |

###### Returns

`Promise`\<`void`\>

##### refresh()

```ts
refresh(): Promise<void>;
```

Reload the current workspace.

###### Returns

`Promise`\<`void`\>

##### revoke()

```ts
revoke(connection: WorkspaceConnection): Promise<void>;
```

Revoke the selected connection.

###### Parameters

| Parameter    | Type                                          |
| ------------ | --------------------------------------------- |
| `connection` | [`WorkspaceConnection`](#workspaceconnection) |

###### Returns

`Promise`\<`void`\>

##### withIssuer()

```ts
withIssuer(show: (issuer: TokenIssuer) => Promise<unknown>): Promise<void>;
```

Present the token issuer for the lifetime of the callback.

###### Parameters

| Parameter | Type                                                                |
| --------- | ------------------------------------------------------------------- |
| `show`    | (`issuer`: [`TokenIssuer`](#tokenissuer)) => `Promise`\<`unknown`\> |

###### Returns

`Promise`\<`void`\>

---

### WorkspaceClientOptions

Connects the workspace UI to the host’s login session, authenticated requests and state updates.

#### Type Parameters

| Type Parameter                                             |
| ---------------------------------------------------------- |
| <a id="type-parameter-user"></a> `User` _extends_ `object` |

#### Properties

##### fetch?

```ts
fetch?: (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>;
```

Supply a custom fetch implementation for workspace requests.

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

###### Parameters

| Parameter | Type                   |
| --------- | ---------------------- |
| `input`   | `URL` \| `RequestInfo` |
| `init?`   | `RequestInit`          |

###### Returns

`Promise`\<`Response`\>

##### url

```ts
url: string;
```

#### Methods

##### authenticate()

```ts
authenticate(): Promise<User | null>;
```

Return the signed-in user or null when signed out.

###### Returns

`Promise`\<`User` \| `null`\>

##### headers()

```ts
headers(user: User): Promise<HeadersInit>;
```

Build request headers for this user.

###### Parameters

| Parameter | Type   |
| --------- | ------ |
| `user`    | `User` |

###### Returns

`Promise`\<`HeadersInit`\>

##### isCurrent()

```ts
isCurrent(user: User): boolean;
```

Check that the user still owns the active session.

###### Parameters

| Parameter | Type   |
| --------- | ------ |
| `user`    | `User` |

###### Returns

`boolean`

##### onChange()

```ts
onChange(state: Readonly<WorkspaceState>): void;
```

Render the latest workspace state.

###### Parameters

| Parameter | Type                                              |
| --------- | ------------------------------------------------- |
| `state`   | `Readonly`\<[`WorkspaceState`](#workspacestate)\> |

###### Returns

`void`

##### watch()

```ts
watch(user: User, invalidate: () => void): () => void;
```

Invalidate immediately on logout or account replacement.

###### Parameters

| Parameter    | Type         |
| ------------ | ------------ |
| `user`       | `User`       |
| `invalidate` | () => `void` |

###### Returns

() => `void`

---

### WorkspaceConnections

Combines the MCP endpoint, linked clients, pending approvals and token settings for the current account.

#### Properties

##### approvalMinutes

```ts
approvalMinutes: number;
```

##### endpoint

```ts
endpoint: string;
```

##### items

```ts
items: readonly WorkspaceConnection[];
```

##### pending

```ts
pending: readonly WorkspaceApproval[];
```

##### tokenOptions

```ts
tokenOptions: TokenOptions | null;
```

---

### WorkspaceConsent

Identifies the OAuth client, redirect destination and requested access to display before consent.

#### Properties

##### clientId

```ts
clientId: string;
```

##### clientName

```ts
clientName: string;
```

##### redirectUri

```ts
redirectUri: string;
```

##### requestedScopes

```ts
requestedScopes: readonly string[];
```

---

### WorkspaceState

Provides the current workspace view for rendering. Token secrets are confined to the issuance dialog.

#### Properties

##### busy

```ts
busy: boolean;
```

##### connections

```ts
connections: WorkspaceConnections | null;
```

##### consent

```ts
consent: WorkspaceConsent | null;
```

##### failed

```ts
failed: boolean;
```

##### signedOut

```ts
signedOut: boolean;
```

## Type Aliases

### TokenIssueState

```ts
type TokenIssueState = Readonly<Pick<WorkspaceState, 'busy' | 'failed'> & object>;
```

Tracks a single issuance dialog.
An uncertain result means the request may have succeeded without returning a secret.

---

### WorkspaceConnection

```ts
type WorkspaceConnection = Grant &
  object &
  (
    | {
        kind: 'grant';
      }
    | {
        expiresAt: number | null;
        kind: 'token';
        lastUsedAt?: number;
      }
  );
```

Describes an OAuth grant or personal token that the user can inspect or revoke.

#### Type Declaration

##### id

```ts
id: string;
```

##### label

```ts
label: string;
```

## Functions

### createWorkspaceClient()

```ts
function createWorkspaceClient<User extends object>(options: WorkspaceClientOptions<User>): WorkspaceClient;
```

One active login per client. Reopening invalidates all pending work and previous UI handles.

#### Type Parameters

| Type Parameter                                               |
| ------------------------------------------------------------ |
| <a id="type-parameter-user-1"></a> `User` _extends_ `object` |

#### Parameters

| Parameter | Type                                                          |
| --------- | ------------------------------------------------------------- |
| `options` | [`WorkspaceClientOptions`](#workspaceclientoptions)\<`User`\> |

#### Returns

[`WorkspaceClient`](#workspaceclient)

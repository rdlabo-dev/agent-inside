[**@agent-inside/auth**](README.md)

---

# @agent-inside/auth

## Interfaces

### Access

Resolve current access once per request. Supplying resourceIds requires an explicit selection.

#### Extends

- [`Grant`](#grant)

#### Type Parameters

| Type Parameter                                       |
| ---------------------------------------------------- |
| <a id="type-parameter-c"></a> `C` _extends_ `object` |

#### Properties

##### accessVersion

```ts
accessVersion: string;
```

Change on visibility changes. Never reuse within a credential lifetime.

##### credentialVersion?

```ts
credentialVersion?: string;
```

Stable across role changes, unique per membership. Defaults to accessVersion.

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`resourceIds`](#resourceids-1)

##### scopes

```ts
readonly scopes: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`scopes`](#scopes-1)

#### Methods

##### consumeApproval()?

```ts
consumeApproval?(
   name: string,
   input: unknown,
   preview: ToolPreview
): Promise<string | undefined>;
```

Use an existing approval journal. Core still requires confirmation when no approval is available.

###### Parameters

| Parameter | Type          |
| --------- | ------------- |
| `name`    | `string`      |
| `input`   | `unknown`     |
| `preview` | `ToolPreview` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### context()

```ts
context(grant: Grant): C | Promise<C | null> | null;
```

Bind application services only after narrowing the grant. Return null to deny.

###### Parameters

| Parameter | Type              |
| --------- | ----------------- |
| `grant`   | [`Grant`](#grant) |

###### Returns

`C` \| `Promise`\<`C` \| `null`\> \| `null`

##### stepUp()?

```ts
stepUp?(context: C, tool: ToolOperation): readonly string[] | undefined;
```

Only identify operations this member may discover and obtain through additional OAuth consent.

###### Parameters

| Parameter | Type            |
| --------- | --------------- |
| `context` | `C`             |
| `tool`    | `ToolOperation` |

###### Returns

readonly `string`[] \| `undefined`

---

### Grant

Access shared by the current membership and this credential.

#### Extended by

- [`TokenInput`](#tokeninput)
- [`Identity`](#identity)
- [`Access`](#access)

#### Properties

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

##### scopes

```ts
readonly scopes: readonly string[];
```

---

### Identity

Snapshot taken by the issuer at consent.

#### Extends

- [`Grant`](#grant)

#### Properties

##### clientId?

```ts
clientId?: string;
```

##### credentialVersion

```ts
credentialVersion: string;
```

##### expiresAt?

```ts
expiresAt?: number;
```

Unix milliseconds. Required to delegate a token.

##### grantId?

```ts
grantId?: string;
```

##### principal

```ts
principal: Principal;
```

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`resourceIds`](#resourceids-1)

##### scopes

```ts
readonly scopes: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`scopes`](#scopes-1)

---

### OAuthVerifier

Verifies OAuth bearer tokens for the requested resource and returns the identity recorded at consent.

#### Properties

##### issuer

```ts
issuer: string;
```

#### Methods

##### verify()

```ts
verify(token: string, resource: string): Promise<Identity | null>;
```

Use the issuer SDK to validate signature, issuer, expiration and resource.

###### Parameters

| Parameter  | Type     |
| ---------- | -------- |
| `token`    | `string` |
| `resource` | `string` |

###### Returns

`Promise`\<[`Identity`](#identity) \| `null`\>

---

### PersonalToken

Stored credential metadata, including the owning resource and any parent OAuth grant.

#### Extends

- [`TokenInput`](#tokeninput)

#### Properties

##### credentialVersion

```ts
credentialVersion: string;
```

##### expiresAt

```ts
expiresAt: number | null;
```

Unix milliseconds, or explicit null for a personal token without time-based expiry.

###### Inherited from

[`TokenInput`](#tokeninput).[`expiresAt`](#expiresat-2)

##### id

```ts
id: string;
```

SHA-256 digest. The bearer secret is returned only at issuance.

##### label

```ts
label: string;
```

###### Inherited from

[`TokenInput`](#tokeninput).[`label`](#label-1)

##### lastUsedAt?

```ts
lastUsedAt?: number;
```

##### parent?

```ts
parent?: Delegation;
```

##### principal

```ts
principal: Principal;
```

###### Inherited from

[`TokenInput`](#tokeninput).[`principal`](#principal-3)

##### resource

```ts
resource: string;
```

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

###### Inherited from

[`TokenInput`](#tokeninput).[`resourceIds`](#resourceids-4)

##### scopes

```ts
readonly scopes: readonly string[];
```

###### Inherited from

[`TokenInput`](#tokeninput).[`scopes`](#scopes-4)

---

### Principal

The verified user. Supply tenant and scope only when they are part of the app's identity.

#### Properties

##### scopeId?

```ts
readonly scopeId?: string | null;
```

##### tenantId?

```ts
readonly tenantId?: string;
```

##### userId

```ts
readonly userId: string;
```

---

### ResourceAuth

Pass this verifier directly to createMcpServer.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` |

#### Methods

##### authenticate()

```ts
authenticate(request: Request): Promise<Response | Dispatch<C>>;
```

Verify credentials and resolve a fresh tool context or return an HTTP denial.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

###### Returns

`Promise`\<`Response` \| `Dispatch`\<`C`\>\>

---

### TokenInput

Requests a personal token for one principal with a nonempty scope set that excludes token issuance.

#### Extends

- [`Grant`](#grant)

#### Extended by

- [`PersonalToken`](#personaltoken)

#### Properties

##### expiresAt

```ts
expiresAt: number | null;
```

Unix milliseconds, or explicit null for a personal token without time-based expiry.

##### label

```ts
label: string;
```

##### principal

```ts
principal: Principal;
```

##### resourceIds?

```ts
readonly resourceIds?: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`resourceIds`](#resourceids-1)

##### scopes

```ts
readonly scopes: readonly string[];
```

###### Inherited from

[`Grant`](#grant).[`scopes`](#scopes-1)

---

### TokenStore

Persists personal tokens by digest and lists credentials for the specified principal.

#### Methods

##### delete()

```ts
delete(id: string): Promise<void>;
```

Revoke a personal token by ID.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `id`      | `string` |

###### Returns

`Promise`\<`void`\>

##### get()

```ts
get(id: string): Promise<PersonalToken | undefined>;
```

Look up a personal token by ID.

###### Parameters

| Parameter | Type     |
| --------- | -------- |
| `id`      | `string` |

###### Returns

`Promise`\<[`PersonalToken`](#personaltoken) \| `undefined`\>

##### list()

```ts
list(principal: Principal): Promise<readonly PersonalToken[]>;
```

List the personal tokens belonging to this principal.

###### Parameters

| Parameter   | Type                        |
| ----------- | --------------------------- |
| `principal` | [`Principal`](#principal-2) |

###### Returns

`Promise`\<readonly [`PersonalToken`](#personaltoken)[]\>

##### put()

```ts
put(token: PersonalToken): Promise<void>;
```

Persist the personal token record.

###### Parameters

| Parameter | Type                              |
| --------- | --------------------------------- |
| `token`   | [`PersonalToken`](#personaltoken) |

###### Returns

`Promise`\<`void`\>

## Type Aliases

### AuthOptions

```ts
type AuthOptions<C extends object> = Policy<C> &
  (
    | {
        activeScopes?: never;
        oauth?: never;
        resource: string;
        storage: TokenOptions['storage'];
      }
    | {
        activeScopes?: never;
        oauth: OAuthVerifier;
        resource: string;
        storage?: never;
      }
    | (object & TokenOptions)
  );
```

Configures an HTTPS resource with a personal token store, an OAuth verifier, or both.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object` |

## Variables

### tokenIssueScope

```ts
const tokenIssueScope: 'tokens.issue' = 'tokens.issue';
```

Scope required to issue a personal token through delegation.

## Functions

### createAuth()

```ts
function createAuth<C extends object, O extends AuthOptions<C>>(
  options: O & Policy<C>,
): ResourceAuth<C> &
  (O extends object ? Metadata : unknown) &
  (O extends TokenOptions ? object : unknown) &
  (O extends Required<TokenOptions> ? Issuer : unknown);
```

OAuth discovery, personal tokens and delegation are exposed only when configured.

#### Type Parameters

| Type Parameter                                                                   |
| -------------------------------------------------------------------------------- |
| <a id="type-parameter-c-3"></a> `C` _extends_ `object`                           |
| <a id="type-parameter-o"></a> `O` _extends_ [`AuthOptions`](#authoptions)\<`C`\> |

#### Parameters

| Parameter | Type                  |
| --------- | --------------------- |
| `options` | `O` & `Policy`\<`C`\> |

#### Returns

[`ResourceAuth`](#resourceauth)\<`C`\> & (`O` _extends_ `object` ? `Metadata` : `unknown`) & (`O` _extends_ `TokenOptions` ? `object` : `unknown`) & (`O` _extends_ `Required`\<`TokenOptions`\> ? `Issuer` : `unknown`)

---

### scopeGrant()

```ts
function scopeGrant(__namedParameters: object): object;
```

Check current membership, requested scopes and delegation against the verified credential.

#### Parameters

| Parameter                                      | Type                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__namedParameters`                            | \{ `current`: readonly `string`[]; `delegation?`: \{ `active`: readonly `string`[]; `expiresAt`: `number`; `parentExpiresAt`: `number`; `required`: readonly `string`[]; \}; `requested?`: readonly `string`[]; `scopes`: readonly `string`[]; \} |
| `__namedParameters.current`                    | readonly `string`[]                                                                                                                                                                                                                               |
| `__namedParameters.delegation?`                | \{ `active`: readonly `string`[]; `expiresAt`: `number`; `parentExpiresAt`: `number`; `required`: readonly `string`[]; \}                                                                                                                         |
| `__namedParameters.delegation.active`          | readonly `string`[]                                                                                                                                                                                                                               |
| `__namedParameters.delegation.expiresAt`       | `number`                                                                                                                                                                                                                                          |
| `__namedParameters.delegation.parentExpiresAt` | `number`                                                                                                                                                                                                                                          |
| `__namedParameters.delegation.required`        | readonly `string`[]                                                                                                                                                                                                                               |
| `__namedParameters.requested?`                 | readonly `string`[]                                                                                                                                                                                                                               |
| `__namedParameters.scopes`                     | readonly `string`[]                                                                                                                                                                                                                               |

#### Returns

`object`

##### allowsRequested

```ts
allowsRequested: boolean;
```

##### canDelegate

```ts
canDelegate: boolean;
```

##### canIssue

```ts
canIssue: boolean;
```

##### scopes

```ts
scopes: string[];
```

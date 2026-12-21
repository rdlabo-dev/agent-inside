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

##### canIssueTokens?

```ts
canIssueTokens?: boolean;
```

Permit the signed-in owner to issue personal tokens within their current scopes.

##### consumeApproval?

```ts
consumeApproval?: (approval: object) => Promise<string | undefined>;
```

Use an existing approval journal. Core still requires confirmation when no approval is available.

###### Parameters

| Parameter          | Type                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| `approval`         | \{ `input`: `unknown`; `key`: `string`; `name`: `string`; `preview`: `ToolPreview`; \} |
| `approval.input`   | `unknown`                                                                              |
| `approval.key`     | `string`                                                                               |
| `approval.name`    | `string`                                                                               |
| `approval.preview` | `ToolPreview`                                                                          |

###### Returns

`Promise`\<`string` \| `undefined`\>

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

##### credentialVersion

```ts
credentialVersion: string;
```

##### expiresAt?

```ts
expiresAt?: number;
```

Unix milliseconds when supplied by the verifier.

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

Stored credential metadata, including the owning resource.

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

Verified user and stable, application-defined identity fields. Supply identifiers only.

#### Indexable

```ts
[field: string]: string | null | undefined
```

#### Properties

##### userId

```ts
readonly userId: string;
```

---

### ResourceAuth

Resolve bearer credentials to a current tool context or an HTTP denial.
Pass this verifier to createMcpServer. Change accessVersion whenever effective access changes.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-1"></a> `C` _extends_ `object` |

#### Methods

##### authenticate()

```ts
authenticate(request: Request): Promise<AuthenticatedAccess<C> & object | Response>;
```

Check credentials and resolve access for this request.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

###### Returns

`Promise`\<`AuthenticatedAccess`\<`C`\> & `object` \| `Response`\>

---

### TokenInput

Requests a personal token for one principal with a nonempty scope set.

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
  object &
  (
    | {
        oauth?: OAuthVerifier;
        storage: TokenStore;
      }
    | {
        oauth: OAuthVerifier;
        storage?: TokenStore;
      }
  );
```

Configures an HTTPS resource with a personal token store, an OAuth verifier, or both.

#### Type Parameters

| Type Parameter                                         |
| ------------------------------------------------------ |
| <a id="type-parameter-c-2"></a> `C` _extends_ `object` |

#### Type Declaration

##### resource

```ts
resource: string;
```

## Functions

### createAuth()

```ts
function createAuth<C extends object, O extends AuthOptions<C>>(
  options: O & Policy<C>,
): ResourceAuth<C> & (O extends object ? Metadata : unknown) & (O extends object ? object : unknown);
```

OAuth discovery and personal tokens are exposed only when configured.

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

[`ResourceAuth`](#resourceauth)\<`C`\> & (`O` _extends_ `object` ? `Metadata` : `unknown`) & (`O` _extends_ `object` ? `object` : `unknown`)

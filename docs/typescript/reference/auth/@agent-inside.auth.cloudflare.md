[**@agent-inside/auth**](README.md)

---

# @agent-inside/auth/cloudflare

## Functions

### cloudflare()

```ts
function cloudflare<C extends object>(options: object): object;
```

Connect an MCP resource to a Cloudflare authorization server over a private Service Binding.
Store credentialVersion and any tenantId, scopeId and resourceIds in props at consent.
Actions stay hidden without a host approval consumer.

#### Type Parameters

| Type Parameter                                       |
| ---------------------------------------------------- |
| <a id="type-parameter-c"></a> `C` _extends_ `object` |

#### Parameters

| Parameter           | Type                                                                                                                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options`           | \{ `authorize`: (`principal`: [`Principal`](@agent-inside.auth.md#principal-2)) => `Promise`\<[`Access`](@agent-inside.auth.md#access)\<`C`\> \| `null`\>; `binding`: `Binding`; `issuer`: `string`; `resource`: `string`; \} |
| `options.authorize` | (`principal`: [`Principal`](@agent-inside.auth.md#principal-2)) => `Promise`\<[`Access`](@agent-inside.auth.md#access)\<`C`\> \| `null`\>                                                                                     |
| `options.binding`   | `Binding`                                                                                                                                                                                                                     |
| `options.issuer`    | `string`                                                                                                                                                                                                                      |
| `options.resource`  | `string`                                                                                                                                                                                                                      |

#### Returns

##### metadataUrl

```ts
metadataUrl: string;
```

##### authenticate()

```ts
authenticate(request: Request): Promise<Response | Dispatch<C> & object>;
```

Revalidate the credential and membership, hiding actions without a host approval consumer.

###### Parameters

| Parameter | Type      |
| --------- | --------- |
| `request` | `Request` |

###### Returns

`Promise`\<`Response` \| `Dispatch`\<`C`\> & `object`\>

##### metadata()

```ts
metadata(): Response;
```

Return the protected resource metadata response.

###### Returns

`Response`

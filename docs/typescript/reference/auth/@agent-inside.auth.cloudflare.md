[**@agent-inside/auth**](README.md)

---

# @agent-inside/auth/cloudflare

## Functions

### cloudflare()

```ts
function cloudflare(options: object): OAuthVerifier;
```

Verify OAuth tokens through a private Cloudflare Service Binding. Pass the result to createAuth as oauth.
Store credentialVersion and any tenantId, scopeId and resourceIds in props at consent.

#### Parameters

| Parameter         | Type                                            |
| ----------------- | ----------------------------------------------- |
| `options`         | \{ `binding`: `Binding`; `issuer`: `string`; \} |
| `options.binding` | `Binding`                                       |
| `options.issuer`  | `string`                                        |

#### Returns

[`OAuthVerifier`](@agent-inside.auth.md#oauthverifier)

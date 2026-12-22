[**TypeScript API**](README.md)

***

# @agent-inside/auth

## Functions

### protectMcp()

```ts
function protectMcp(options: object, handle: (request: Request, identity: Omit<AuthInfo, "token">) => Promise<Response>): (request: Request) => Promise<Response>;
```

Mount at the public MCP URL and its RFC 9728 metadata path.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `issuer`: `URL`; `resource`: `URL`; `scopes?`: `string`[]; `verifier`: `OAuthTokenVerifier`; \} | Public resource, issuer, token verifier and required scopes. |
| `options.issuer` | `URL` | - |
| `options.resource` | `URL` | - |
| `options.scopes?` | `string`[] | - |
| `options.verifier` | `OAuthTokenVerifier` | - |
| `handle` | (`request`: `Request`, `identity`: `Omit`\<`AuthInfo`, `"token"`\>) => `Promise`\<`Response`\> | Receive the verified identity without the raw bearer token. |

#### Returns

(`request`: `Request`) => `Promise`\<`Response`\>

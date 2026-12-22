# Protect a tool and request a change

Start with the [read-only server](README.md#expose-the-same-lookup-over-mcp). Supply a trusted host context for each call. If your app already verifies callers, pass that context directly and skip the OAuth setup.

## Use an existing OAuth issuer

The issuer's verifier must validate signature or introspection, issuer, expiry and claims, and return the **actual** resource and scopes. Never fill in the expected audience for a token that lacks one. The MCP SDK checks the resource and required scopes. Map the verified identity to current app permissions. Do not put tokens in tool arguments, thread data or model inputs. Keep host rate limiting enabled.

For this verifier, run `npm install @agent-inside/auth@0.3.0`. Route both the resource and its metadata path to this Fetch handler. Use the official OAuthTokenVerifier contract. For invalid credentials return the SDK's invalid-token error from the verifier.

```ts
import { protectMcp } from '@agent-inside/auth'

const fetch = protectMcp({
  resource: new URL('https://example.org/mcp'),
  issuer: new URL('https://login.example.org/oauth'),
  verifier, scopes: ['booking'],
}, async (request, identity) => {
  const context = await resolveGuest(identity)
  return server.handle(request, { context })
})
```

Use a single trusted issuer and reject absent user identity for guest-specific access. Test discovery at `/.well-known/oauth-protected-resource/mcp`, invalid audience (401) and insufficient scope (403). See [Fetch tests](../../test/auth.mjs).

## Approve a change in the host

Use the [booking tools](drafts.md#from-a-question-to-a-confirmed-change) from chat. Share the same tools, storage and contract version with the agent that recovers changes. Here the host collects [approval](../concepts/approval.md).

```ts
const tools = bookingTools
const version = 'booking-v1'
const server = createMcpServer({
  name: 'venue', tools, storage, version,
  async approve({ threadId, actionId, context, ...interrupt }) {
    return await confirmInApp(context, threadId, actionId, interrupt)
  },
})
```

To recover, call `await createAgent({ tools, storage, version }).thread({ id: threadId }).restore({ context })` with the same authorized owner. The MCP server version also identifies the stored contract. A different version returns `thread_conflict`. Resolve outstanding operations with the original version before switching.

The host must record the thread ID before waiting, present the complete offer in a trusted UI and return a boolean for that specific authenticated user's decision. Never accept an approval flag in MCP arguments. No model runs in this path. A decline returns a declined receipt. An approved change rechecks permission, revision, terms and expiry and saves the claim before dispatch. Only status and public receipt text cross MCP.

On an error or disconnect, **do not issue another tools/call**. Reopen the recorded thread using the [host's agent](drafts.md#from-a-question-to-a-confirmed-change). A new MCP call creates a separate offer. [Check the original receipt](../concepts/recovery.md) first. No MCP client response, including elicitation alone, counts as identity-bound approval. The host owns confirmation and recovery.

## Add tools to an existing server

Register before connecting a transport. The host owns authentication, rate limiting, origin checks and any resources or prompts.

Call `server.register(existingMcpServer, { context })` on the adapter above. Use one SDK server per authorized scope. Visible tools are selected at registration and access is checked again on use. Rebuild on scope changes. Use unique names alongside native tools.

See [the registration tests](../../test/mcp-read.mjs).

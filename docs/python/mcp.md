# Protect a tool and request a change

Start with the [read-only server](README.md#expose-the-same-lookup-over-mcp). Supply a trusted host context for each call. If your app already verifies callers, pass that context directly and skip the OAuth setup.

## Use an existing OAuth issuer

The issuer's verifier must validate signature or introspection, issuer, expiry and claims, and return the **actual** resource and scopes. Never fill in the expected audience for a token that lacks one. The MCP SDK checks the resource and required scopes. Map the verified identity to current app permissions. Do not put tokens in tool arguments, thread data or model inputs. Keep host rate limiting enabled.

Use the wheel's MCP extra. The official Python SDK provides middleware and resource metadata. Supply its TokenVerifier and AuthSettings together.

```python
from mcp.server.auth.settings import AuthSettings
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("venue", version="1", tools=tools,
    allowed_hosts=["example.org"], context=lambda req: resolve_guest(req.user.access_token.subject),
    auth=AuthSettings(issuer_url="https://login.example.org/oauth",
        resource_server_url="https://example.org/mcp", validate_token_resource=True,
        required_scopes=["booking"]), token_verifier=verifier)
```

Use a single trusted issuer and reject absent user identity for guest-specific access. Test discovery at `/.well-known/oauth-protected-resource/mcp`, invalid audience (401) and insufficient scope (403). See [ASGI tests](../../test/mcp_change.py).

## Approve a change in the host

Use the [booking tools](drafts.md#from-a-question-to-a-confirmed-change) from chat. Share the same tools, storage and contract version with the agent that recovers changes. Here the host collects [approval](../concepts/approval.md).

```python
async def approve(*, thread_id, action_id, interrupt, context):
    return await confirm_in_app(context, thread_id, action_id, interrupt)

options = dict(tools=booking_tools, storage=storage, version="booking-v1")
app = create_mcp_server("venue", **options,
    approve=approve, context=authenticated_guest, allowed_hosts=["example.org"])
```

To recover, call `await Agent(**options).thread(id=thread_id).restore(context=context)` with the same authorized owner. The MCP server version also identifies the stored contract. A different version returns `thread_conflict`. Resolve outstanding operations with the original version before switching.

The host must record the thread ID before waiting, present the complete offer in a trusted UI and return a boolean for that specific authenticated user's decision. Never accept an approval flag in MCP arguments. No model runs in this path. A decline returns a declined receipt. An approved change rechecks permission, revision, terms and expiry and saves the claim before dispatch. Only status and public receipt text cross MCP.

On an error or disconnect, **do not issue another tools/call**. Reopen the recorded thread using the [host's agent](drafts.md#from-a-question-to-a-confirmed-change). A new MCP call creates a separate offer. [Check the original receipt](../concepts/recovery.md) first. No MCP client response, including elicitation alone, counts as identity-bound approval. The host owns confirmation and recovery.

## Add tools to an existing server

Register before connecting a transport. The host owns authentication, rate limiting, origin checks and any resources or prompts.

Import `register_tools` from `agent_inside.mcp`. Call `register_tools(server, tools=tools, context=resolve_guest)` on a low-level SDK Server. The callback receives the request, which may be absent on a local transport. The adapter takes ownership of both tool handlers and rejects a server already handling tools. For actions supply `storage` and `approve` as above and set the server version to the contract version.

See [the registration tests](../../test/mcp_read.py).

For tools with `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset. The MCP SDK checks the request against the caller's visible tools. A custom lookup would override that check.

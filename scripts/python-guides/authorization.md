```python id=authorization-resolve-guest
from dataclasses import dataclass
from typing import Literal

@dataclass
class Context:
    user_id: str
    permission: Literal["none", "readonly", "readwrite"]

guests = {
    "guest-1": Context("U1", "readonly"),
    "guest-2": Context("U2", "readonly"),
    "guest-3": Context("U3", "none"),
}

def resolve_guest(subject: str | None) -> Context:
    if not subject or subject not in guests:
        raise PermissionError("Unknown user")
    return guests[subject]
```

```python id=authorization-can-read
def can_read(context: Context) -> bool:
    return context.permission in ("readonly", "readwrite")
```

```python id=authorization-get-booking
from typing import TypedDict

class Booking(TypedDict):
    guests: int
    total: int

@tool(enabled=can_read)
def get_booking(booking_id: str, *, context: Context) -> Booking:
    """Look up the guest count and total in dollars by booking ID."""
    if context.user_id != "U1" or booking_id != "B42":
        raise ValueError("Booking not found")
    return {"guests": 2, "total": 100}

tools = [tables, get_booking]
```

<!-- text=authorization-middleware -->
Suppose your authentication middleware puts the verified identifier in `request.state.subject`. For each request, `authenticated_guest()` uses that identifier to look up the user. Accepting the user ID or permissions as tool arguments would let callers impersonate someone else.

```python id=authorization-authenticated-request
from agent_inside.mcp import create_mcp_server

def authenticated_guest(request) -> Context:
    return resolve_guest(request.state.subject)

app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=authenticated_guest, allowed_hosts=["example.org"],
)
```

<!-- text=authorization-install -->
To accept access tokens from external AI applications, pass both `auth` and `token_verifier` to `create_mcp_server()`.

```sh id=authorization-install-auth
python -m pip install "agent-inside[mcp]"
```

<!-- text=authorization-verifier -->
`verifier.verify_token(token)` verifies the bearer token’s signature or uses token introspection. It checks that the issuer is trusted and the token hasn’t expired, and rejects invalid tokens. On success it returns an `AccessToken` with these fields.

<!-- text=authorization-claims -->
| Field | Example value |
| --- | --- |
| `token` | The verified access token |
| `client_id` | The external AI application’s client ID |
| `resource` | The token’s target resource, `https://example.org/mcp` |
| `scopes` | The granted scopes, `['booking']` |
| `expires_at` | The expiration time in Unix seconds |
| `subject` | The verified user identifier, `"guest-1"` |

<!-- text=authorization-scopes -->
The MCP SDK checks the token’s target resource and required scopes. `client_id` identifies the client application. To identify the user, use the value the verifier stored in `subject`.

```python id=authorization-protect-mcp
from mcp.server.auth.settings import AuthSettings
from auth import verifier

app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=lambda request: resolve_guest(request.user.access_token.subject),
    auth=AuthSettings(
        issuer_url="https://login.example.org/oauth",
        resource_server_url="https://example.org/mcp",
        validate_token_resource=True,
        required_scopes=["booking"],
    ),
    token_verifier=verifier,
)
```

<!-- text=authorization-resource -->
Point your MCP client at the URL you set in `resource_server_url`. The client obtains an access token from the authorization server and sends it in the `Authorization` header. Keep the token out of tool arguments, conversation history and model inputs.

<!-- text=authorization-paths -->
The ASGI app in this example serves two paths.

<!-- text=authorization-host -->
With OAuth, the server allows the host and port from `resource_server_url` by default. Passing `allowed_hosts` overrides that default. Without OAuth, `allowed_hosts` is required. Behind a proxy, reconstruct the request URL using a trusted public origin and preserve the original `Origin` header. Enforce rate limits and input size limits in your app.

<!-- text=authorization-checks -->
| Check | Expected result |
| --- | --- |
| Send a GET request to the metadata path | The public resource URL and authorization server URL |
| Omit the token or send a token for a different resource | 401 |
| Send a valid token without the `booking` scope | 403 |
| Send a valid token that maps to no known user | No booking details |
| Send an authenticated request with a different origin in the `Origin` header | 403 |
| U1 looks up B42 | Two guests, $100 total |
| U2 looks up B42 | A tool error with no booking details |
| U3 lists tools | Only `tables` appears |

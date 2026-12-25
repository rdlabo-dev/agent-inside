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
        raise PermissionError("利用者を特定できません")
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
    """予約 ID から人数と合計金額（ドル）を取得する"""
    if context.user_id != "U1" or booking_id != "B42":
        raise ValueError("予約が見つかりません")
    return {"guests": 2, "total": 100}

tools = [tables, get_booking]
```

<!-- text=authorization-middleware -->
既存の認証ミドルウェアが検証した識別子を `request.state.subject` に設定しているとします。関数 `authenticated_guest()` はリクエストごとにその識別子から利用者を特定します。利用者 ID や権限をツールの引数から受け取らないようにします。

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
外部の AI アプリケーションからアクセストークンを受け取る場合は、関数 `create_mcp_server()` に引数 `auth` と `token_verifier` を一緒に渡します。

```sh id=authorization-install-auth
python -m pip install "agent-inside[mcp]"
```

<!-- text=authorization-verifier -->
メソッド `verifier.verify_token(token)` は Bearer トークンを受け取り、署名検証またはイントロスペクションを行います。信頼する発行者と有効期限を確認し、無効なトークンは拒否します。検証に成功した場合に返す型 `AccessToken` の値を見てみましょう。

<!-- text=authorization-claims -->
| プロパティ | この例で返す値 |
| --- | --- |
| `token` | 検証したアクセストークン |
| `client_id` | 外部の AI アプリケーションのクライアント ID |
| `resource` | トークンの対象を表す `https://example.org/mcp` |
| `scopes` | 付与されたスコープ `['booking']` |
| `expires_at` | 有効期限を表す UNIX 時刻（秒） |
| `subject` | 検証済みの利用者の識別子 `"guest-1"` |

<!-- text=authorization-scopes -->
MCP SDK はトークンの対象と必要なスコープを照合します。プロパティ `client_id` はクライアントを識別する値です。利用者の特定には、検証器が `subject` に格納した値を使います。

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
MCP クライアントの接続先に引数 `resource_server_url` と同じ URL を指定します。クライアントは認可サーバーから取得したアクセストークンを `Authorization` ヘッダーに付けてリクエストを送ります。トークンをツールの引数や会話履歴、モデルの入力に含めないでください。

<!-- text=authorization-paths -->
この例では、ASGI アプリが次の2つのパスを提供します。

<!-- text=authorization-host -->
OAuth を使うときは、既定で `resource_server_url` のホスト名とポートが許可されます。引数 `allowed_hosts` を指定すると、そのリストが優先されます。OAuth を使わない場合は `allowed_hosts` が必須です。プロキシ経由では信頼できる公開オリジンからリクエスト URL を組み立て、元の `Origin` ヘッダーを維持します。リクエストの頻度や入力サイズはアプリ側で制限します。

<!-- text=authorization-checks -->
| 確認項目 | 期待する結果 |
| --- | --- |
| メタデータのパスを GET で取得する | 公開リソースと認可サーバーの URL が返る |
| トークンがない、または別のリソース向け | 401 |
| 有効なトークンにスコープ `booking` がない | 403 |
| 有効なトークンでも利用者を特定できない | 予約情報を取得できない |
| 認証済みのリクエストに別のオリジンの `Origin` ヘッダーがある | 403 |
| U1 が予約 B42 を照会する | 2人、合計100ドル |
| U2 が予約 B42 を照会する | ツールエラーになり、予約情報は返らない |
| U3 がツール一覧を取得する | 関数 `tables` だけが表示される |

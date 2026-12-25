# MCP の認証と認可（Python）

[ツールのページ](tools.md#コンテキストとアクセス制御)では、関数 `get_booking()` に型 `Guest` の利用者情報を渡して予約 B42 を照会しました。MCP クライアントから同じ予約を照会するときは、リクエストごとに認証済みの利用者を特定し、アプリから最新の権限を取得します。

## ホストの責務

アプリで用意する関数 `resolve_guest()` は、利用者の識別子をもとに型 `Guest` の値を返します。プロパティ `can_view` には予約の閲覧権限を設定し、関数 `find_booking()` からはその利用者の予約だけを取得できるようにします。

利用者を特定できない場合は個人の予約へのアクセスを拒否します。トークンはツールの引数や会話履歴、モデルの入力に含めません。

## OAuth

[MCP サーバー](../examples/python-mcp.md)の作成に使う関数 `create_mcp_server()` に、引数 `auth` と `token_verifier` を一緒に渡します。

```sh
python -m pip install "agent-inside[mcp]"
```

ここでは[ツールのページ](tools.md#複数のツールを使う)で定義したリスト `tools` を使います。アプリ側でトークンの検証を担当するオブジェクト `verifier` と関数 `resolve_guest()` を用意します。

```python
from mcp.server.auth.settings import AuthSettings
from agent_inside.mcp import create_mcp_server
from auth import resolve_guest, verifier

app = create_mcp_server(
    "restaurant",
    version="1",
    tools=tools,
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

検証器 `verifier` は署名検証またはイントロスペクションを行い、発行者と有効期限を確認します。トークンから取得したリソースとスコープを返し、対象を示す `audience` が欠けている場合に期待値で補わないでください。

MCP SDK が対象リソースとスコープ `booking` を検証します。アプリは検証済みのプロパティ `subject` を使って本人を特定し、利用者の権限に応じてツールと予約へのアクセスを制御します。

## 公開ホストを設定する

OAuth を使う場合、既定でプロパティ `resource_server_url` のホスト名とポートが許可されます。信頼するプロキシの背後で別のホスト名を受け取る場合は、引数 `allowed_hosts` に許可するホストを明示します。このリストは既定値に優先します。

OAuth を使わずにアプリが認証する場合も、空でないリストを引数 `allowed_hosts` に渡します。プロキシ経由でも元の `Origin` ヘッダーを維持します。

公開時はホスト側でリクエストの頻度と入力を検証し、ツールの出力には利用者に公開できるフィールドだけを含めます。

## デプロイ後の確認

| 確認項目 | 期待する応答 |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp` | 公開 MCP リソースのメタデータ |
| 別の audience 向けのトークン | 401 |
| 有効だが予約スコープのないトークン | 403 |

| 許可されていない Origin | 403 |
| 予約の閲覧権限がない利用者 | ツール一覧に関数 `get_booking()` が表示されず、直接指定しても実行できない |

[ASGI での認可とツール実行のテスト](../../test/mcp_change.py)も参照してください。

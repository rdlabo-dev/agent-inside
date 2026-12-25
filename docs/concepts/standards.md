# 準拠する規格

Agent Inside はアプリがすでに対応している規格を活用します。入力検証、HTTP ルート、ID プロバイダーをそのまま使えます。

## Standard Schema と JSON Schema

バリデーターは値を検証します。モデルや MCP クライアントには、どんな値を送れるかという説明も必要です。TypeScript では、1つのスキーマが両方の役割を果たせます。

[Standard Schema V1](https://standardschema.dev/) に対応するバリデーターなら、アプリで使っている入力検証をツールでも再利用できます。Standard JSON Schema V1 にも対応していれば、同じ定義からモデルや MCP クライアント向けの説明を生成できます。[スキーマの選び方](../reference/typescript-tools.md#スキーマ)も参照してください。

## Python の型ヒント

SDK は[関数の型注釈](../reference/python-tools.md#スキーマ)から入出力を導きます。関数の役割は docstring でモデルに伝えます。レコードの公開フィールドは [TypedDict](../../test/tools.py) で定義します。

## Web 標準

TypeScript のエージェントは `agent.handle(request)` で Fetch の `Request` を受け取り、`Response` を返します。Python のエージェントは ASGI の HTTP ルートに組み込めます。どちらも[共通のチャットプロトコル](../examples/http.md)を使います。

## MCP と認可

[MCP のツール仕様](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)に従って、クライアントは公開された操作を検出して呼び出せます。処理の流れはクライアントが制御します。

保護されたリソースへの [MCP 認可](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)には[既存の発行者](../README.md#mcp)を使えます。どのレコードへのアクセスを認めるかはアプリが決めます。トークンだけで個別の変更を確定することはできません。

[Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) とネゴシエーションは公式 SDK が処理します。アプリは通信手順を実装せずに、既存のツールを MCP クライアントに公開できます。

## モデルへの接続

[AI SDK のプロバイダー仕様](https://ai-sdk.dev/providers/community-providers/custom-providers) や [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) に対応した接続先を使うと、モデルを変更してもツールの定義や予約サービスの処理を再利用できます。

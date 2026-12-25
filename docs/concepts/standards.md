# 準拠する規格

Agent Inside はアプリがすでに対応している規格を活用します。入力検証、HTTP ルート、ID プロバイダーをそのまま使えます。

## Standard Schema と JSON Schema

バリデーターは値を検証します。モデルや MCP クライアントには、どんな値を送れるかという説明も必要です。TypeScript では、1つのスキーマが両方の役割を果たせます。

直接の照会には [Standard Schema V1](https://standardschema.dev/) を使います。モデル、構造化した回答、MCP には Standard JSON Schema V1 も必要です。[スキーマの選び方](../reference/typescript-tools.md#スキーマ)を参照してください。[ArkType の例](../../test/standard.mjs)では Zod をインストールせずに HTTP 経由で試せます。

## Python の型ヒント

SDK は[関数の型注釈](../reference/python-tools.md#スキーマ)から入出力を導きます。関数の役割は docstring でモデルに伝えます。レコードの公開フィールドは [TypedDict](../../test/tools.py) で定義します。

## Web 標準

TypeScript のエージェントは `agent.handle(request)` で Fetch の `Request` を受け取り、`Response` を返します。Python のエージェントは ASGI の HTTP ルートに組み込めます。どちらも[共通のチャットプロトコル](../examples/http.md)を使います。

## MCP と認可

[MCP のツール仕様](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)に従って、クライアントは公開された操作を検出して呼び出せます。処理の流れはクライアントが制御します。

保護されたリソースへの [MCP 認可](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)には[既存の発行者](../README.md#mcp)を使えます。どのレコードへのアクセスを認めるかはアプリが決めます。トークンだけで個別の変更を確定することはできません。

[Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) とネゴシエーションは公式 SDK が処理します。両言語とも一覧を権限で絞り、呼び出し時に権限を再確認し、構造化した出力を検証して JSON テキストも返します。不正な結果は汎用のツールエラーになります。アクションには永続ストレージと[ホストによる承認](../typescript/approval.md#mcp-で承認を求める)が必要です。

## モデルへの接続

[AI SDK V4](https://ai-sdk.dev/providers/community-providers/custom-providers) と [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) から応答を一括で受け取ります。生成された引数はローカルで検証してください。途中で途切れたレビューでは呼び出しを許可できません。プロバイダーの認証情報と接続はアプリが管理します。

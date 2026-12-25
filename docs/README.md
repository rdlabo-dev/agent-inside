# Agent Inside ドキュメント

## クイックスタート

今夜、4人で座れる時間をアプリ、チャット、MCP から調べてみましょう。

- [TypeScriptではじめる](typescript/README.md)
- [Pythonではじめる](python/README.md)

## ガイド

| ガイド | TypeScript | Python |
| --- | --- | --- |
| ツール / 既存の関数を再利用し、アクセスを制御する | [TypeScript](typescript/tools.md) | [Python](python/tools.md) |
| エージェント / アプリにチャットを組み込む | [TypeScript](typescript/agent.md) | [Python](python/agent.md) |
| ストレージ / 会話を永続化して再開する | [TypeScript](typescript/storage.md) | [Python](python/storage.md) |
| 承認 / 保存前に変更内容を確認する | [TypeScript](typescript/approval.md) | [Python](python/approval.md) |
| MCP の認証と認可 / 利用者と予約へのアクセス権を確認する | [TypeScript](typescript/authorization.md) | [Python](python/authorization.md) |

## API リファレンス

### Core

| 項目 | TypeScript | Python |
| --- | --- | --- |
| ツール | [TypeScript](reference/typescript-tools.md) | [Python](reference/python-tools.md) |
| エージェント | [TypeScript](reference/typescript-agent.md) | [Python](reference/python-agent.md) |
| ストレージ | [TypeScript](reference/typescript-storage.md) | [Python](reference/python-storage.md) |
| 承認 | [TypeScript](reference/typescript-approval.md) | [Python](reference/python-approval.md) |
| 入出力 | [TypeScript](reference/typescript-inputs.md) | [Python](reference/python-inputs.md) |
| モデルとレビュアー | [TypeScript](reference/typescript-models.md) | [Python](reference/python-models.md) |

- [エラー](reference/errors.md#ターンが停止した場合)
- [コンテキストと制限](reference/context.md)
- [ログ](reference/logging.md)

### MCP

- サーバーの作成とツールの登録
  - [TypeScript](reference/typescript-mcp.md)
  - [Python](reference/python-mcp.md)
- OAuth の設定
  - [TypeScript](typescript/authorization.md#oauth-で-mcp-サーバーを保護する)
  - [Python](python/authorization.md#oauth)

### HTTP

- [リクエスト](reference/http.md#リクエスト)
- [レスポンス](reference/http.md#レスポンス)
- [ストリーミング](reference/http.md#ストリーミング)
- [ステータスコード](reference/http.md#http-ステータスコード)
- [制限](reference/http.md#制限)

### アダプター

| アダプター | TypeScript | Python |
| --- | --- | --- |
| モデルプロバイダー | [TypeScript](reference/typescript-models.md#接続先を切り替える) | [Python](reference/python-models.md#接続先を切り替える) |
| ストレージアダプター | [TypeScript](reference/typescript-storage.md#組み込みアダプター) | [Python](reference/python-storage.md#組み込みアダプター) |

### SDK リファレンス

- [TypeScript](reference/typescript.md)
- [Python](reference/python.md)

#### 動作環境

- **TypeScript** のサンプルは Node.js 24 でテストしています。
- **Python** の wheel は標準の CPython 3.12 以降に対応しています。対象は Linux（glibc 2.17 以降、x86-64 または arm64）、macOS（arm64）、Windows（x86-64）です。

## 実装例

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- 予約
  - [TypeScript](../examples/typescript/booking.mts)
  - [Python](../examples/python/booking.py)
- MCP サーバーとクライアント
  - [TypeScript](examples/typescript-mcp.md)
  - [Python](examples/python-mcp.md)
- [ブラウザーからチャットを使う](examples/http.md)
- ストレージ
  - [SQLite](examples/typescript-storage.md)
  - [Redis と Valkey](../examples/storage/README.md#redis-and-valkey)
  - [Cloudflare Durable Objects](../examples/storage/README.md#cloudflare-durable-objects)
- [NestJS と PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## 基本概念

- [開発のきっかけ](concepts/motivation.md)
- [1つのツールを3通りの方法で使う](concepts/tools.md)
- [エージェントハーネス](concepts/agent-loop.md)
- [準拠する規格](concepts/standards.md)
- [ベンチマーク](concepts/benchmarks.md)

## 移行ガイド

- [保存済みのスレッドを移行する](migration.md)
- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)

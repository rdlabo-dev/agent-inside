# クイックスタート（TypeScript）

「今夜、4人で座れますか？」に答える関数 `tables` を一度定義し、アプリ、チャット、MCP から使ってみましょう。

## インストール

<!-- text=readme-dependencies -->
Agent Inside と Zod をインストールします。

```sh id=quickstart-install-core
npm install @agent-inside/core zod
```

## ツールを定義する

関数 `tool()` を使って、人数に応じて今夜の空き時間を返す関数 `tables` を定義します。

```ts id=quickstart-define-tables
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: '今夜の空席を調べる',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
```

## ツールを活用する
### 1. ツールを直接呼び出す

関数 `tables` を呼び出して、4人で座れる時間を調べます。

```ts id=quickstart-call-tables
const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

### 2. チャットでツールを使う

関数 `createAgent()` に OpenAI のモデルと関数 `tables` を渡し、同じ質問をチャットで試します。モデルの呼び出しには料金がかかる場合があります。

```sh id=quickstart-install-openai
npm install @ai-sdk/openai
```

[OpenAI の管理画面](https://platform.openai.com/api-keys)で API キーを取得し、環境変数 `OPENAI_API_KEY` に設定します。

```sh
export OPENAI_API_KEY='取得した API キー'
```

<!-- text=readme-api-key -->
関数 `openai()` は、この環境変数から API キーを自動的に読み取ります。

```ts id=quickstart-chat
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({ model: openai('gpt-4.1'), tools: { tables } })
const reply = await agent.run('今夜、4人で座れますか？', { storage })
if (reply.status === 'completed') {
  console.log(reply.output)
}
```

回答例

> 19時と20時に空席があります。

### 3. MCP でツールを公開する

関数 `createMcpServer()` に関数 `tables` を渡すと、MCP に対応した外部の AI アプリケーションからも空席を確認できます。サーバー側にモデルや API キーは不要です。

```sh id=quickstart-install-mcp
npm install @agent-inside/mcp
```

```ts id=quickstart-mcp-server
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

<!-- text=readme-serve-mcp -->
ルート `/mcp` に、MCP サーバーのメソッド `server.handle()` を呼び出すハンドラー `request => server.handle(request)` を割り当てます。[MCP クライアントから呼び出して](../examples/typescript-mcp.md#ツールを呼び出す)、4人なら `19:00` と `20:00` が返ることを確認しましょう。

## まとめ

アプリ、チャット、MCP で同じ関数 `tables` を使うため、空席の判定条件が変わっても修正は1か所で済みます。

### さらに詳しく

| やりたいこと | ガイド |
| --- | --- |
| 既存の関数を再利用し、利用者ごとにアクセス権限を設定する | [ツール](tools.md) |
| アプリに AI チャットを組み込む | [エージェント](agent.md) |
| 会話の履歴や実行状態をデータベースに保存する | [ストレージ](storage.md) |
| ツールを実行する前に利用者の承認を求める | [承認](approval.md) |
| MCP サーバーへのアクセスを制御する | [MCP の認証と認可](authorization.md) |

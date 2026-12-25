# クイックスタート（TypeScript）

「今夜、4人で座れますか？」に答える関数 `tables` を一度定義し、アプリ、チャット、MCP から使ってみましょう。

## インストール

Agent Inside のコアパッケージと、ツールの入出力のスキーマを定義するための Zod をインストールします。

```sh
npm install @agent-inside/core zod
```

## ツールを定義する

Agent Inside では、アプリの処理に説明や入出力のスキーマを加えた関数をツールと呼びます。同じツールをアプリから直接呼び出したり、AI チャットや MCP から利用したりできます。

ここでは、関数 `tool()` を使って、人数を指定すると今夜の空席がある時間帯を返すツールを定義します。

- 入力スキーマ `inputSchema` で、人数を表すプロパティ `guests` に正の整数を指定するよう定義します。
- 出力スキーマ `outputSchema` で、戻り値を文字列の配列として定義します。
- コールバック `execute` に、人数に応じて空き時間を返す処理を書きます。

<!-- quickstart ts -->

```ts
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

定義したツールは、通常の非同期関数と同じように呼び出すことができます。引数と戻り値の型は、定義したスキーマから推論されます。
ここでは、4人で利用できる時間帯を取得してみましょう。

<!-- quickstart ts-call -->

```ts
const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

### 2. チャットでツールを使う

関数 `createAgent()` にモデルとツールを渡すことで、自然言語での問い合わせに応じて、AI が必要なツールを選択し、実行結果をもとに回答を生成します。

ここでは、OpenAI のモデルを使って、先ほどと同じ空席確認をチャットから行ってみましょう。モデルの呼び出しには料金がかかる場合があります。

```sh
npm install @ai-sdk/openai
```

[OpenAI の管理画面](https://platform.openai.com/api-keys)で API キーを取得し、環境変数 `OPENAI_API_KEY` に設定します。

```sh
export OPENAI_API_KEY='取得した API キー'
```

関数 `openai()` は、この環境変数から API キーを自動的に読み取ります。

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({ model: openai('gpt-4.1'), tools: { tables } })
const reply = await agent.run('今夜、4人で座れますか？', { storage })
if (reply.status === 'completed') {
  console.log(reply.output)
}
```

メソッド `agent.run()` の戻り値を変数 `reply` に受け取ります。処理の状態を示すプロパティ `status` が `completed` なら、プロパティ `output` に回答が入っています。

> 19時と20時に空席があります。

### 3. MCP でツールを公開する

MCP（Model Context Protocol）は、AI アプリケーションと外部のツールやデータを接続するための標準プロトコルです。関数 `createMcpServer()` に同じツールを渡すことで、MCP に対応した外部の AI アプリケーションからも空席を確認できるようになります。
MCP サーバー側にモデルも API キーも不要です。

```sh
npm install @agent-inside/mcp
```

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

ルート `/mcp` に、MCP サーバーのメソッド `server.handle()` を呼び出すハンドラー `request => server.handle(request)` を割り当てます。[MCP クライアントから呼び出して](../examples/typescript-mcp.md#ツールを呼び出す)、4人なら `19:00` と `20:00` が返ることを確認しましょう。

## まとめ

ここまで、最初に定義した関数 `tables` に手を加えることなく、アプリ、AI チャット、MCP の3つから同じ処理を呼び出せるようにしました。

空席の判定条件が変わった場合も、関数 `tables` を一度修正するだけで、すべての呼び出しに反映されます。もちろん、空席を判定するためのテストも共通化できます。

このように、既存のアプリケーションの処理をそのまま AI チャットや MCP で再利用できることが、Agent Inside の特徴です。

### さらに詳しく

| やりたいこと | ガイド |
| --- | --- |
| 既存の関数を再利用し、利用者ごとにアクセス権限を設定する | [ツール](tools.md) |
| アプリに AI チャットを組み込む | [エージェント](agent.md) |
| 会話の履歴や実行状態をデータベースに保存する | [ストレージ](storage.md) |
| ツールを実行する前に利用者の承認を求める | [承認](approval.md) |
| MCP サーバーへのアクセスを制御する | [MCP の認証と認可](authorization.md) |

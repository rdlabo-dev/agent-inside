# ストレージ API リファレンス（TypeScript）

## `restore` の戻り値

メソッド `agent.restore()` の第1引数には保存したスレッド ID を、第2引数には元の会話と同じ範囲の保存先を渡します。ツールが利用者情報を必要とする場合は、最新の権限を含めたプロパティ `context` も指定します。ツールの登録名と契約バージョンは維持してください。

メソッド `agent.restore()` はモデルやツールを呼び出さずに保存済みのスレッドを読みます。

- `history` には保持したメッセージが順番に入ります。各要素は `role`（`user` または `assistant`）とテキストの `content` を持ちます。
- `status` などの[結果フィールド](typescript-agent.md#結果)は最後に保存したターンを表します。承認待ちの変更案はメッセージとは別です。解決するまで利用者の質問が最後のメッセージになります。
- 変更案が期限切れか回答が大きすぎて保持できなかった場合、`status` は `null` です。保持したメッセージは表示できます。

## ThreadStorage

[SDK の型定義](../../sdk/typescript/core/src/types.ts)には非同期メソッドが2つあります。ストレージごとにリクエストの[認可範囲](../typescript/storage.md#ストレージの基本構成)を設定します。SDK は両メソッドにスレッド ID をそのまま渡します。

### `load` と `save`

```ts
import type { ThreadStorage, Thread, Message } from '@agent-inside/core'
```

| メソッド | 戻り値 |
| --- | --- |
| `load(id: string)` | `Promise<Thread \| undefined>` |
| `save(id: string, thread: Thread, added: Message[])` | `Promise<boolean>` |

- `load` は確定済みの[スレッド](#スレッドのフィールド)を1件返します。存在しなければ `undefined` を返します。
- `save` は版の確認とスレッドの書き込みをアトミックに行います。版が0なら未作成の場合だけ作成し、それ以外は保存済みの版との一致を求めます。`version + 1` を保存し、コミット後に `true` を返します。
- 版が競合したら書き込まずに `false` を返します。ストレージ障害は例外にします。

## スレッドのフィールド

| フィールド | 保存する内容 |
| --- | --- |
| `state` | 内部の実行状態。文字列をそのまま保存します。 |
| `messages` | 現在有効なメッセージの原文を順番に保持します。各要素は数値の `messageId`、`user` または `assistant` の `role`、テキストの `content` を持ちます。ID はスレッド内で増加し、欠番もあります。 |
| `compression` | 任意の要約情報。対象の最後の回答の `messageId`、要約 `summary`、目標リスト `goals` を含みます。各目標は文字列 `goal` と制約リスト `constraints` を持ちます。省略時は古い要約を消去します。 |
| `version` | 確定した保存の回数。保存時には書き込み前の期待バージョンを示し、初期値は0です。 |

スレッドの `version` は保存回数です。ツールの契約を識別するエージェントの `version` とは独立しています。

## 組み込みアダプター

`memoryStorage()` を以下のいずれかに置き換えます。ツール、エージェント、MCP サーバーの呼び出し方は変わりません。

| スレッドの保存先 | アダプター |
| --- | --- |
| 単一プロセス内（テストやローカルの例） | `memoryStorage()` |
| Redis または Valkey | [`redisStorage(client, { prefix })`](../../examples/storage/README.md#redis-and-valkey)（`@agent-inside/core/redis`） |
| Cloudflare Durable Objects | [`durableStorage(ctx.storage)`](../../examples/storage/README.md#cloudflare-durable-objects)（`@agent-inside/core`） |
| IndexedDB を使うブラウザーデモ | [`webStorage({ prefix })`](../../examples/storage/README.md#browser-demos)（`@agent-inside/core`）。架空のデータ専用です。 |

永続アダプターの既定のキーは `agent-inside:<threadId>` です。`prefix` を指定すると `agent-inside` が置き換わります。空なら ID をそのまま使います。

独自のスナップショット保存先も同じ[読み書きの仕様](#load-と-save)に従います。版を1つ進め、`Thread` 全体を保存します。

[スレッドとメッセージを SQL で保存する](../examples/typescript-storage.md)

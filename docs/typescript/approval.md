# 承認（TypeScript）

例えば、「4人ならいくらですか？」と利用者が質問したにもかかわらず、エージェントが予約を4人に変更してしまっては困ります。

では、「予約を4人に変更してください」と明確に依頼された場合はどうでしょうか。

予約人数の変更に伴い、支払う金額が100ドルから200ドルに変わるのであれば、利用者は変更後の料金を確認してから判断したいかもしれません。

Agent Inside では、ツールを実行する前に処理を中断し、利用者に承認を求めることができます。

> 今夜の予約 B42 を変更しますか？
> - 人数　2人 → 4人
> - 合計　100ドル → 200ドル
>
> 承認 または 拒否

さらに、利用者が承認するまでの間に料金が200ドルから220ドルに変更された場合は、新しい料金で再度承認を求めます。利用者が新しい料金に同意するまで、予約は2人のままです。

ここでは、予約人数の変更を例に、ツールの実行に承認を求める方法と、承認された内容に基づいて処理を再開する方法について解説します。

[API キーなしで料金変更と再承認を試す](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)

## ツールの実行前に承認を求める

ツールにコールバック `preview` を追加すると、予約を更新する前に利用者の承認を求めることができます。

予約人数を変更するツールでは、変更案を作る処理と、承認された変更を反映する処理を分けます。

| 処理 | 役割 | 予約を2人から4人に変更する例 |
| --- | --- | --- |
| `preview` | 利用者に提示する変更案を作る | 予約は2人のまま、4人に変更すると合計が100ドルから200ドルになることを示す |
| `execute` | 利用者が承認した内容を反映する | 承認された条件で変更できることを確認し、予約を4人に更新する |

### 変更内容をプレビューする

1人50ドルで2人分の予約 B42 を例にします。アプリが特定した予約と利用者の権限を、型 `Context` のプロパティ `booking` と `permission` にそれぞれ指定します。

```ts id=approval-booking
const booking = { id: 'B42', guests: 2, total: 100, price: 50 }

type Context = {
  booking: typeof booking
  permission: 'none' | 'readonly' | 'readwrite'
}
```

<!-- text=approval-quote -->
まず、変更後の料金を計算する関数 `quote()` を用意します。戻り値には次の3つのプロパティを含めます。

<!-- text=approval-fields -->
| プロパティ | 役割 |
| --- | --- |
| `summary` | 確認画面に表示する変更案の概要 |
| `changes` | 利用者に提示する変更前後の人数と料金 |
| `revision` | 予約 ID と変更前後の人数と料金を組み合わせた文字列。同じ人数と料金の別の予約を区別できる |

```ts id=approval-quote
function quote(booking: Context['booking'], guests: number) {
  const total = guests * booking.price
  return {
    revision: JSON.stringify([booking.id, booking.guests, booking.total, guests, total]),
    summary: `今夜の予約 ${booking.id} を変更しますか？`,
    changes: {
      guests: { before: booking.guests, after: guests },
      total: { before: booking.total, after: total },
    },
  }
}
```

4人に変更した場合の見積もりを確認してみましょう。

```ts id=approval-inspect-quote
console.log(quote(booking, 4))
```

```json id=approval-quote-result
{
  "revision": "[\"B42\",2,100,4,200]",
  "summary": "今夜の予約 B42 を変更しますか？",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

<!-- text=approval-dialog -->
冒頭の確認画面に表示する質問はプロパティ `summary` から、人数と合計金額はプロパティ `changes` から取得します。

### 承認された変更を反映する

予約人数を変更する関数 `updateBooking` を定義します。コールバック `preview` を定義するときは、ツールを識別するプロパティ `id` も指定します。

```ts id=approval-update-booking
import { tool, type ToolContext } from '@agent-inside/core'
import { z } from 'zod'

export const updateBooking = tool({
  id: 'booking.update',
  description: '予約人数を変更する',
  enabled: (context: Context) => context.permission === 'readwrite',
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview: ({ guests }, { context }: ToolContext<Context>) => quote(context.booking, guests),
  execute({ guests }, { context, revision, actionId }) {
    if (!actionId || context.permission !== 'readwrite') {
      throw new Error('承認と変更権限が必要です')
    }
    const { booking } = context
    const current = quote(booking, guests)
    if (revision !== current.revision) {
      return { status: 'version_conflict' as const }
    }
    booking.guests = guests
    booking.total = current.changes.total.after
    return { status: 'completed' as const, text: `${guests}人で予約しました。合計は${booking.total}ドルです。` }
  },
})
```

利用者が承認すると、SDK はコールバック `preview` をもう一度呼び出し、プロパティ `revision` を変更案の作成時の値と照合します。その確認を終えた直後にも料金が変わる可能性があるため、コールバック `execute` でも保存直前に関数 `quote()` で条件を確認します。

| 確認のタイミング | 条件が変わっていた場合 |
| --- | --- |
| 承認時の `preview` | SDK が新しい変更案を返す。ステータスは再び `pending` になり、利用者に改めて承認を求める |
| 保存直前の `execute` | アプリが更新を中止して `{ status: 'version_conflict' }` を返す。SDK が呼び出し元に返すステータスは `not_executed` になる |

## 料金が変わったときの動作を確かめる

<!-- text=approval-test -->
利用者が新しい料金を承認するまで予約が変更されないことを、テストで確認します。

### 変更権限を確認する

利用者に閲覧権限しかない場合に、関数 `updateBooking` を直接呼び出してみましょう。

```ts id=approval-test-permissions
import assert from 'node:assert/strict'
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const reader: Context = { booking, permission: 'readonly' }
await assert.rejects(updateBooking({ guests: 4 }, { context: reader, storage }), /Access denied/)
assert.equal(booking.guests, 2)
```

権限が `readonly` なら例外 `Error: Access denied` が発生し、変更案は作成されず、予約も変わりません。

### 料金が変わったら再度確認する

次は変更権限を持つ利用者で、関数 `updateBooking` に4人と指定して呼び出します。ステータス `pending` は利用者の判断を待っている状態です。この時点では予約はまだ2人のままです。

```ts id=approval-propose
const context: Context = { booking, permission: 'readwrite' }
const initial = await updateBooking({ guests: 4 }, { context, storage })
assert.equal(initial.status, 'pending')
console.log(initial.changes) // 合計 100ドル → 200ドル

assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
```

ここで、利用者が200ドルの変更案を表示している間に、1人分の料金が50ドルから55ドルに変わったとします。画面に表示された変更案のプロパティ `actionId` を使って、承認ボタンを押したときの処理を試します。

```ts id=approval-reprice
booking.price = 55
const revised = await updateBooking({
  actionId: initial.actionId, action: 'approve', context, storage,
})
assert.equal(revised.status, 'pending')
assert.notEqual(revised.actionId, initial.actionId)
assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
console.log(revised.changes) // 合計 100ドル → 220ドル
```

ステータスは再び `pending` です。新しい変更案には別の ID が発行され、元の予約は更新されていません。

### 承認または拒否する

新しい料金を表示し、利用者が改めて承認したら、今度は `revised.actionId` を渡します。

```ts id=approval-approve
const result = await updateBooking({
  actionId: revised.actionId, action: 'approve', context, storage,
})
assert.equal(result.status, 'executed')
assert.equal(booking.guests, 4)
assert.equal(booking.total, 220)
```

拒否する場合は、最後の承認のコードを次のように置き換えて最初から実行します。

```ts id=approval-reject
const result = await updateBooking({
  actionId: revised.actionId, action: 'reject', context, storage,
})
assert.equal(result.status, 'rejected')
assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
```

ここまでの操作を順に追うと、画面に提示した金額と実際の予約金額がいつ変わるかが分かります。最後の2行は、220ドルの変更案に対して利用者が選べる2通りの結果です。

| 操作 | ステータス | 予約人数 | 予約の合計 | 提示中の合計 |
| --- | --- | ---: | ---: | ---: |
| 変更前 | — | 2人 | 100ドル | — |
| 4人への変更を依頼 | `pending` | 2人 | 100ドル | 200ドル |
| 値上げ後に200ドルの変更案を承認 | `pending` | 2人 | 100ドル | 220ドル |
| 220ドルの変更案を承認 | `executed` | 4人 | 220ドル | — |
| 220ドルの変更案を拒否 | `rejected` | 2人 | 100ドル | — |

## アプリから承認を求める

ここまで直接呼び出していた関数 `updateBooking` は、[既存のフォーム](#フォームで承認を求める)、[AI チャット](#チャットで承認を求める)、[MCP サーバー](#mcp-で承認を求める)からそのまま利用できます。

変更後の料金の計算と、承認された条件の確認はすでにツールに実装しました。ここからは、それぞれの画面で変更案を表示し、利用者の判断をツールに渡す方法を見ていきます。

各例は[関数 `updateBooking` の定義](#ツールの実行前に承認を求める)から個別に試せます。料金変更のテストで更新した値は引き継がず、1人50ドルで2人分、合計100ドルの予約から始めます。

### 確認ダイアログを作る

ステータスが `pending` のときは、対象の予約を確認できる画面に、変更案のプロパティ `summary` と `changes` を使って冒頭のダイアログを表示します。プロパティ `warnings` があれば警告も表示し、プロパティ `expiresAt` の値を日時に変換して有効期限を示します。

確認画面で使う ID と、ツール内で条件を照合する値には、次の違いがあります。

| プロパティ | 定義する場所または取得元 | 識別するもの |
| --- | --- | --- |
| `id` | 関数 `tool()` の定義 | ツール。この例では `booking.update` |
| `toolId` | 承認待ちの結果 | 変更案を作成したツール |
| `threadId` | 実行結果 | 予約変更の依頼から完了までの一連の操作 |
| `actionId` | 承認待ちの結果 | 利用者に提示する個々の変更案 |
| `revision` | コールバック `preview` の戻り値と、コールバック `execute` が受け取る引数 | 承認対象の予約と変更条件 |

変更案が差し替わると、同じスレッドでも `actionId` が変わります。プロパティ `revision` は画面に渡す承認待ちの結果には含まれません。

アプリは読み書きのたびに、認証済みの利用者と対象の予約を照合します。ダイアログを開く前にスレッド ID と表示する変更案の ID を利用者のセッションに保存します。閉じただけなら変更案は承認待ちのままです。

リクエストをまたぐ場合は、[永続ストレージ](storage.md#保存形式を選ぶ)を使い、リクエストごとに認証済みの利用者の権限と対象の予約からプロパティ `context` を作り直します。

### フォームで承認を求める

フォームの「変更内容を確認する」ボタンを押したら、入力した人数を変数 `guests` に取り出して関数 `updateBooking` に渡します。承認や拒否の際に関数 `updateBooking` に渡す引数は、サーバー側で組み立てます。モデルの出力やリクエスト本文をそのまま渡してはいけません。

```ts id=approval-form-offer
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const context: Context = { booking, permission: 'readwrite' }
const guests = 4

let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) {
  throw new Error('スレッドがありません')
}
```

送信時は利用者のセッションから保存した変更案 `offer` を読み出します。フォームに表示した変更案の ID を変数 `submittedActionId` に、利用者が選んだ承認または拒否を真偽値の変数 `approved` に格納します。再び承認待ちになったら、セッションの変更案とその ID を新しいものに差し替えてから、確認画面を更新します。

```ts id=approval-form-decision
if (offer.status === 'pending') {
  if (submittedActionId !== offer.actionId || typeof approved !== 'boolean') {
    throw new Error('現在の変更案を確認してください')
  }
  const decision = await updateBooking({
    actionId: offer.actionId, action: approved ? 'approve' : 'reject', context, storage,
  })
  if (decision.status === 'pending') {
    offer = decision
  }
  console.log(decision.status)
}
```

### チャットで承認を求める

チャットエージェントに、関数 `updateBooking` を登録します。コールバック `preview` を持つツールを登録するときは、関数 `createAgent()` のプロパティ `version` が必須です。

ここではツールの仕様を識別する値として `booking-v1` を指定します。SDK は承認時に、変更案を作成したときと同じ仕様のツールを使っているかを確認します。スレッドのバージョンは保存するたびに増え、プロパティ `revision` は見積もりの条件に応じて変わります。

```ts id=approval-chat-agent
import { createAgent, memoryStorage } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const storage = memoryStorage()
const context: Context = { booking, permission: 'readwrite' }
const agent = createAgent({
  model: openai('gpt-4.1'),
  tools: { updateBooking },
  version: 'booking-v1',
})
const chatResult = await agent.run('予約を4人に変更してください。', { context, storage })
```

変更案は判断する本人だけに表示します。「4人ならいくらですか？」という質問にも答えるには、関数 `updateBooking` と同じ料金計算を使う照会用のツールを別途登録します。

関数 `decide()` では、ステータスが `pending` の間、確認ダイアログを開く関数 `confirmBookingChange()` を呼び出します。承認なら `true`、拒否なら `false`、閉じただけなら `undefined` を返す関数をアプリ側で用意します。

```ts id=approval-chat-decide
import type { Result } from '@agent-inside/core'

type Pending = Extract<Result, { status: 'pending' }>

async function decide(
  result: Result,
  confirmBookingChange: (offer: Pending) => Promise<boolean | undefined>,
) {
  while (result.status === 'pending') {
    const approved = await confirmBookingChange(result)
    if (typeof approved !== 'boolean') {
      break
    }
    result = await agent.run({
      actionId: result.actionId,
      action: approved ? 'approve' : 'reject',
      context,
      storage,
    })
  }
  return result
}
```

関数 `decide()` に、メソッド `agent.run()` の実行結果と関数 `confirmBookingChange()` を渡します。

```ts id=approval-chat-result
const chatDecision = await decide(chatResult, confirmBookingChange)
if (chatDecision.status === 'executed') {
  console.log('予約を変更しました。')
}
```

再び `pending` が返ると、次のループで新しい変更案を表示します。ダイアログを閉じた場合は判断を送信せずにループを抜けます。

この例では同じプロセスで判断を待ちます。別のリクエストで判断を受け取る場合は、メソッド `agent.run()` に最新の権限を反映したプロパティ `context` を渡します。

### MCP で承認を求める

MCP サーバーが利用者に判断を求めるのは、1回のツール呼び出しにつき1回です。再承認が必要になったときに、新しい変更案をどこで受け取るかを比較してみましょう。

| 呼び出し方法 | 料金が変わっていた場合 |
| --- | --- |
| フォーム | 関数 `updateBooking` が返した新しい変更案で確認画面を更新する |
| チャット | メソッド `agent.run()` が返した新しい変更案で、関数 `decide()` がダイアログを再度開く |
| MCP | クライアントにはツールエラーが返る。ホストが元のスレッドから新しい変更案を取り出し、利用者に提示する |

MCP サーバーに関数 `updateBooking` を登録するときは、アプリ側で次の2つの関数を用意します。

- 関数 `storageFor` は認証済みの利用者と対象の予約に限定した保存先を返します。
- 関数 `approve` は変更案を本人に表示し、承認なら `true`、拒否なら `false` を返します。確認画面を閉じた場合は例外を投げて判断を中断します。MCP クライアントにはツールエラーが返り、変更案は承認待ちのまま残ります。

```ts id=approval-mcp-server
import { createMcpServer } from '@agent-inside/mcp'
import type { Result, ThreadStorage } from '@agent-inside/core'

type BookingOffer = Extract<Result, { status: 'pending' }> & {
  threadId: string
  context: Context
}

const version = 'booking-v1'

function createBookingServer(
  storageFor: (context: Context) => ThreadStorage,
  approve: (offer: BookingOffer) => Promise<boolean>,
) {
  return createMcpServer({
    name: 'restaurant',
    version,
    tools: { updateBooking },
    storage: storageFor,
    approve,
  })
}
```

<!-- text=approval-server -->
関数 `createBookingServer()` にこの2つの関数を渡します。リクエストを受け取るたびに利用者の権限と対象の予約を確認し、メソッド `server.handle()` のプロパティ `context` に指定します。

ホストは本人だけが操作できる画面で判断を受け取ります。ツールの引数や MCP クライアントの申告だけでは承認を確定できません。画面を開く前に、対象の利用者と予約にひも付けてツール ID、サーバーのバージョン、スレッド ID、変更案の ID を記録します。

#### 条件が変わったときに再承認を求める

料金が変わった場合、MCP クライアントにツールエラーが返った時点で、新しい変更案は元のスレッドに保存されています。ホストは `tools/call` を再送せず、メソッド `updateBooking.restore()` で最新の変更案を取り出します。

次の関数には、記録したスレッド ID、本人と予約を再確認して作った変数 `context`、保存先を選ぶ関数 `storageFor`、最新の変更案を表示する関数 `confirmOffer` を渡します。関数 `confirmOffer` は承認なら `true`、拒否なら `false`、画面を閉じただけなら `undefined` を返します。変数 `version` は元のサーバーと同じ値を使い、復元と判断の両方に渡します。

```ts id=approval-mcp-review
async function reviewBooking(
  threadId: string,
  context: Context,
  storageFor: (context: Context) => ThreadStorage,
  confirmOffer: (offer: BookingOffer) => Promise<boolean | undefined>,
) {
  const access = { context, storage: storageFor(context), version }
  const result = await updateBooking.restore(threadId, access)
  if (result?.status !== 'pending') {
    return result
  }

  const approved = await confirmOffer({ ...result, threadId, context })
  if (typeof approved !== 'boolean') {
    return result
  }
  return updateBooking({
    ...access,
    actionId: result.actionId,
    action: approved ? 'approve' : 'reject',
  })
}
```

関数 `confirmOffer` は新しい変更案の ID を記録してから、その内容を表示します。画面を閉じたら判断を送らずに終了します。判断を送ったあとに再び `pending` が返った場合は、新しい条件で本人に確認します。実行結果が確認できない場合は、[元の操作を調べます](#承認後に応答が届かなかった場合)。

## 承認待ちの変更案を管理する

ここからは、[フォームの例](#フォームで承認を求める)で4人への変更案を表示した直後に戻って考えます。

### 利用者が変更案を編集できるようにする

利用者が変更案を見て「やっぱり3人にしたい」と人数を修正したとします。フォームから変更後の人数を変数 `editedGuests` に読み取り、4人の変更案を拒否してから3人の変更案を作ります。

```ts id=approval-edit
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') {
    throw new Error('元のスレッドを復元してください')
  }
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) {
    throw new Error('スレッドがありません')
  }
}
```

新しい変更案ができたら、セッションに保存したスレッド ID と変更案の ID を差し替え、3人分の金額を表示します。元の変更案を拒否できたか分からない場合は、新しい依頼を送る前に元のスレッドを確認します。

### 承認待ちの変更案を復元する

利用者が判断する前にページを再読み込みした場合は、セッションに保存したスレッド ID をメソッド `updateBooking.restore()` に渡します。利用者が今もその予約を変更できることを確認し、元の予約に対応する保存先を使います。

```ts id=approval-restore
const pendingOffer = await updateBooking.restore(threadId, { context, storage })
if (pendingOffer?.status === 'pending') {
  console.log(pendingOffer.summary, pendingOffer.changes)
}
```

ステータスが `pending` なら、復元した変更案の ID で確認ダイアログを開き直します。

### 承認の有効期間を設定する

予約の見積もりを5分間だけ有効にしたい場合は、[変更案を作成するとき](#フォームで承認を求める)にプロパティ `approvalTimeoutMs` を指定します。

```diff id=approval-timeout
- let offer = await updateBooking({ guests }, { context, storage })
+ let offer = await updateBooking({ guests }, { context, storage, approvalTimeoutMs: 5 * 60 * 1000 })
```

既定の有効期間は15分です。

## 予約サービスに変更を保存する

ここまでは、変数 `booking` に保存した人数と合計金額を直接更新していました。実際の予約サービスでは、利用者が変更案を確認している間に、別の利用者が最後の空席を予約したり、店舗の担当者が料金を変更したりすることがあります。

### 権限と条件を確認する

例えば、利用者が4人で220ドルの変更案を承認しても、保存するときには2人分の席しか残っていないかもしれません。コールバック `preview` で確認した空席状況や料金は、データベースを更新する直前にも確認する必要があります。

関数 `quote()` が返すプロパティ `revision` に、予約 ID や人数、料金に加えて、空席状況や手数料など、承認の判断に影響する条件を含めます。コールバック `execute` では、予約や空席、料金の行をロックし、同じトランザクション内で変更権限と最新の条件を確認します。

4人分の席を確保できなくなった場合は、予約を変更せずに `{ status: 'version_conflict' }` を返します。アプリはステータス `not_executed` を受け取り、利用者に予約が変更されなかったことを伝えます。

「全額返金される場合だけキャンセルして」のように利用者が条件を指定した場合も、変更案を作るときと保存直前の両方で、その条件を満たしていることを確認します。

### 二重書き込みを防ぐ

利用者が承認ボタンを2回押しても、同じ変更案で予約を2回更新してはいけません。SDK は[スレッドのバージョンを照合](storage.md#同時更新による競合を防ぐ)して、コールバック `execute` を実行するリクエストを1つに絞ります。

予約サービス側でも、同じ変更案による更新を1回に限定します。例えば PostgreSQL では、認可範囲を表すカラム `scope_id` と変更案の ID を表すカラム `action_id` の組に一意制約を設けます。予約を更新するトランザクションの中で、まずこの組を登録します。

```sql
INSERT INTO booking_changes (scope_id, action_id, booking_id)
VALUES ($1, $2, $3)
ON CONFLICT (scope_id, action_id) DO NOTHING
RETURNING action_id;
```

初回は変更案の ID が返るので、予約の更新に進みます。同じ組がすでに登録されていると行は返りません。その場合は元の予約に対する実行結果を確認し、予約を再び更新せずに処理を終えます。

### レシートを保存する

予約サービスでは、どの変更案に基づいて、どの予約をどのように更新したかを記録します。この実行結果の記録をレシート（Receipt）と呼びます。

<!-- text=approval-receipt -->
利用者に表示する確認文は、コールバック `execute` が返すオブジェクトのプロパティ `text` に設定し、プロパティ `status` に `completed` を指定します。両方を出力スキーマに含めます。確認文は会話にも残るため、非公開の情報を含めないでください。

今回の例では、先ほど登録した行に「2人から4人に変更し、合計は220ドルで確定した」という結果を記録します。予約の更新とレシートの保存を一緒にコミットすれば、途中で失敗した場合も、変更案の ID の登録を含めてロールバックできます。

| 保存先 | 保存する情報 |
| --- | --- |
| SDK がインターフェース `ThreadStorage` を通じて使うストレージ | 会話の履歴、承認待ちの変更案、エージェントの実行状態と結果 |
| 予約サービスのデータベース | 実際の予約人数と料金、変更案の ID に対応するレシート |

SDK が[スレッドを保存する処理](storage.md#メッセージが増えない場合も保存する)と、予約サービスが予約とレシートを保存する処理は、別々のトランザクションで行います。

## 承認後に応答が届かなかった場合

承認ボタンを押した直後に通信が切れたとします。画面に完了メッセージが表示されていなくても、予約はすでに変更されているかもしれません。

フォームでは、変更を再送する前に、確認画面を開くときに保存したスレッド ID で元の操作を確認します。

```ts id=approval-recover
const saved = await updateBooking.restore(threadId, { context, storage })
console.log(saved?.status)
```

チャットではメソッド [`agent.restore()`](agent.md#会話を取り出す) を使います。MCP ではメソッド `updateBooking.restore()` に[元のサーバーのバージョンも渡します](#条件が変わったときに再承認を求める)。

| 復元したステータス | 意味 |
| --- | --- |
| `pending` | 最新の変更案が利用者の判断を待っている |
| `executed` | 予約の変更が確定した |
| `rejected` | 利用者が変更案を拒否した |
| `not_executed` | 予約が変更されなかったことを確認できた |
| `outcome_unknown` | 予約が変更されたかどうかを確認できない |

<!-- text=approval-expiry -->
変更案が期限切れになると、メソッド `updateBooking.restore()` が `null` を返すことがあります。実行結果が確認できない場合は、[元の操作を調べます](#結果が不明な操作を確認する)。

### 確定した変更を表示する

復元した変更案の ID が送信時の ID と一致することを確認し、予約サービスのレシートをもとに確定した人数と料金を表示します。最新の予約情報を読み込めなかった場合も、再試行するのは読み込みだけです。

### 結果が不明な操作を確認する

例えば、予約サービスが更新を完了した直後にサーバーが停止すると、SDK は実行結果をストレージに保存できません。スレッドには実行を開始した記録だけが残り、復元時のステータスは `outcome_unknown` になります。

確認画面を開く前に保存した変更案の ID で、予約サービスにレシートを問い合わせます。レシートがすぐに見つからなくても、処理がまだ進んでいる可能性があります。[元の操作の結果を確認](../reference/errors.md#実行結果が不明な場合)できるまで、同じ変更の再送は保留します。

## まとめ

<!-- text=approval-summary -->
関数 `updateBooking` にコールバック `preview` と `execute` を定義したことで、フォーム、AI チャット、MCP サーバーのどこから予約を変更しても、同じ方法で料金を計算し、承認された条件を確認できるようになりました。

[ストレージ](storage.md)に変更案と実行状態が残るので、アプリを閉じたあとも有効期限内なら最新の条件を確認してから判断できます。

実際の予約サービスでは、保存直前に承認された条件を確認し、変更案の ID ごとに更新を1回に限定します。応答が届かなかったときも、同じ ID でレシートを調べてから次の操作を判断できます。

- [プレビューのフィールドと承認時に指定するプロパティ](../reference/typescript-approval.md)

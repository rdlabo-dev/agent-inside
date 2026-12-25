# エージェント（TypeScript）

Agent Inside のチャットエージェントには、最初から[ハーネス](../concepts/agent-loop.md)が組み込まれています。

ハーネスとは、AI モデルがツールを利用しながら、与えられたタスクを完了するまでの一連の処理を制御する仕組みです。例えば、「今夜、4人で座れますか？」という問い合わせに対して、エージェントは次のように処理を進めます。

1. エージェントが利用者のメッセージと利用可能なツールの情報をモデルに渡します。
2. モデルが空席を照会する関数 `tables` を選び、引数 `{ guests: 4 }` を生成します。
3. エージェントは引数を検証し、提案された操作が利用者の依頼に合っているかを確認します。確認が済むと関数 `tables` を実行し、結果の `['19:00', '20:00']` をモデルに渡します。
4. モデルが実行結果をもとに「19時と20時に空席があります」と回答します。

さらに別のツールが必要な場合は、モデルへの問い合わせとツールの実行を繰り返します。この一連の処理をエージェントループと呼びます。

Agent Inside では、このエージェントループを自分で実装する必要はありません。関数 `createAgent()` にモデルと[空席を照会する関数 `tables`](README.md#ツールを定義する)を渡すだけで利用できます。

```ts id=agent-create-agent
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables },
})
```

<!-- text=agent-async -->
ここでは、関数 `createAgent()` に渡す各プロパティの役割と、エージェントの実行方法や会話の継続方法について解説します。

## エージェントの基本構成

<!-- text=agent-options -->
| プロパティ | 役割 | この例での使い方 |
| --- | --- | --- |
| `model` | ツールの呼び出しを提案し、結果をもとに回答を生成する | 関数 `openai()` が返すモデルを指定する |
| `tools` | エージェントが呼び出せるツールを登録する | 空席を照会する関数 `tables` を登録する |
| `reviewer` | モデルの提案が依頼に合っているか確認するモデルを指定する | 省略すると、ここでは回答を生成するモデルが確認も担当する |
| `version` | 保存済みの操作を再開するときに、ツールの仕様が一致するか確認する | 照会だけなので省略する。[予約変更](approval.md#チャットで承認を求める) を扱う場合は指定する |
| `logger` | モデルやツールの呼び出しを記録する | 必要に応じて[ログを有効にする](#呼び出しとトークン使用量を記録する) |

## エージェントを実行する

チャットでは、利用者がメッセージを送信するたびにメソッド `agent.run()` を呼び出します。前回の実行結果に含まれるプロパティ `threadId` を渡すと、それまでの会話を引き継げます。

例えば、4人で座れる時間を確認したあとで、参加者が2人増えたとします。

> 利用者　今夜、4人で座れますか？
>
> エージェント　19時と20時に空席があります。
>
> 利用者　6人なら？
>
> エージェント　6名様なら20時に空席があります。

このやり取りをコードで表すと、次のようになります。

```ts id=agent-conversation
const messages = ['今夜、4人で座れますか？', '6人なら？']

let threadId: string | undefined

for (const message of messages) {
  const reply = await agent.run(message, {
    storage,
    threadId,
  })
  threadId = reply.threadId

  if (reply.status === 'completed') {
    console.log(reply.output)
  }
}
```

一連の会話をスレッドと呼びます。初回は変数 `threadId` が `undefined` なので、新しいスレッドが作成されます。2回目は最初の回答で受け取ったスレッド ID を渡しているため、「6人なら？」という一言でも、今夜の空席についての質問だとモデルが判断できます。

この例では、利用者とのやり取りを `for` 文で表しています。実際のチャットでは、メッセージを受け取るたびにループ内の処理を実行します。

利用者がメッセージを送信してからエージェントが回答を返すまでの一連の処理を、ターン（Turn）と呼びます。この例では、1つのスレッドで2回のターンが実行され、それぞれのターンで冒頭のエージェントループが実行されます。

<!-- text=agent-run-options -->
| メソッド `agent.run()` に渡すプロパティ | この例で渡す値 |
| --- | --- |
| `storage` | 会話の保存先。2回の呼び出しで同じものを使う |
| `threadId` | 初回は `undefined`、2回目は最初の回答で受け取ったスレッド ID |

### エージェントループの進捗を確認する

冒頭で説明したエージェントループがどのように進むのかを確認してみましょう。メソッド `agent.run()` の呼び出しにコールバック `onProgress` を追加します。

```diff id=agent-progress
  const reply = await agent.run(message, {
    storage,
    threadId,
+   onProgress: stage => console.log(message, stage),
  })
```

質問文と処理の段階が一緒に表示されます。例えば「6人なら？」に対して、関数 `tables` を1回呼び出して回答できた場合の流れは次のとおりです。

| 処理の段階 | エージェントの処理 |
| --- | --- |
| `generate` | モデルに質問とツールの情報を渡し、次の操作を求める |
| `review` | 提案された操作が利用者の依頼に合っているか確認する |
| `read` | 関数 `tables` で空席を照会する |
| `generate` | 照会結果をモデルに渡して回答を求める |

最初の `generate` でモデルが提案するのは、関数 `tables` を引数 `{ guests: 6 }` で呼び出すことです。次の `generate` では、照会結果の `['20:00']` をもとに利用者への回答を生成します。

### 会話を取り出す

利用者がチャット画面を開き直したときに、これまでのやり取りを表示したい場合は、メソッド `agent.restore()` で[チャット履歴](../reference/typescript-storage.md#restore-の戻り値)を取得します。

```ts id=agent-restore
if (threadId) {
  const { history } = await agent.restore(threadId, { storage })
  for (const message of history) {
    const speaker = message.role === 'user' ? '利用者' : 'エージェント'
    console.log(speaker, message.content)
  }
}
```

プロパティ `history` には、4人と6人の空席を照会したときの2往復分のメッセージが古い順に入っています。チャット画面では、プロパティ `role` で利用者とエージェントの吹き出しを分け、プロパティ `content` の本文を表示できます。

メソッド `agent.restore()` はモデルやツールを呼び出しません。表示される空席情報は、質問した時点のものです。

会話を続けるだけなら、メソッド `agent.run()` に同じ保存先とスレッド ID を渡すと、履歴が自動で読み込まれます。

### 複数のツールを使い分ける

同じチャットで「予約 B42 は何人ですか？」にも答えられるようにします。ここでは、ログイン中の利用者 U1 が2人分の席を確保した予約 B42 を例に、本人の予約を照会する関数 `getBooking` を定義します。

予約 ID はモデルが質問から読み取ります。利用者 ID と権限はアプリが認証済みの利用者情報から取得し、プロパティ `context` でツールに渡します。

```ts id=agent-get-booking
import type { ToolContext } from '@agent-inside/core'

type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const context: Context = { userId: 'U1', permission: 'readonly' }

const getBooking = tool({
  description: '予約 ID から人数と合計金額（ドル）を取得する',
  enabled: (context: Context) =>
    context.permission === 'readonly' || context.permission === 'readwrite',
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute: ({ bookingId }, { context }: ToolContext<Context>) => {
    if (context.userId !== 'U1' || bookingId !== 'B42') {
      throw new Error('予約が見つかりません')
    }
    return { guests: 2, total: 100 }
  },
})
```

関数 `tables` と関数 `getBooking` を登録し、予約の人数を聞いてみましょう。

```ts id=agent-booking-agent
const bookingAgent = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables, getBooking },
})

const bookingReply = await bookingAgent.run('予約 B42 は何人ですか？', { context, storage })
if (bookingReply.status === 'completed') {
  console.log(bookingReply.output)
}
```

「予約 B42 は2人分です」と回答が返ります。このエージェントに先ほどの空席の質問も送ると、質問に応じてモデルが提案する関数と引数が変わります。

| 利用者の質問 | モデルが提案する関数 | 引数 |
| --- | --- | --- |
| 今夜、4人で座れますか？ | `tables` | `{ guests: 4 }` |
| 6人なら？ | `tables` | `{ guests: 6 }` |
| 予約 B42 は何人ですか？ | `getBooking` | `{ bookingId: 'B42' }` |

アプリ側で質問文を解析し、呼び出す関数を振り分ける必要はありません。

## エージェントの拡張

予約画面で選んだ「4人」を、空席照会にそのまま使うのか、質問に応じて人数を判断する材料にするのかで、値の渡し先が変わります。

<!-- text=agent-hints -->
| プロパティ | 役割 | 予約画面での例 |
| --- | --- | --- |
| [`context`](tools.md#2-プロパティ-context-を使ってアプリの情報を渡す) | アプリが確定した値をツールに渡す | 画面で確定した4人で空席を調べる |
| `instructions` | 判断のルールをモデルに伝える | 人数の増減は画面で選択中の人数を基準にする |
| `ephemeral` | エージェントが今回の質問を判断するための情報をモデルに渡す | 選択中の4人をもとに「あと2人増えたら？」の人数を求める |

### モデルに指示を与える

プロパティ `instructions` には、アプリがモデルに守ってほしいルールを文字列で指定します。人数が分からないときの対応を決めておきましょう。

```ts id=agent-instructions
const instructions = [
  '人数の増減は、予約画面で選択中の人数を基準にしてください。',
  '照会する人数が分からない場合は、利用者に尋ねてください。',
].join('\n')

const answer = await agent.run('今夜は何時に座れますか？', {
  storage,
  instructions,
})
if (answer.status === 'completed') {
  console.log(answer.output)
}
```

> 何名様でご利用ですか？

この例では質問に人数が含まれておらず、画面の選択内容もモデルに渡していないので、モデルは人数を尋ねます。

### アプリの情報をモデルに渡す

予約画面で4人を選んだ利用者が「今夜、あと2人増えたら何時に座れますか？」と尋ねたとします。モデルが照会人数を判断できるように、プロパティ `ephemeral` に現在の選択人数を渡します。

```ts id=agent-ephemeral
const selected = await agent.run('今夜、あと2人増えたら何時に座れますか？', {
  storage,
  instructions,
  ephemeral: { guests: 4 },
})
if (selected.status === 'completed') {
  console.log(selected.output)
}
```

> 6名様なら20時に空席があります。

モデルは画面で選択中の4人に2人を加え、関数 `tables` の引数として `{ guests: 6 }` を提案します。画面で選択中の人数は4人のままです。

一方、画面で確定した人数でのみ空席を照会したい場合は、人数をプロパティ `context` に含め、ツール内でその値を使います。

SDK は `context` の中身をモデルに直接渡しません。アプリが決定する値は `context` に、モデルが判断するための情報は `ephemeral` に渡します。

### アプリにある履歴から始める

例えば、既存のチャットで「今夜、4人で座れますか？」という質問に「19時と20時に空席があります」と回答したあと、次の質問から Agent Inside を使うとします。

まだスレッド ID がないので、最初のターンでプロパティ `prior` に過去の質問と回答をペアで渡します。

```ts id=agent-prior
const seeded = await agent.run('6人なら？', {
  storage,
  prior: [['今夜、4人で座れますか？', '19時と20時に空席があります。']],
})
if (seeded.status === 'completed') {
  console.log(seeded.output)
}
```

モデルは「6人なら？」を今夜の空席についての質問と解釈し、6人なら20時に座れると回答できます。

プロパティ `prior` に渡したやり取りは、最初のターンでだけ参照されます。新しいスレッドに保存されるのは「6人なら？」とその回答からです。以降はプロパティ `prior` を省き、引数 `threadId` に最初の実行結果の `seeded.threadId` を指定します。

### 画像や PDF を添付する

料理の写真をもとに、店のメニューから正式な料理名を探してみましょう。メソッド `agent.run()` を呼び出すときに、プロパティ `files` に写真とメニューの PDF をまとめて渡します。

アプリでファイルの形式とサイズを検証し、モデルとレビュアーの両方が [添付する形式に対応していること](../reference/typescript-inputs.md#送信前にファイルへの対応を確認する) を確認します。ここでは、JPEG のバイト列を型 `Uint8Array` の変数 `photoBytes` に、メニューを型 `File` の変数 `menuPdf` に用意しています。

```ts id=agent-attachments
const photo = { mediaType: 'image/jpeg', data: photoBytes }
const files = [photo, menuPdf]
const match = await agent.run('写真と一致するメニューはどれですか？', {
  storage,
  files,
})
if (match.status === 'completed') {
  console.log(match.output)
}
```

> 写真の料理は、メニューの「マルゲリータ」に該当します。

添付ファイル自体はスレッドに保存されません。同じ会話で写真をもう一度確認したい場合は、次の質問にもファイルを添付します。

### 型付きの回答を受け取る

料理名を画面の選択欄に入れるには、回答文から名前を切り出す手間がかかります。プロパティ `output` に料理名を含むスキーマを指定すると、回答から料理名を直接取り出せます。直前の呼び出しを次のように書き換えてみましょう。該当する料理がなければプロパティ `dishName` は `null` です。

```ts id=agent-structured-output
const dish = await agent.run('写真の料理はメニューのどれですか？ 該当しなければ名前に null を返してください。', {
  storage,
  files,
  output: z.strictObject({ dishName: z.string().nullable() }),
})
if (dish.status === 'completed') {
  console.log(dish.output.dishName ?? '該当なし')
}
```

一致すれば、例えば `マルゲリータ` と表示されます。プロパティ `output` は、画像や PDF を添付しない通常のテキストの質問にも使用できます。

## 用途に合わせてモデルを選ぶ

ここからは必要に応じて設定します。以下の例では、最初に作った空席照会のチャットを使います。接続先を変えたい場合はプロパティ `model` を、提案の確認を別のモデルに任せたい場合はプロパティ `reviewer` を指定します。

### プロバイダーを切り替える

関数 `tables` を登録したまま、モデルの接続先を変更します。Google の場合はパッケージ `@ai-sdk/google` をインストールし、環境変数 `GOOGLE_GENERATIVE_AI_API_KEY` を設定します。

```ts id=agent-provider
import { google } from '@ai-sdk/google'

const gemini = google('gemini-2.5-flash')
const alternate = createAgent({ model: gemini, tools: { tables } })
```

### 質問の難易度でモデルを切り替える

「今夜、4人で座れますか？」という照会と、予算や日程を考慮して会食の計画を立てる依頼では、必要な処理が異なります。プロパティ `model` に次の3階層を指定すると、エージェントが質問ごとにモデルを選びます。これをルーティングと呼びます。ここでは[複数のツールを使い分ける例](#複数のツールを使い分ける)の2つの関数を登録します。

```ts id=agent-routing
const routed = createAgent({
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
  tools: { tables, getBooking },
})

await routed.run('予約 B42 の人数に2人追加すると、今夜は何時に座れますか？', { context, storage })
```

質問を受け取ると、まず `routine` に指定したモデルが難易度を判定します。この例では `gpt-4.1-nano` が分類を担当します。分類に使うのは今回の質問文だけです。会話履歴や添付ファイル、ツールの情報は分類には使いません。

| 階層 | 想定する処理 | 質問の例 |
| --- | --- | --- |
| `routine` | 1つの情報を照会する | 今夜、4人で座れますか？ |
| `reasoning` | 複数の結果を比較したり、先の結果を次の照会に使ったりする | 予約 B42 の人数に2人追加すると、今夜は何時に座れますか？ |
| `advanced` | 複数の制約を組み合わせて計画を立てる | 参加者の希望と予算に合わせて、3日間の会食プランを考えてください。 |

例えば、2つ目の質問が `reasoning` に分類された場合、次のように処理が進みます。

1. `gpt-4.1-mini` が関数 `getBooking` を提案し、エージェントが予約 B42 の人数を照会します。
2. 予約が2人分だと分かると、同じモデルが関数 `tables` に `{ guests: 4 }` を渡すよう提案します。
3. 照会に成功すると、同じモデルが「4名様なら19時と20時に空席があります」と回答します。

提案の修正が必要になると、同じターンの途中でも上位のモデルに切り替わることがあります。[モデルの選択条件](../reference/typescript-models.md#モデルの選び方)は API リファレンスで確認できます。

次の質問では、同じスレッドでも改めて難易度を判定します。分類のために質問ごとにモデルの呼び出しが1回増え、その分も[トークンの予算](#トークンの予算を設定する)に含まれます。

### レビュアーを選ぶ

ルーティングを使う場合、回答を担当するモデルが切り替わっても、レビュアーは変わりません。上の例では `routine` の `gpt-4.1-nano` がレビューを担当します。関数 `createAgent()` のプロパティ `reviewer` を指定すると、その設定が優先されます。

<!-- text=agent-review -->
4人の依頼にモデルが6人を提案した場合、レビュアーは実行前に却下できます。OpenAI の提案を Google に確認させるには先ほど作成した Google のモデル `gemini` を使います。

```ts id=agent-reviewer
const reviewed = createAgent({
  model: openai('gpt-4.1'),
  reviewer: gemini,
  tools: { tables },
})
```

[プロバイダー、ルーティング、レビュー](../reference/typescript-models.md)

## エージェントの実行を管理する

空席を1回照会するだけでも、ツールの選択、提案のレビュー、回答の生成でモデルを複数回呼び出すことがあります。まず、1つの質問にどれだけのトークンを使っているかを確認しましょう。

### 呼び出しとトークン使用量を記録する

<!-- text=agent-logging -->
関数 `createAgent()` のプロパティ `logger` に `console` を指定すると、モデルやツールの呼び出しがコンソールに記録されます。

```ts id=agent-logger
const traced = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables },
  logger: console,
})
await traced.run('今夜、4人で座れますか？', { storage })
```

<!-- text=agent-log-record -->
例えば初回の生成で320トークン、レビューと2回目の生成を含むターン全体で790トークンを使った場合、ログから次の値を読み取れます。

```json
[{"event":"generate","tokens":320},{"event":"turn","operation":"run","totalTokens":790}]
```

プロパティ `tokens` はモデルの呼び出し1回分、プロパティ `totalTokens` は質問から回答までの合計です。

### トークンの予算を設定する

1つの質問に使うトークンの予算を4,000にするには、メソッド `agent.run()` を呼び出すときにプロパティ `tokenBudget` を指定します。

```ts id=agent-token-budget
const limited = await agent.run('今夜、4人で座れますか？', {
  storage,
  tokenBudget: 4000,
})
```

SDK は次にモデルを呼び出す前に使用量を確認します。例えば、すでに3,900トークン使った状態で次の呼び出しに200トークン使うと、合計は4,100になります。さらにモデルの呼び出しが必要な場合は、例外クラス `AgentError` のプロパティ `reason` が `limit`、プロパティ `limitReason` が `token_budget` となり、処理が停止します。

### タイムアウトを設定する

回答を15秒待っても空席を確認できなかった場合は、照会を中断して利用者に知らせます。

```ts id=agent-timeout
const timeout = AbortSignal.timeout(15_000)
try {
  const reply = await agent.run('今夜、4人で座れますか？', { storage, signal: timeout })
  if (reply.status === 'completed') {
    console.log(reply.output)
  }
} catch (error) {
  if (error !== timeout.reason) {
    throw error
  }
  console.warn('回答の待ち時間を超えました。')
}
```

<!-- text=agent-timeout -->
メソッド `AbortSignal.timeout()` に指定する時間の単位はミリ秒です。ツールから外部の API を呼び出す場合は、コールバック `execute` が受け取るプロパティ `signal` を関数 `fetch()` にも渡すと、その通信も中断できます。

### リクエストをキャンセルする

利用者が回答を待つのをやめたときに、実行中の空席照会をキャンセルできるようにします。

```ts id=agent-cancel
const controller = new AbortController()
const pending = agent.run('今夜、4人で座れますか？', {
  storage,
  signal: controller.signal,
})

// 利用者がキャンセルしたとき
controller.abort()

try {
  const reply = await pending
  if (reply.status === 'completed') {
    console.log(reply.output)
  }
} catch (error) {
  if (!controller.signal.aborted || error !== controller.signal.reason) {
    throw error
  }
  console.log('空席の照会を中断しました。')
}
```

<!-- text=agent-cancel -->
メソッド `controller.abort()` を呼ぶと、プロパティ `signal` を通じてエージェントに中断が通知されます。`await pending` では中断理由が例外として送出されます。

予約の変更など、すでに始まった書き込みはキャンセルしても続きます。再送する前に[元の操作を確認](approval.md#承認後に応答が届かなかった場合)してください。

[ブラウザにキャンセルボタンを追加する](../examples/http.md#キャンセルボタンを追加する)

### 停止したターンに対処する

例えば、最初の空席照会に失敗したまま「6人なら？」と送ると、前の質問を参照できないことがあります。[エージェントの実行例](#エージェントを実行する) の `for` 文を次のように書き換え、処理が停止したら次の質問を送る前に原因を確認します。

```ts id=agent-errors
import { AgentError } from '@agent-inside/core'

for (const message of messages) {
  try {
    const reply = await agent.run(message, { storage, threadId })
    threadId = reply.threadId

    if (reply.status === 'completed') {
      console.log(reply.output)
    }
  } catch (error) {
    if (!(error instanceof AgentError)) {
      throw error
    }

    if (error.reason === 'thread_conflict' && threadId) {
      const saved = await agent.restore(threadId, { storage })
      console.log(saved.history)
    } else if (error.reason === 'limit') {
      console.warn(error.limitReason)
    } else {
      throw error
    }
    break
  }
}
```

| 例外クラス `AgentError` のプロパティ `reason` | アプリでの対応 |
| --- | --- |
| `thread_conflict` | 最新の履歴を表示します。復元できない場合は利用者のアクセス権とスレッド ID を確認します。 |
| `limit` | プロパティ `limitReason` が `request_size` なら入力を短くし、`token_budget` なら予算を変える前に使用量を確認します。 |

どちらの場合も、同じ質問をそのまま自動で再送しないでください。

## まとめ

関数 `tables` を変更せずに、会話の履歴をもとに「6人なら？」という質問に答えられるようになりました。予約画面で4人を選択したまま「あと2人増えたら？」と聞いても、同じ6人分の空席を調べられます。

同じツールを使いながら、質問の難易度に応じてモデルを切り替えたり、実行時間やトークンの使用量を管理したりすることもできます。

サーバーの再起動後も会話を続ける方法については、[ストレージ](storage.md)を参照してください。

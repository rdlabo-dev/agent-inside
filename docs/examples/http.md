# ブラウザーからチャットを使う

認証付きの POST ルート1つで新しい質問、追加質問、承認または拒否、受け取れなかった応答の復元を扱います。複数のリクエストにまたがる会話にはスレッドのストレージを設定します。

- [TypeScript](../typescript/storage.md)
- [Python](../python/storage.md)

アプリで呼び出し元を認証し、CSRF 対策を行い、読み込み前にスレッドごとのアクセス権を確認します。`context` はサーバーで構築します。

## TypeScript

Hono のミドルウェアで認証した利用者の情報と、その利用者に限定した保存先を使います。変数 `agent` には空席照会のツールを登録したエージェントを用意します。予約変更も扱う場合は、[承認を求めるツールと契約バージョン](../typescript/approval.md#チャットで承認を求める)を同じエージェントに設定し、型 `Context` に対象の予約と利用者の権限を含めます。

```ts
app.post('/chat', c => {
  const context: Context = c.get('context')
  const storage = c.get('storage')
  return agent.handle(c.req.raw, { context, storage })
})
```

Workers ではパッケージの `workerd` 条件で Wasm の静的インポートが選ばれます。手動でバンドルする場合はこの条件を有効にし、インポートした `.wasm` をコンパイル済みモジュールとして含めます。

## Python

認証付きの ASGI HTTP ルートでリクエストと呼び出し元のコンテキストをエージェントに渡します。

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

JSON とストリーミング応答は [ASGI の例](../../test/app_http.py)を参照してください。

## リクエストを送る

ブラウザーから同じ `/chat` に JSON を送ります。関数 `send()` は通信に成功したら結果をそのまま返します。回答を表示するか、判断を求めるかは呼び出し側で決めます。アプリの CSRF 対策に応じてヘッダーを追加してください。

```js
class ChatHttpError extends Error {
  constructor(status) {
    super('チャットに失敗しました (' + status + ')')
    this.status = status
  }
}

async function send(body, signal) {
  const response = await fetch('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) {
    throw new ChatHttpError(response.status)
  }
  return response.json()
}
```

## 質問する

最初の質問ではスレッド ID を省きます。回答を受け取ったら、プロパティ `threadId` を現在の会話と一緒に保持します。

```js
const first = await send({ question: '今夜、4人で座れますか？' })
if (first.status === 'completed') {
  console.log(first.output) // 19時と20時に空席があります。
}
```

### 会話を続ける

追加の質問では同じ ID を送ります。新しい会話を始めるときは、もう一度 ID を省きます。

```js
if (first.status === 'completed' && first.threadId) {
  const next = await send({ question: '6人なら？', threadId: first.threadId })
  if (next.status === 'completed') {
    console.log(next.output) // 20時に空席があります。
  }
}
```

## 変更案を承認または拒否する

予約変更を依頼すると、ステータス `pending` と変更案が返ります。ここでは対象の予約を開いている画面で、ブラウザーの入力ダイアログを使って判断を受け取ります。「承認」「拒否」以外の入力やダイアログを閉じる操作では何も送信しません。

```js
function askDecision(offer) {
  const text = [
    offer.summary,
    JSON.stringify(offer.changes, null, 2),
    ...(offer.warnings ?? []),
    '有効期限 ' + new Date(offer.expiresAt).toLocaleString(),
    '「承認」または「拒否」と入力してください。',
  ].join('\n')
  const answer = window.prompt(text)
  if (answer === '承認') {
    return 'approve'
  }
  if (answer === '拒否') {
    return 'reject'
  }
}
```

判断を送るときは、画面に表示した変更案の ID を使います。料金が変わって再び `pending` が返ったら、新しい内容を表示してもう一度判断を求めます。

```js
async function review(reply) {
  while (reply.status === 'pending') {
    const action = askDecision(reply)
    if (!action) {
      return reply
    }
    const { threadId, actionId } = reply
    try {
      reply = await send({ actionId, action })
    } catch (error) {
      if (error instanceof ChatHttpError && error.status < 500) {
        throw error
      }
      return checkDecision(threadId, actionId)
    }
    if (reply.status === 'outcome_unknown') {
      return checkDecision(threadId, actionId)
    }
  }
  return reply
}
```

## 応答を受け取れなかった場合

HTTP 409 なら会話を開き直し、403 ならアクセス権を確認します。これらのエラーでは判断を再送しません。通信断やサーバーエラーで結果が分からない場合は、関数 `checkDecision()` が判断を送る前に控えたスレッド ID で元の操作を確認します。ページを閉じたあとも確認できるようにするには、スレッド ID と変更案の ID を本人のセッションに保存します。

```js
async function checkDecision(threadId, actionId) {
  const saved = await send({ threadId, restore: true })
  if (saved?.status === 'pending') {
    return saved
  }
  const finalStates = ['executed', 'rejected', 'not_executed']
  if (saved?.actionId === actionId && finalStates.includes(saved.status)) {
    return saved
  }
  throw new Error('予約サービスで元の操作の結果を確認してください。')
}
```

復元した変更案が承認待ちなら、画面に「変更案を開く」ボタンを表示します。本人が押したときだけ、復元した変更案を関数 `review()` に渡します。結果が不明なままの場合や別の変更案の結果だった場合は、判断を再送せずに元の変更案の ID で予約サービスの実行記録を確認します。

ここまでの関数を使って、予約の変更を依頼してみましょう。

```js
const offer = await send({ question: '予約を4人に変更してください' })
const result = await review(offer)
if (result.status === 'executed') {
  console.log('予約を変更しました。', result.output)
} else if (result.status === 'rejected' || result.status === 'not_executed') {
  console.log('予約は変更されませんでした。', result.output)
} else if (result.status === 'pending') {
  console.log('承認待ちです。', result.summary)
} else if (result.status === 'completed') {
  console.log(result.output)
}
```

予約の変更を確定できるのは `executed` のときだけです。入力ダイアログを閉じた場合、変更案は `pending` のまま残ります。

## キャンセルボタンを追加する

追加の質問を送る例を次のコードに置き換えます。質問ごとにクラス `AbortController` のインスタンスを作り、関数 `send()` の第2引数にプロパティ `signal` を渡します。

```html
<button type="button" id="cancel">キャンセル</button>
```

```js
const controller = new AbortController()
const cancel = document.querySelector('#cancel')
const abort = () => controller.abort()
cancel.addEventListener('click', abort)

try {
  if (first.status !== 'completed' || !first.threadId) {
    throw new Error('最初の回答とスレッド ID を確認してください。')
  }
  const followUp = await send({ question: '6人なら？', threadId: first.threadId }, controller.signal)
  if (followUp.status === 'completed') {
    console.log(followUp.output)
  }
} catch (error) {
  if (!controller.signal.aborted || error.name !== 'AbortError') {
    throw error
  }
  console.log('回答の受信を中止しました。')
} finally {
  cancel.removeEventListener('click', abort)
}
```

ブラウザーで受信を中止しても、サーバーですでに開始した書き込みは続きます。予約変更などの結果が分からない場合は、再送する前に[元の操作を確認](../reference/errors.md#実行結果が不明な場合)します。

[リクエスト、レスポンス、ストリーミング、制限](../reference/http.md)

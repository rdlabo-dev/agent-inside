# ブラウザーからチャットを使う

認証付きの POST ルート1つで新しい質問、追加質問、承認・拒否、受け取れなかった応答の復元を扱います。複数のリクエストにまたがる会話にはスレッドのストレージを設定します。

- [TypeScript](../typescript/storage.md)
- [Python](../python/storage.md)

アプリで呼び出し元を認証し、CSRF 対策を行い、読み込み前にスレッドごとのアクセス権を確認します。`context` はサーバーで構築します。

## TypeScript

Hono のミドルウェアで認証した利用者の情報と、その利用者に限定した保存先を使います。ここでは[ツールで定義した型 `Context`](../typescript/tools.md#2-プロパティ-context-を使ってアプリの情報を渡す) を指定します。

```ts
app.post('/chat', c => {
  const context: Context = c.get('context')
  const storage = c.get('storage')
  return agent.handle(c.req.raw, { context, storage })
})
```

JSON 応答では、Fetch リクエストを中止すると、実行の前や途中でシグナルの理由とともに Promise が拒否されることがあります。書き込みを再試行する前に保留中のアクションを復元します。

Workers ではパッケージの `workerd` 条件で Wasm の静的インポートが選ばれます。手動でバンドルする場合はこの条件を有効にし、インポートした `.wasm` をコンパイル済みモジュールとして含めます。

## Python

認証付きの ASGI HTTP ルートでリクエストと呼び出し元のコンテキストをエージェントに渡します。

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

JSON とストリーミング応答は [ASGI の例](../../test/app_http.py)を参照してください。

## 質問する

ブラウザーから2つの質問を同じ認証付きルートに送ります。必要に応じてアプリの CSRF ヘッダーを付けます。このクライアントはストレージ付きの照会専用チャットを扱います。

```js
async function ask(question, threadId, signal) {
  const response = await fetch('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, threadId }),
    signal,
  })
  if (response.status === 409) {
    throw new Error('会話を開き直してください')
  }
  if (!response.ok) {
    throw new Error(`チャットに失敗しました (${response.status})`)
  }
  const reply = await response.json()
  if (reply.status !== 'completed' || !reply.threadId) {
    throw new Error('保存済みの回答が必要です')
  }
  return reply
}

const first = await ask('今夜、4人で座れますか？')
console.log(first.output) // 19:00 と 20:00
const next = await ask('6人なら？', first.threadId)
console.log(next.output) // 20:00
```

返されたスレッド ID は選択中の会話と一緒に保持し、新しい会話を始めたら消去します。アクションを追加した場合は回答を表示する前に[承認待ちの変更案を処理](../reference/http.md#承認待ち)します。

## キャンセルボタンを追加する

質問を送るたびにクラス `AbortController` のインスタンスを作り、先ほどの関数 `ask` の第3引数にプロパティ `signal` を渡します。画面に次のボタンを配置し、先ほどの例で2回目の質問を送る `const next = ...` 以降を下のコードに置き換えます。

```html
<button type="button" id="cancel">キャンセル</button>
```

```js
const controller = new AbortController()
const cancel = document.querySelector('#cancel')
const abort = () => controller.abort()
cancel.addEventListener('click', abort)

try {
  const reply = await ask('6人なら？', first.threadId, controller.signal)
  console.log(reply.output)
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

# Chat from the browser

Use one authenticated POST route to ask a question, follow up, approve or reject a proposal, and recover a missed response. Configure thread storage to keep the conversation across requests.

- [TypeScript](../typescript/storage.md)
- [Python](../python/storage.md)

Authenticate the caller, protect the route against CSRF, and check access to each thread before loading it. Build `context` on the server.

## TypeScript

Use the user identity verified by Hono middleware and storage scoped to that user. Set up `agent` with the availability tool. To support booking changes, configure the same agent with [a tool that requires approval and a contract version](../typescript/approval.md#request-approval-in-chat). Include the booking and the user's permissions in the `Context` type.

```ts
app.post('/chat', c => {
  const context: Context = c.get('context')
  const storage = c.get('storage')
  return agent.handle(c.req.raw, { context, storage })
})
```

On Workers, the package's `workerd` condition selects a static Wasm import. If you bundle manually, enable this condition and include the imported `.wasm` file as a compiled module.

## Python

Pass the request and the caller's context to the agent from an authenticated ASGI HTTP route.

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

See the [ASGI example](../../test/app_http.py) for JSON and streaming responses.

## Send a request

Send JSON from the browser to the same `/chat` route. On a successful HTTP request, `send()` returns the result unchanged. The caller decides whether to display an answer or ask for a decision. Add any headers your app uses for CSRF protection.

```js
class ChatHttpError extends Error {
  constructor(status) {
    super('Chat request failed (' + status + ')')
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

## Ask a question

By default, omit the thread ID on the first question. To [recover a missing first reply](../reference/http.md#requests), generate and store a UUID before sending it as `newThreadId`. When you receive the answer, store `threadId` with the current conversation.

```js
const first = await send({ question: 'Can you seat four tonight?' })
if (first.status === 'completed') {
  console.log(first.output) // We have tables at 19:00 and 20:00.
}
```

### Continue the conversation

Send the same ID with each follow-up question. Omit it again to start a new conversation.

```js
if (first.status === 'completed' && first.threadId) {
  const next = await send({ question: 'What about six?', threadId: first.threadId })
  if (next.status === 'completed') {
    console.log(next.output) // We have a table at 20:00.
  }
}
```

## Approve or reject a proposal

A request to change a booking returns a proposal with status `pending`. On the page showing the booking, use a browser prompt to collect the user's decision. If the user closes the prompt or enters anything other than “approve” or “reject”, the browser sends nothing.

```js
function askDecision(offer) {
  const text = [
    offer.summary,
    JSON.stringify(offer.changes, null, 2),
    ...(offer.warnings ?? []),
    'Expires at ' + new Date(offer.expiresAt).toLocaleString(),
    'Type "approve" or "reject".',
  ].join('\n')
  const answer = window.prompt(text)
  if (answer === 'approve') {
    return 'approve'
  }
  if (answer === 'reject') {
    return 'reject'
  }
}
```

Send the ID of the proposal the user saw. If the price changes and the response is `pending` again, show the updated proposal and ask for a new decision.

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

## Recover a missed response

Reopen the conversation after HTTP 409 and check permissions after HTTP 403. Do not resend the decision in either case. If a dropped connection or server error leaves the outcome unclear, `checkDecision()` checks the original operation using the thread ID captured before sending the decision. Store the thread ID and proposal ID in the user's session to support recovery after the page closes.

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
  throw new Error('Check the original operation with the booking service.')
}
```

If the restored proposal is pending, show an “Open proposal” button. Pass the proposal to `review()` only when the user selects it. If the outcome is still unknown or the result belongs to another proposal, look up the receipt in the booking service using the original proposal ID. Do not resend the decision.

Use these functions to request a booking change.

```js
const offer = await send({ question: 'Change my booking to four guests.' })
const result = await review(offer)
if (result.status === 'executed') {
  console.log('Booking updated.', result.output)
} else if (result.status === 'rejected' || result.status === 'not_executed') {
  console.log('Booking unchanged.', result.output)
} else if (result.status === 'pending') {
  console.log('Waiting for approval.', result.summary)
} else if (result.status === 'completed') {
  console.log(result.output)
}
```

Only `executed` confirms that the booking changed. Closing the prompt leaves the proposal `pending`.

## Add a cancel button

Replace the follow-up example with the code below. Create an `AbortController` for each question and pass its `signal` as the second argument to `send()`.

```html
<button type="button" id="cancel">Cancel</button>
```

```js
const controller = new AbortController()
const cancel = document.querySelector('#cancel')
const abort = () => controller.abort()
cancel.addEventListener('click', abort)

try {
  if (first.status !== 'completed' || !first.threadId) {
    throw new Error('Check the first answer and thread ID.')
  }
  const followUp = await send({ question: 'What about six?', threadId: first.threadId }, controller.signal)
  if (followUp.status === 'completed') {
    console.log(followUp.output)
  }
} catch (error) {
  if (!controller.signal.aborted || error.name !== 'AbortError') {
    throw error
  }
  console.log('Stopped waiting for the answer.')
} finally {
  cancel.removeEventListener('click', abort)
}
```

A write that has already started on the server continues even if the browser stops listening. If the outcome of a booking change or another write is unclear, [check the original operation](../reference/errors.md#when-the-outcome-is-unknown) before retrying.

[Requests, responses, streaming, and limits](../reference/http.md)

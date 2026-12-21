import assert from 'node:assert/strict'
import { createAgent, tool } from '@agent-inside/core'
import { z } from 'zod'

let n = 4,
  writes = []
const rows = new Map()
const storage = {
  withLock: (_, work) => work(),
  load: key => rows.get(key),
  save: (key, value) => {
    rows.set(key, value)
    if (JSON.parse(value).action?.state === 'claimed') n = 5
  },
}
const change = tool({
  description: 'Reserve seats',
  inputSchema: z.object({ guests: z.int().default(() => n) }),
  outputSchema: z.number(),
  preview: ({ guests }) => ({ revision: '1', summary: 'Seats?', changes: { guests } }),
  execute: ({ guests }) => {
    writes.push(guests)
    return guests
  },
  reply: guests => 'Reserved ' + guests,
  reconcile: () => 'completed',
})
const model = {
  async doGenerate({ tools }) {
    return {
      content: tools
        ? [{ type: 'tool-call', toolName: 'change', input: '{}' }]
        : [{ type: 'text', text: 'accept' }],
    }
  },
}
const options = { model, tools: { change }, storage, version: '1' }
const agent = createAgent(options)
const thread = agent.thread()
const { interrupt } = await thread.run('Reserve four')
assert.equal(interrupt.changes.guests, 4)
const decision = { interruptId: interrupt.interruptId, approved: true }
await thread.resume(decision)
assert.deepEqual(writes, [4])
const reopened = agent.thread({ id: thread.id })
assert.equal((await reopened.restore()).actionStatus, 'completed')
assert.equal((await reopened.restore()).actionStatus, 'completed')
assert.equal(
  (
    await createAgent({ ...options, version: '2' })
      .thread({ id: thread.id })
      .restore()
  ).finishReason,
  'thread_conflict',
)
assert.deepEqual(writes, [4])

// Only a trusted application can supply context or a budget.
async function post(body, controls = {}, stream = false, target = agent) {
  return target.handle(
    new Request('https://booking.example/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(body),
    }),
    controls,
  )
}
assert.equal((await post({ question: 'change', context: { allowed: true } })).status, 400)
assert.equal((await post({ question: 'change' }, { tokenBudget: 0 })).status, 429)
assert.equal((await post({ question: 'x'.repeat(17000) })).status, 429)
assert.equal((await post({ question: 'x'.repeat(66000) })).status, 413)
const offer = await (await post({ question: 'Reserve five' })).json()
const id = offer.threadId
const resume = { threadId: id, interruptId: offer.interrupt.interruptId, approved: true }
const restored = await (await post({ threadId: id, restore: true })).json()
assert.deepEqual(restored.interrupt, offer.interrupt)
assert.equal((await (await post(resume)).json()).text, 'Reserved 5')
assert.equal((await (await post({ threadId: id, restore: true })).json()).text, 'Reserved 5')
assert.equal((await post({ ...resume, approved: false })).status, 409)
assert.deepEqual(writes, [4, 5])
const stream = await post({ question: 'Reserve four' }, {}, true)
assert.match(await stream.text(), /event: progress.*generate.*review.*event: result.*interrupted/s)
const gate = Promise.withResolvers()
const waiting = createAgent({
  model: {
    doGenerate({ abortSignal }) {
      return new Promise((_, reject) =>
        abortSignal.addEventListener('abort', () => {
          gate.resolve()
          reject(abortSignal.reason)
        }),
      )
    },
  },
})
const response = await post({ question: 'Wait' }, {}, true, waiting)
const reader = response.body.getReader()
await reader.read()
await reader.cancel()
await gate.promise

const script = ['Changed to four.', 'intent', 'How many guests?', 'accept']
const guarded = createAgent({
  ...options,
  model: {
    async doGenerate() {
      return {
        content: [{ type: 'text', text: script.shift() }],
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
      }
    },
  },
})
const answer = await guarded.run('What would four cost?')
assert.equal(answer.text, 'How many guests?')
assert.equal(answer.totalTokens, 12)
assert.deepEqual(writes, [4, 5])

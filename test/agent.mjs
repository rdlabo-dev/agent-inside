import assert from 'node:assert/strict'
import { MockLanguageModelV4 } from 'ai/test'
import { createAgent } from '@agent-inside/core'
import { tables, booking, calls } from './tools.ts'
import cases from './cases.json' with { type: 'json' }

for (const { question, steps, text, stop, allowed = true, calls: expected } of cases) {
  calls.length = 0
  const context = { allowed }
  const model = new MockLanguageModelV4({
    modelId: 'offline',
    async doGenerate({ prompt, tools }) {
      let step = steps.shift()
      assert.ok(step)
      assert.equal(prompt[1].content[0].text, question)
      assert.ok(!JSON.stringify(prompt).includes('privateNote'))
      if (tools) {
        assert.equal(
          tools.some((t) => t.name === 'booking'),
          context.allowed,
        )
        const def = tools.find((t) => t.name === 'tables')
        assert.ok(def.description.includes('totalJPY'))
        assert.ok(def.inputSchema.properties.guests)
      } else {
        assert.ok(JSON.parse(prompt.at(-1).content[0].text).proposal.name)
        if (step === 'revoke') {
          context.allowed = false
          step = 'accept'
        }
      }
      if (step === '$result') {
        const result = prompt.at(-1).content[0].output.value
        step = String(result.totalJPY ?? result[0])
      }
      const part = Array.isArray(step)
        ? { type: 'tool-call', toolCallId: 't', toolName: step[0], input: JSON.stringify(step[1]) }
        : { type: 'text', text: step }
      return {
        content: [part],
        finishReason: { unified: Array.isArray(step) ? 'tool-calls' : 'stop' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      }
    },
  })
  const run = createAgent({ model, tools: { tables, booking } }).run(question, { context })
  if (stop === 'denied') await assert.rejects(run, /Access denied/)
  else assert.deepEqual(await run, { finishReason: stop ?? 'completed', text: text ?? null })
  assert.deepEqual(calls, expected)
  assert.equal(steps.length, 0)
}
console.log('TypeScript', cases.length, 'shared cases passed')

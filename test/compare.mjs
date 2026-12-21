// Optional second checkout for the main baseline. Never imported by the SDK.
import { generateText, stepCountIs } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import * as next from '@agent-inside/core'

const baseline =
  process.argv[2] &&
  (await import(pathToFileURL(resolve(process.argv[2], 'sdk/typescript/core/dist/index.js'))))
const question = 'How many red bottles are in stock?'
for (const wrong of [false, true]) {
  for (const [name, sdk] of [
    ['native', null],
    ['main', baseline],
    ['next', next],
  ]) {
    if (name === 'main' && !sdk) continue
    let step = 0,
      reviews = 0,
      generations = 0,
      classify = 0
    const reads = []
    const stock = {
      description: 'Check stock',
      inputSchema: z.object({ sku: z.string() }),
      outputSchema: z.object({ count: z.int() }),
      execute({ sku }) {
        reads.push(sku)
        return { count: sku === 'red' ? 12 : 8 }
      },
    }
    const verdict = () => (!reviews++ && wrong ? 'arguments' : 'accept')
    const model = new MockLanguageModelV4({
      modelId: 'fixture',
      async doGenerate({ tools }) {
        let part
        if (name === 'next' && !tools) part = { type: 'text', text: verdict() }
        else {
          generations++
          const sku = wrong && step === 0 ? 'blue' : 'red'
          part =
            step++ < (wrong ? 2 : 1)
              ? {
                  type: 'tool-call',
                  toolCallId: String(step),
                  toolName: 'stock',
                  input: JSON.stringify({ sku }),
                }
              : { type: 'text', text: '12 red bottles in stock.' }
        }
        return {
          content: [part],
          usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
          warnings: [],
          finishReason: { unified: part.type === 'text' ? 'stop' : 'tool-calls' },
        }
      },
    })
    function choice(choice) {
      return { type: 'choice', choice, confidence: 1 }
    }
    const legacy = {
      model: { routine: model, reasoning: model, advanced: model },
      async decide({ questions }) {
        if (questions.difficulty) {
          classify++
          return { tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } }
        }
        return { tokens: 1, answers: { review: choice(verdict()) } }
      },
    }
    const result = sdk
      ? await sdk
          .createAgent({ ...(name === 'main' ? legacy : { model }), tools: { stock: sdk.tool(stock) } })
          .run(question)
      : await generateText({ model, tools: { stock }, prompt: question, stopWhen: stepCountIs(4) })
    console.log({ name, wrong, reads, generations, reviews, classify, answer: result.text })
    assert.equal(result.text, '12 red bottles in stock.')
    assert.deepEqual(reads, !sdk && wrong ? ['blue', 'red'] : ['red'])
  }
}

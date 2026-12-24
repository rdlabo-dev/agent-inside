# Switch models · TypeScript

<a id="connect-a-model"></a>

## Try a smaller model

Try a smaller model with the same `tables` lookup. Replace the agent setup in [Quick Start](README.md#2-use-the-tool-in-chat).

```ts
const model = openai('gpt-4.1-mini')
const agent = createAgent({ model, tools: { tables } })
```

Ask for four seats again. The reply can sound different, but the available times should still be 19:00 and 20:00. Choose a model that supports tool calls. Hosted requests may incur charges.

[Connect another provider](../reference/typescript-models.md#swap-the-connection)

## Route questions by difficulty

Pass a single model to skip difficulty classification. If you want to reserve a more capable model for harder questions, pass all three tiers together. The same agent can answer a simple lookup and then handle a complex follow-up.

```ts
const routedAgent = createAgent({
  tools: { tables },
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
})
const plan = await routedAgent.run('Plan three dinners for six guests on a $300 budget.', { storage })
if (plan.status === 'completed') console.log(plan.output)
```

## Choose a reviewer

For “Which times are available for four tonight?”, `model` proposes a `tables` lookup. The reviewer checks that the proposed guest count matches the request. After the lookup, `model` writes the reply. The reviewer never selects a tier.

The app supplies a `tables` lookup that returns 19:00 and 20:00 for four guests. The Google reviewer uses `@ai-sdk/google` and `GOOGLE_GENERATIVE_AI_API_KEY`.

```ts
import { google } from '@ai-sdk/google'

const reviewer = google('gemini-2.5-flash')
const reviewed = createAgent({ model: openai('gpt-4.1'), reviewer, tools: { tables } })
const result = await reviewed.run('Which times are available for four tonight?', { storage })
if (result.status === 'completed') console.log(result.output)
```

Here the OpenAI model proposes the lookup and Google reviews it. If accepted, `tables` supplies both times and the OpenAI model writes the reply.

[Provider options, routing and review](../reference/typescript-models.md)

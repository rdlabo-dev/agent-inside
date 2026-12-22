// Only the official simulator owns tools. Never attach app handlers to this adapter.
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { openai } from '@ai-sdk/openai';
import { generateText, jsonSchema, stepCountIs } from 'ai';
import { z } from 'zod';

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function receive() {
  const { value, done } = await lines.next();
  return done ? null : JSON.parse(value);
}
const { policy, opening, model: id, settings, tools: definitions } = await receive();
const target = process.env.INSIDE_TAU_TARGET;
const sdk =
  target === 'vercel-ai-sdk'
    ? null
    : await import(target === 'main' ? '../dist/main/sdk/typescript/core/dist/index.js' : '@agent-inside/core');
if (!process.env.INSIDE_TAU_OUTPUT && process.env.OPENAI_API_KEY !== 'offline')
  throw Error('Use the benchmark launcher');
const base = openai.chat(id);
let usage;
function send(value) {
  console.log(JSON.stringify({ ...value, usage }));
  usage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
}
const model = Object.create(base, {
  doGenerate: {
    async value(options) {
      const [system, ...rest] = options.prompt;
      const prompt = [
        system,
        ...opening.map(({ role, content }) => ({ role, content: [{ type: 'text', text: content }] })),
        ...rest,
      ];
      const result = await base.doGenerate({
        ...options,
        prompt,
        providerOptions: {
          openai: {
            reasoningEffort: settings.reasoning_effort,
            parallelToolCalls: options.tools?.length ? false : undefined,
          },
        },
      });
      const { inputTokens, outputTokens } = result.usage;
      if (inputTokens.total == null || outputTokens.total == null) usage = null;
      if (usage) {
        usage.prompt_tokens += inputTokens.total;
        usage.completion_tokens += outputTokens.total;
        usage.cached_tokens += inputTokens.cacheRead ?? 0;
      }
      // Flush known usage before a later request (e.g. review) can fail.
      console.log(JSON.stringify({ progress: usage }));
      return result;
    },
  },
});

// Preserve the official input schema verbatim. The runner validates calls and returns observations.
const tools = Object.fromEntries(
  definitions.map(({ name, description, parameters }) => {
    async function execute(args) {
      const id = randomUUID();
      send({ call: { id, name, arguments: args } });
      const reply = await receive();
      if (reply?.id !== id) throw Error('Unexpected tool response');
      return reply.error ? { error: reply.result } : reply.result;
    }
    const schema = z.fromJSONSchema(parameters);
    const validate = value => {
      const parsed = schema.safeParse(value);
      return parsed.success ? { success: true, value: parsed.data } : parsed;
    };
    if (!sdk) return [name, { description, inputSchema: jsonSchema(parameters, { validate }), execute }];
    const inputSchema = {
      '~standard': {
        version: 1,
        vendor: 'tau2',
        jsonSchema: { input: () => parameters },
        validate: schema['~standard'].validate,
      },
    };
    return [name, sdk.tool({ description, inputSchema, outputSchema: z.json(), execute })];
  }),
);
// Simulator RPCs never run application handlers, so no host action or answer check is present.
const reviewer = target === 'without-tool' ? async () => ({ choice: 'accept', tokens: 0 }) : model;
const thread = sdk?.createAgent({ model, tools, reviewer }).thread();
const messages = [];
for (let input; (input = await receive());) {
  usage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
  if (thread) {
    const result = await thread.run(input.question, { instructions: policy });
    if (!result.text?.trim()) {
      send({ failure: result.finishReason });
      break;
    }
    send({ text: result.text });
  } else {
    messages.push({ role: 'user', content: input.question });
    const result = await generateText({
      model,
      tools,
      messages,
      system: policy,
      stopWhen: stepCountIs(5),
      maxRetries: 0,
    });
    messages.push(...result.response.messages);
    if (!result.text?.trim()) {
      send({ failure: result.finishReason });
      break;
    }
    send({ text: result.text });
  }
}

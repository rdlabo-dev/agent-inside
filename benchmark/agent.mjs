// Only the official simulator owns tools. Never attach app handlers to this adapter.
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { createOpenAI, openai } from '@ai-sdk/openai';
import { generateText, jsonSchema, stepCountIs } from 'ai';
import { z } from 'zod';

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function receive() {
  const { value, done } = await lines.next();
  return done ? null : JSON.parse(value);
}
const { policy, opening, model: id, settings, tools: definitions, reads = [] } = await receive();
const target = process.env.INSIDE_TAU_TARGET;
const sdk =
  target === 'vercel-ai-sdk' || target === 'openai-agents'
    ? null
    : await import(target === 'main' ? '../dist/main/sdk/typescript/core/dist/index.js' : '@agent-inside/core');
if (!process.env.INSIDE_TAU_OUTPUT && process.env.OPENAI_API_KEY !== 'offline')
  throw Error('Use the benchmark launcher');
const chatgpt = Boolean(process.env.INSIDE_TAU_BASE);
const base = chatgpt
  ? createOpenAI({ baseURL: process.env.INSIDE_TAU_BASE, apiKey: process.env.OPENAI_API_KEY }).responses(id)
  : openai.chat(id);
let usage;
function send(value) {
  console.log(JSON.stringify({ ...value, usage }));
  usage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
}
function record(input, output, cached) {
  if (input == null || output == null) usage = null;
  if (usage) {
    usage.prompt_tokens += input;
    usage.completion_tokens += output;
    usage.cached_tokens += cached ?? 0;
  }
  // Flush known usage before a later request (e.g. review) can fail.
  console.log(JSON.stringify({ progress: usage }));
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
        ...(settings.seed !== undefined && { seed: settings.seed }),
        prompt,
        providerOptions: {
          openai: {
            ...(chatgpt && { store: false }),
            reasoningEffort: settings.reasoning_effort,
            parallelToolCalls: options.tools?.length ? settings.parallel_tool_calls : undefined,
          },
        },
      });
      const { inputTokens, outputTokens } = result.usage;
      record(inputTokens.total, outputTokens.total, inputTokens.cacheRead);
      return result;
    },
  },
});

// One simulator process per trial. Keep whole past observations, never intercept a requested lookup.
const observations = new Map();
function remember(name, args, reply) {
  if (reply.error || !reads.includes(name)) return observations.clear();
  const key = JSON.stringify([name, args]);
  observations.delete(key);
  observations.set(key, { name, args, result: reply.result });
  while (Buffer.byteLength(JSON.stringify([...observations.values()])) > 12 * 1024)
    observations.delete(observations.keys().next().value);
}

// Preserve the official input schema verbatim. The runner validates calls and returns observations.
const tools = Object.fromEntries(
  definitions.map(({ name, description, parameters }) => {
    async function execute(args) {
      const id = randomUUID();
      send({ call: { id, name, arguments: args } });
      const reply = await receive();
      if (reply?.id !== id) throw Error('Unexpected tool response');
      if (reads.length) remember(name, args, reply);
      return reply.error ? { error: reply.result } : reply.result;
    }
    if (target === 'openai-agents') return [name, { name, description, parameters, execute }];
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
const routed = target === 'router-agent';
const reviewer = target === 'without-tool' ? async () => ({ choice: 'accept', tokens: 0 }) : model;
let failure;
function recordStop(entry) {
  if (entry.event === 'turn' && entry.finishReason) failure = entry.finishReason;
}
const thread = sdk?.createAgent({
  model: routed ? { routine: model, reasoning: model, advanced: model } : model,
  tools,
  reviewer: routed || target === 'agent-only' ? false : reviewer,
  logger: { warn: recordStop, error: recordStop },
});
let threadId;
const storage = sdk?.memoryStorage();
const agents =
  target === 'openai-agents'
    ? (await import('./openai.mjs')).openaiAgents({
        id,
        policy,
        opening,
        settings,
        tools: Object.values(tools),
        baseURL: process.env.INSIDE_TAU_BASE,
        record,
      })
    : null;
const messages = [];
for (let input; (input = await receive());) {
  usage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
  if (agents) {
    const result = await agents(input.question);
    send(result);
    if (result.failure) break;
  } else if (thread) {
    const { question } = input;
    failure = undefined;
    let result;
    try {
      const ephemeral = observations.size ? { previousReads: [...observations.values()] } : undefined;
      result = await thread.run(question, { threadId, storage, instructions: policy, ephemeral });
    } catch (error) {
      if (!failure) throw error;
      send({ failure });
      break;
    }
    threadId = result.threadId ?? threadId;
    if (!result.output?.trim()) {
      send({ failure: result.status });
      break;
    }
    send({ text: result.output });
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

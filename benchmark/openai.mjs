import { createRequire } from 'node:module';

const require = createRequire(new URL('../dist/agents/package.json', import.meta.url));
const {
  Agent,
  assistant,
  Runner,
  MaxTurnsExceededError,
  OpenAIChatCompletionsModel,
  OpenAIResponsesModel,
  setTracingDisabled,
  tool,
} = require('@openai/agents');
const { OpenAI } = require('openai');

setTracingDisabled(true);

export function openaiAgents({ id, policy, opening, settings, tools, record, baseURL }) {
  class MeteredModel extends (baseURL ? OpenAIResponsesModel : OpenAIChatCompletionsModel) {
    async getResponse(request) {
      const response = await super.getResponse(request);
      const usage = response.providerData.usage;
      if (baseURL) record(usage?.input_tokens, usage?.output_tokens, usage?.input_tokens_details?.cached_tokens);
      else record(usage?.prompt_tokens, usage?.completion_tokens, usage?.prompt_tokens_details?.cached_tokens);
      return response;
    }
  }
  const agent = new Agent({
    name: 'Assistant',
    instructions: policy,
    model: new MeteredModel(new OpenAI({ maxRetries: 0, ...(baseURL && { baseURL }) }), id),
    modelSettings: {
      ...(baseURL && { store: false }),
      parallelToolCalls: settings.parallel_tool_calls,
      reasoning: { effort: settings.reasoning_effort },
      providerData: settings.seed === undefined ? undefined : { seed: settings.seed },
    },
    tools: tools.map(definition => tool({ ...definition, strict: false })),
  });
  const runner = new Runner({ tracingDisabled: true });
  let history = baseURL ? opening.map(item => (item.role === 'assistant' ? assistant(item.content) : item)) : opening;
  return async question => {
    try {
      const result = await runner.run(agent, [...history, { role: 'user', content: question }], { maxTurns: 5 });
      history = result.history;
      return result.finalOutput?.trim() ? { text: result.finalOutput } : { failure: 'empty_answer' };
    } catch (error) {
      if (error instanceof MaxTurnsExceededError) return { failure: 'max_steps' };
      throw error;
    }
  };
}

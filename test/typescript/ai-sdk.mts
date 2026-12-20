import { createOpenAI } from '@ai-sdk/openai';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { createAgent } from '@agent-inside/core/ai-sdk';

const openai = createOpenAI({ apiKey: 'offline' });
export const searchAgent = createAgent({ model: openai('m'), tools: { search: openai.tools.webSearch({}) } });
export const routerAgent = createAgent({ model: createOpenRouter({ apiKey: 'offline' })('m') });

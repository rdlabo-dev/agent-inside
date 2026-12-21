import { createOpenAI } from '@ai-sdk/openai';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { createAgent } from '@agent-inside/core';

const openai = createOpenAI({ apiKey: 'offline' });
export const openaiAgent = createAgent({ model: openai('m') });
// @ts-expect-error Provider execution cannot be authorized by the app.
createAgent({ model: openai('m'), tools: { search: openai.tools.webSearch({}) } });
export const routerAgent = createAgent({ model: createOpenRouter({ apiKey: 'offline' })('m') });

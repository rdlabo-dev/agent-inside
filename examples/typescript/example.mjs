import { createAgent } from '@agent-inside/core/ai-sdk';
import { tools } from './support/inventory.mjs';
import { localProvider as provider } from './support/local-provider.mjs';

const agent = createAgent({ model: provider.models, decide: provider.decide, tools });
const result = await agent.run(process.argv[2] ?? 'red');
console.log(result.text);

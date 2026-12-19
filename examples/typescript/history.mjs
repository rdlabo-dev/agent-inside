// Load existing messages without treating a past answer as a current stock count.
import assert from 'node:assert/strict';
import { messageHistory } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core';
import { aiSdk } from '@agent-inside/core/ai-sdk';
import { tools } from './support/inventory.mjs';
import { localProvider } from './support/local-provider.mjs';

// A host that owns the database loads authorized pairs in chronological order.
const history = messageHistory([
  { id: 'q', role: 'user', content: 'red' },
  { id: 'a', role: 'assistant', content: 'red: 11 bottles' },
]);
const agent = createAgent({ model: aiSdk(localProvider), tools }).threads({ conversations: history.conversations });
const current = await agent.thread({ id: history.threadId, scope: ['demo-shop', 'staff'] }).run('red');
assert.equal(current.text, 'red: 12 bottles');
console.log('Fresh lookup', current.text);

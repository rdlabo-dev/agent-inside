import { sdkOptions } from './support/models.mjs';
// Load existing messages without treating a past answer as a current stock count.
import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { tools } from './support/inventory.mjs';
import { localProvider } from './support/local-provider.mjs';

// A host that owns the database loads authorized pairs in chronological order.
const agent = createAgent({ ...sdkOptions(localProvider), tools });
const current = await agent.run('red', { prior: [['red', 'red: 11 bottles']] });
assert.equal(current.text, 'red: 12 bottles');
console.log('Fresh lookup', current.text);

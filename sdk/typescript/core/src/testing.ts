import { ToolKind } from './tools/define.js';
import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import { createAgent } from './agent/create.js';
import type { ThreadStore } from './conversation/thread-store.js';
import { defineProvider } from './provider.js';
import { tool } from './tools/registry.js';

/** Configure the thread store contract tests. */
export interface StoreTestOptions {
  /** Require `withLock` to be implemented (recommended for multi-worker stores). */
  readonly requireLock?: boolean;
}

/** Create a thread store for contract testing. */
export type ThreadStoreFactory = () => ThreadStore | Promise<ThreadStore>;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('Store conformance failed: ' + message);
}

function delay(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

type TargetInput = { target: string };

const targetSchema: StandardSchemaV1<TargetInput> & StandardJSONSchemaV1<TargetInput> = {
  '~standard': {
    version: 1,
    vendor: 'agent-inside-conformance',
    validate(value: unknown) {
      if (
        typeof value === 'object' &&
        value !== null &&
        'target' in value &&
        typeof (value as { target: unknown }).target === 'string'
      ) {
        return { value: { target: (value as { target: string }).target } };
      }
      return { issues: [{ message: 'Expected { target: string }' }] };
    },
    jsonSchema: {
      input() {
        return {
          type: 'object',
          properties: { target: { type: 'string' } },
          required: ['target'],
          additionalProperties: false,
        };
      },
      output() {
        return { type: 'object' };
      },
    },
  },
};

function hasLock(store: ThreadStore): store is Required<ThreadStore> {
  return typeof store.withLock === 'function';
}

/**
 * Verify that a custom `ThreadStore` satisfies Agent Inside's persistence,
 * key-isolation, locking, and approval/idempotency contracts.
 */
export async function testThreadStore(
  storeOrFactory: ThreadStore | ThreadStoreFactory,
  options: StoreTestOptions = {},
): Promise<void> {
  const store = typeof storeOrFactory === 'function' ? await storeOrFactory() : storeOrFactory;
  check(
    store && typeof store.load === 'function' && typeof store.save === 'function',
    'ThreadStore must implement load() and save()',
  );

  const suffix = Math.random().toString(36).slice(2, 10);
  const missingKey = `["conformance","missing-${suffix}"]`;
  check((await store.load(missingKey)) === undefined, 'load() must return undefined for a missing key');

  // 1. Opaque key & snapshot round-trip (JSON-encoded scoped key, unicode, >16 KiB).
  const thread = `550e8400-e29b-41d4-a716-446655440000-${suffix}`;
  const keyA = JSON.stringify(['tenant:a/1', 'user:α', thread]);
  const keyB = JSON.stringify(['tenant:b/2', 'user:α', thread]);
  const largePayload = JSON.stringify({ v: 1, note: '日本語\n"quoted"\\slash', padding: 'x'.repeat(20_000) });
  await store.save(keyA, largePayload);
  check(
    (await store.load(keyA)) === largePayload,
    'save() + load() must preserve opaque keys and large UTF-8 snapshots verbatim',
  );

  // 2. Key isolation & overwrite semantics.
  await store.save(keyB, '{"v":1,"slot":"B"}');
  check((await store.load(keyA)) === largePayload, 'saving key B must not alter key A');
  check((await store.load(keyB)) === '{"v":1,"slot":"B"}', 'load() must return the exact snapshot saved for key B');

  const updatedA = '{"v":2,"slot":"A-updated"}';
  await store.save(keyA, updatedA);
  check((await store.load(keyA)) === updatedA, 'saving an existing key must replace the previous snapshot');

  // 3. Exclusive lock contract.
  if (options.requireLock) {
    check(hasLock(store), 'ThreadStore.withLock is required when requireLock is true');
  }
  if (hasLock(store)) {
    const lockKey = `["conformance","lock-${suffix}"]`;
    const lockResult = await store.withLock(lockKey, async () => 'locked-value');
    check(lockResult === 'locked-value', 'withLock() must resolve to the callback return value');

    const calls = [0, 0];
    let active = false;
    await Promise.all(
      calls.map((_, index) =>
        store.withLock(lockKey, async () => {
          check(!active, 'withLock() must serialize concurrent callers on the same key without overlap');
          active = true;
          calls[index]! += 1;
          await delay(25);
          active = false;
        }),
      ),
    );
    check(
      calls.every(count => count === 1),
      'withLock() must run each waiting callback exactly once',
    );

    const sentinel = new Error('conformance-lock-error');
    let attempts = 0;
    let caught: unknown;
    try {
      await store.withLock(lockKey, async () => {
        attempts += 1;
        throw sentinel;
      });
    } catch (error) {
      caught = error;
    }
    check(caught === sentinel, 'withLock() must propagate errors thrown by the callback');
    check(attempts === 1, 'withLock() must never replay a failing callback');

    const afterError = await store.withLock(lockKey, async () => 'recovered');
    check(afterError === 'recovered', 'withLock() must release the lock after a callback error');

    // 4. End-to-end Agent Inside approval & idempotency round-trip.
    const state: { executions: number; idempotencyKey: string | undefined } = {
      executions: 0,
      idempotencyKey: undefined,
    };
    const model = defineProvider({
      models: 'conformance-model',
      capabilities: { 'conformance-model': { tools: true, maxOutputTokens: true } },
      async decide({ questions }) {
        const answers = Object.fromEntries(
          Object.entries(questions).map(([key, question]) => [
            key,
            { type: 'choice' as const, choice: Object.keys(question.criteria)[0]!, confidence: 1 },
          ]),
        );
        return { answers, tokens: 1, inputTokens: 1, outputTokens: 0 };
      },
      async generate() {
        return {
          status: 'calls' as const,
          calls: [{ name: 'updateTarget', args: { target: 'table-3' }, id: 'call-1' }],
          tokens: 2,
          inputTokens: 1,
          outputTokens: 1,
        };
      },
    });

    const tools = {
      updateTarget: tool({
        kind: ToolKind.Action,
        description: 'Update target for store conformance check',
        inputSchema: targetSchema,
        approval: 'required',
        preview: ({ target }) => ({
          revision: 'rev-1',
          summary: `Update ${target}`,
          changes: { target: { before: 'table-2', after: target } },
        }),
        execute({ target }, { expectedVersion, idempotencyKey }) {
          state.executions += 1;
          state.idempotencyKey = idempotencyKey;
          check(expectedVersion === 'rev-1', 'expectedVersion must match approved preview revision');
          return { updated: target };
        },
        reply: result => `Updated ${(result as { updated: string }).updated}`,
      }),
    };

    const scope: readonly [string] = [`conformance-${suffix}`];
    const agent = createAgent({ model, tools }).threads({ conversations: store }, { version: 'conformance-v1' });

    const getExecutions = () => state.executions;
    const first = await agent.thread({ scope }).run('Change to table-3');
    check(first.finishReason === 'interrupted', `expected interrupted turn, got ${first.finishReason}`);
    check(typeof first.threadId === 'string' && first.threadId.length > 0, 'interrupted turn must persist a threadId');
    check(getExecutions() === 0, 'action must not execute before human approval');

    const resumed = agent.thread({ id: first.threadId, scope });
    const approved = await resumed.resume({ interruptId: first.interrupt.interruptId, approved: true });
    check(approved.finishReason === 'completed', `expected completed resume, got ${approved.finishReason}`);
    check(approved.text === 'Updated table-3', `unexpected resume reply: ${approved.text}`);
    check(getExecutions() === 1, 'approved action must execute exactly once');
    check(
      typeof state.idempotencyKey === 'string' && state.idempotencyKey.length > 0,
      'approved action must receive an idempotencyKey',
    );

    const duplicate = await resumed.resume({ interruptId: first.interrupt.interruptId, approved: true });
    check(duplicate.finishReason === 'completed', 'duplicate approval must resolve cleanly');
    check(getExecutions() === 1, 'duplicate approval must never execute the action a second time');
  }
}

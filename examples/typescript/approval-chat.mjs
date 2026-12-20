import { createAgentClient } from '@agent-inside/core/client';

// One controller per authenticated conversation. The server owns the thread.
export function createApprovalChat({ endpoint, fetch = globalThis.fetch }) {
  const client = createAgentClient({ endpoint, fetch });
  const listeners = new Set();
  let state = { phase: 'idle', messages: [] };
  function update(patch) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  async function receive(request) {
    try {
      const reply = await request();
      const threadId = reply.meta.threadId;
      if (!threadId || (state.threadId && threadId !== state.threadId)) throw Error('Missing or changed thread');
      if (reply.finishReason === 'interrupted') {
        update({ phase: 'awaiting_approval', threadId, interrupt: reply.interrupt, stage: undefined });
      } else {
        const messages = [...state.messages, { role: 'assistant', text: reply.data.text }];
        update({ phase: 'idle', threadId, messages, stage: undefined, interrupt: undefined });
      }
    } catch {
      // A lost response can hide a committed write. Reconcile before another decision.
      update({ phase: 'error', stage: undefined, interrupt: undefined });
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async send(message) {
      if (state.phase !== 'idle' || typeof message !== 'string') return;
      update({ phase: 'streaming', messages: [...state.messages, { role: 'user', text: message }] });
      await receive(() => client.send(message, { onProgress: stage => update({ stage }) }));
    },
    async decide(interruptId, approved) {
      if (
        state.phase !== 'awaiting_approval' ||
        state.interrupt.interruptId !== interruptId ||
        typeof approved !== 'boolean'
      )
        return;
      update({ phase: 'resuming', interrupt: undefined });
      await receive(() => client.send({ interruptId, approved }));
    },
  };
}

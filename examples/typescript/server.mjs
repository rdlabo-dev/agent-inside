import { lookup } from './support/inventory.mjs';
import { createAgent, tool } from '@agent-inside/core';

// Define once. No user, credentials or inventory instance is captured.
const stock = tool({ ...lookup, enabled: ctx => ctx.canReadStock });

// Call once at server initialization.
export function inventoryAgent(connection, storage, create = createAgent) {
  return create({ ...connection, tools: { stock }, storage });
}

// Snapshot the server's own settings before awaiting the body, including non-enumerable ceilings.
function snapshot(value, name) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new TypeError('Use a plain ' + name + ' object');
  return Object.fromEntries(Object.getOwnPropertyNames(value).map(key => [key, value[key]]));
}

// Call after authentication. The server chooses the authorized service,
// token limit and conversation from the session, never the message body.
export async function handleAgent(agent, request, options = {}) {
  return agent.handle(request, requestOptions(options));
}
function requestOptions(options) {
  const optionsSnapshot = snapshot(options, 'request options');
  const { threadId, limits } = optionsSnapshot;
  for (const key of Object.keys(optionsSnapshot)) {
    if (!['threadId', 'context', 'limits', 'state', 'save'].includes(key))
      throw new TypeError('Unsupported request option: ' + key);
  }
  const runOptions = {
    threadId,
    limits: limits === undefined ? undefined : snapshot(limits, 'limits'),
  };
  if ('context' in optionsSnapshot) runOptions.context = optionsSnapshot.context;
  if ('state' in optionsSnapshot || 'save' in optionsSnapshot) throw new TypeError('Use conversation storage');
  return runOptions;
}

// Serialize session updates until handle returns. The SDK queues turns on the same thread during SSE.
const queues = new WeakMap();
export async function handleInventory(agent, request, user, session) {
  const identity = [user.tenantId, user.userId];
  if (identity.some(id => typeof id !== 'string' || !id.trim())) throw new TypeError('Invalid session owner');
  const owner = JSON.stringify(identity);
  const { inventory, canReadStock } = user;
  const options = requestOptions({
    context: () => {
      if (user.tenantId !== identity[0] || user.userId !== identity[1]) return null;
      return { inventory, canReadStock: canReadStock === true && user.canReadStock === true };
    },
    limits: user.limits,
  });
  async function work() {
    if (session.threadId !== undefined && (session.threadId === null || session.owner !== owner)) {
      delete session.threadId;
      return Response.json({ code: 'thread_not_found' }, { status: 404 });
    }
    session.owner = owner;
    return agent.handle(request, { ...options, session });
  }
  const previous = queues.get(session);
  const pending = previous ? previous.then(work, work) : work();
  queues.set(session, pending);
  function release() {
    if (queues.get(session) === pending) queues.delete(session);
  }
  pending.then(release, release);
  return pending;
}

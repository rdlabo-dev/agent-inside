import { lookup } from './support/inventory.mjs';
import { createAgent, tool } from '@agent-inside/core';

// Define once. No user, credentials or inventory instance is captured.
const stock = tool({ ...lookup, enabled: ctx => ctx.canReadStock });

// Call once at server initialization.
export function inventoryAgent(connection, storage, create = createAgent) {
  const agent = create({
    ...connection,
    tools: { stock },
  });
  return storage ? agent.threads(storage) : agent;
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

// One server-owned session object per chat. Serialize ID allocation as well as subsequent saves.
const queues = new WeakMap();
export async function handleInventory(agent, request, user, session) {
  const identity = [user.tenantId, user.userId];
  if (identity.some(id => typeof id !== 'string' || !id.trim())) throw new TypeError('Invalid session owner');
  const owner = JSON.stringify(identity);
  const options = requestOptions({
    context: { inventory: user.inventory, canReadStock: user.canReadStock === true },
    limits: user.limits,
  });
  async function work() {
    const { threadId } = session;
    if (threadId && session.owner !== owner) {
      delete session.threadId;
      return Response.json({ code: 'thread_not_found' }, { status: 404 });
    }
    session.owner = owner;
    const response = await agent.handle(request, { ...options, threadId });
    if (response.status === 404 && session.threadId === threadId) delete session.threadId;
    if (response.ok) session.threadId = response.headers.get('X-Thread-Id');
    return response;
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

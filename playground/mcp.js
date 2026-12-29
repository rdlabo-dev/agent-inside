import { memoryStorage } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createBooking, tools } from './tables.js';

const version = '1';
const name = 'updateBooking';

export function bookingServer(booking, storage, approve) {
  return createMcpServer({
    name: 'restaurant',
    version,
    tools: { ...tools, [name]: booking.updateBooking },
    storage: () => storage,
    approve,
  });
}

// Use the same protocol and transport for build-time tools/list and the interactive demo.
export async function withClient(handle, run, signal) {
  const client = new Client({ name: 'playground', version }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  const transport = new StreamableHTTPClientTransport(new URL('https://playground.invalid/mcp'), {
    fetch(url, init) {
      return handle(new Request(url, init));
    },
  });
  try {
    await client.connect(transport, { signal });
    return await run(client);
  } finally {
    await client.close();
  }
}

export function mcpSession() {
  const booking = createBooking();
  const access = { version, storage: memoryStorage(), context: {} };
  const controller = new AbortController();
  const { signal } = controller;
  const offer = Promise.withResolvers();
  const decision = Promise.withResolvers();
  const args = { guests: 4 };
  let calls = 0;
  let request, pending, response;

  async function call() {
    const server = bookingServer(booking, access.storage, proposal => {
      offer.resolve(proposal);
      return decision.promise;
    });
    try {
      return await withClient(
        message => {
          if (message.headers.get('mcp-method') === 'tools/call') calls++;
          return server.handle(message, { context: access.context });
        },
        client => client.callTool({ name, arguments: args }, { signal, timeout: 15 * 60_000 }),
        signal,
      );
    } finally {
      decision.resolve(false);
    }
  }

  function snapshot(result) {
    signal.throwIfAborted();
    const { tool, saved, writes } = booking.snapshot();
    if (result.status === 'pending') pending = result;
    return {
      name,
      tool,
      args,
      status: result.status,
      actionId: pending?.actionId,
      changes: pending?.changes,
      saved,
      writes,
      calls,
      response,
    };
  }

  return {
    async start() {
      signal.throwIfAborted();
      if (request) throw Error('Already started');
      request = call();
      // Surface failures that occur before the server asks for approval.
      const first = await Promise.race([offer.promise, request]);
      if (first.status !== 'pending') throw Error('Missing approval');
      return snapshot(first);
    },
    async decide(actionId, approved) {
      signal.throwIfAborted();
      if (!pending || pending.actionId !== actionId || typeof approved !== 'boolean') throw Error('Invalid decision');
      const { threadId } = pending;
      pending = undefined;
      if (response) {
        // The MCP call has ended. Only the host can decide the revised offer.
        const result = await booking.updateBooking({
          ...access,
          signal,
          actionId,
          action: approved ? 'approve' : 'reject',
        });
        if (result.status !== (approved ? 'executed' : 'rejected')) throw Error('Check the original booking');
        return snapshot(result);
      }
      if (approved) booking.changePrice();
      decision.resolve(approved);
      response = await request;
      if (!approved && response.structuredContent?.status === 'declined') return snapshot({ status: 'rejected' });
      if (!approved || !response.isError) throw Error('Unexpected MCP result');
      const next = await booking.updateBooking.restore(threadId, access);
      if (next?.status !== 'pending' || next.actionId === actionId) throw Error('Missing revised offer');
      return snapshot(next);
    },
    close() {
      controller.abort();
      decision.resolve(false);
    },
  };
}

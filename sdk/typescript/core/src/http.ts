import { loadTurn } from '#turn';
import { z } from 'zod';
import type { Result } from './types.js';

const id = z.uuid();
const body = z.union([
  z.strictObject({ question: z.string().trim().min(1), threadId: id.optional() }),
  z.strictObject({ threadId: id, restore: z.literal(true) }),
  z.strictObject({ threadId: id, actionId: id, approved: z.boolean() }),
]);

function wire({ finishReason, text, threadId, totalTokens, interrupt, actionId, actionStatus }: Result) {
  return { finishReason, text, threadId, totalTokens, actionStatus, ...(interrupt && { interrupt, actionId }) };
}

export async function serve(
  request: Request,
  dispatch: (input: z.output<typeof body>, signal: AbortSignal, progress?: (stage: string) => void) => Promise<Result>,
) {
  const headers = { 'cache-control': 'no-store' };
  const fail = (status: number) => new Response(null, { status, headers });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, allow: 'POST' } });
  const Turn = loadTurn();
  if (Turn.media_type(request.headers.get('content-type') ?? '') !== 'application/json') return fail(415);
  const events = Turn.stream(request.headers.get('accept') ?? '*/*');
  if (events === undefined) return fail(406);
  const reader = request.body?.getReader();
  if (!reader) return fail(400);
  const buffer = new Uint8Array(65536);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > buffer.length) {
      await reader.cancel();
      return fail(413);
    }
    buffer.set(value, offset);
    offset += value.length;
  }
  let data;
  try {
    data = body.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))));
  } catch {
    return fail(400);
  }
  request.signal.throwIfAborted();
  if (!events) {
    try {
      const result = await dispatch(data, request.signal);
      const status = result.finishReason === 'limit' ? 429 : result.finishReason === 'thread_conflict' ? 409 : 200;
      return Response.json(wire(result), { status, headers });
    } catch {
      return fail(500);
    }
  }
  const cancel = new AbortController();
  const signal = AbortSignal.any([request.signal, cancel.signal]);
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, value: unknown) => {
        if (!signal.aborted)
          controller.enqueue(new TextEncoder().encode('event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n'));
      };
      try {
        emit('result', wire(await dispatch(data, signal, stage => emit('progress', stage))));
      } catch {
        emit('error', { finishReason: 'error' });
      } finally {
        if (!cancel.signal.aborted) controller.close();
      }
    },
    cancel() {
      cancel.abort();
    },
  });
  return new Response(stream, { headers: { ...headers, 'content-type': 'text/event-stream' } });
}

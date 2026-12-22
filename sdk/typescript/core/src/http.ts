import { loadTurn } from '#turn';
import type { ChatRequest, Result } from './types.js';

function wire({ finishReason, text, threadId, totalTokens, interrupt, actionId, actionStatus }: Result) {
  return { finishReason, text, threadId, totalTokens, actionStatus, ...(interrupt && { interrupt, actionId }) };
}

export async function serve(
  request: Request,
  dispatch: (input: ChatRequest, signal: AbortSignal, progress?: (stage: string) => void) => Promise<Result>,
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
  const buffer = new Uint8Array(Turn.body_limit());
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
  const parsed = Turn.chat_request(buffer.subarray(0, offset));
  if (!parsed) return fail(400);
  const data: ChatRequest = JSON.parse(parsed);
  request.signal.throwIfAborted();
  if (!events) {
    try {
      const result = await dispatch(data, request.signal);
      const status = result.finishReason === 'limit' ? 429 : result.finishReason === 'thread_conflict' ? 409 : 200;
      return Response.json(wire(result), { status, headers });
    } catch {
      request.signal.throwIfAborted();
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

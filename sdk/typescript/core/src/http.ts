import { loadTurn } from '#turn';
import type { ChatRequest, TurnResult } from './types.js';

function wire(result: TurnResult, restoring: boolean) {
  if (!result) return null;
  if ('stop' in result) {
    if (result.stop === 'error') return { error: 'failed' };
    return { error: result.stop === 'max_steps' ? 'limit' : result.stop };
  }
  if (restoring || result.status === 'pending') return result;
  return { status: result.status, output: result.output, threadId: result.threadId };
}

export async function serve(
  request: Request,
  capabilities: { model: boolean; storage: boolean; actions: boolean },
  dispatch: (input: ChatRequest, signal: AbortSignal, progress?: (stage: string) => void) => Promise<TurnResult>,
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
  const parsed = Turn.chat_request(
    buffer.subarray(0, offset),
    capabilities.model,
    capabilities.storage,
    capabilities.actions,
  );
  if (!parsed) return fail(400);
  const data: ChatRequest | { finishReason: 'thread_conflict' } = JSON.parse(parsed);
  const run = (signal: AbortSignal, progress?: (stage: string) => void) =>
    'finishReason' in data ? ({ stop: data.finishReason } as const) : dispatch(data, signal, progress);
  request.signal.throwIfAborted();
  if (!events) {
    try {
      const response = wire(await run(request.signal), 'restore' in data);
      const error = response && 'error' in response ? response.error : undefined;
      if (error === 'failed') return fail(500);
      return Response.json(response, { status: error ? Turn.chat_status(error) : 200, headers });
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
        const response = wire(await run(signal, stage => emit('progress', stage)), 'restore' in data);
        emit(response && 'error' in response ? 'error' : 'result', response);
      } catch {
        emit('error', { error: 'failed' });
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

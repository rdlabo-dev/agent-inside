import { loadTurn } from '#turn';
import type { ChatRequest, StreamObserver, TurnResult } from './types.js';

function wire(result: TurnResult, restoring: boolean) {
  if (!result) return null;
  if ('stop' in result) return { error: result.stop, limitReason: result.limitReason };
  // Select wire fields explicitly so new SDK metadata stays with the host.
  const { status, threadId } = result;
  const history = restoring && 'history' in result ? result.history : undefined;
  if (status === 'pending') {
    const { actionId, toolId, summary, changes, warnings, expiresAt } = result;
    return { status, threadId, history, actionId, toolId, summary, changes, warnings, expiresAt };
  }
  const actionId = restoring && status !== 'outcome_unknown' ? result.actionId : undefined;
  return { status, threadId, history, actionId, output: result.output };
}

export async function serve(
  request: Request,
  capabilities: { model: boolean; storage: boolean; actions: boolean },
  dispatch: (input: ChatRequest, signal: AbortSignal, observer?: StreamObserver) => Promise<TurnResult>,
) {
  const headers = { 'cache-control': 'no-store' };
  const fail = (status: number) => new Response(null, { status, headers });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, allow: 'POST' } });
  const Turn = loadTurn();
  if (Turn.media_type(request.headers.get('content-type') ?? '') !== 'application/json') return fail(415);
  const events = Turn.stream(request.headers.get('accept') ?? '*/*');
  if (events === undefined) return fail(406);
  request.signal.throwIfAborted();
  const reader = request.body?.getReader();
  if (!reader) return fail(400);
  const buffer = new Uint8Array(Turn.body_limit());
  let offset = 0;
  const cancelBody = () => {
    // Closing the reader settles pending reads. Host cleanup need not finish before we respond.
    void reader.cancel(request.signal.reason).catch(() => {});
  };
  request.signal.addEventListener('abort', cancelBody, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      request.signal.throwIfAborted();
      if (done) break;
      if (offset + value.length > buffer.length) {
        cancelBody();
        return fail(413);
      }
      buffer.set(value, offset);
      offset += value.length;
    }
  } finally {
    request.signal.removeEventListener('abort', cancelBody);
  }
  const parsed = Turn.chat_request(
    buffer.subarray(0, offset),
    capabilities.model,
    capabilities.storage,
    capabilities.actions,
  );
  if (!parsed) return fail(400);
  const data: ChatRequest | { error: 'thread_conflict' } = JSON.parse(parsed);
  async function run(signal: AbortSignal, observer?: StreamObserver) {
    if ('error' in data) return data;
    return wire(await dispatch(data, signal, observer), 'restore' in data);
  }
  request.signal.throwIfAborted();
  if (!events) {
    try {
      const response = await run(request.signal);
      const error = response && 'error' in response ? response.error : undefined;
      return Response.json(response, { status: error ? Turn.chat_status(error) : 200, headers });
    } catch {
      request.signal.throwIfAborted();
      return Response.json({ error: 'error' }, { status: 500, headers });
    }
  }
  const cancel = new AbortController();
  const signal = AbortSignal.any([request.signal, cancel.signal]);
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const emit = (event: string, value: unknown) => {
        if (!signal.aborted)
          controller.enqueue(encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n'));
      };
      try {
        const response = await run(signal, {
          onProgress: (stage, description) => emit('progress', { stage, description }),
          onText: text => emit('text', text),
          onReset: () => emit('reset', null),
        });
        emit(response && 'error' in response ? 'error' : 'result', response);
      } catch {
        emit('error', { error: 'error' });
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

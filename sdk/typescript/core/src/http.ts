import { loadTurn } from '#turn';
import type { ChatRequest, Result } from './types.js';

function isId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === '00000000-0000-0000-0000-000000000000' ||
      value === 'ffffffff-ffff-ffff-ffff-ffffffffffff' ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
  );
}

// The endpoint has three fixed messages. Application schemas only validate tool data.
function parse(bytes: Uint8Array): ChatRequest | undefined {
  const body: Record<string, unknown> = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const keys = Object.keys(body);
  const only = (...fields: string[]) => keys.length === fields.length && fields.every(field => keys.includes(field));
  const { threadId, actionId, approved } = body;
  if (only('question') || only('question', 'threadId')) {
    if (typeof body.question !== 'string') return;
    const question = body.question.trim();
    if (!question) return;
    if (keys.length === 1) return { question };
    return isId(threadId) ? { question, threadId } : undefined;
  }
  if (!isId(threadId)) return;
  if (only('threadId', 'restore') && body.restore === true) return { threadId, restore: true };
  if (only('threadId', 'actionId', 'approved') && isId(actionId) && typeof approved === 'boolean')
    return { threadId, actionId, approved };
}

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
    data = parse(buffer.subarray(0, offset));
    if (!data) return fail(400);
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

import type { Result, StreamEvent, StreamObserver, Usage } from './types.js';

// The turn can finish before its events are read. Only an explicit close cancels it.
export function streamTurn(
  caller: AbortSignal | undefined,
  run: (observer: StreamObserver, signal: AbortSignal) => Promise<Result<unknown> & { usage: Usage }>,
) {
  const cancel = new AbortController();
  const signal = caller ? AbortSignal.any([caller, cancel.signal]) : cancel.signal;
  const queue: StreamEvent[] = [];
  let head = 0;
  const waiting: ((item: IteratorResult<StreamEvent>) => void)[] = [];
  let closed = false;
  const finish = () => {
    closed = true;
    for (const resolve of waiting.splice(0)) resolve({ value: undefined, done: true });
  };
  const push = (event: StreamEvent) => {
    if (closed) return;
    const resolve = waiting.shift();
    if (resolve) resolve({ value: event, done: false });
    else queue.push(event);
  };
  const observer: StreamObserver = {
    onProgress: (stage, description) =>
      push(description ? { type: 'progress', stage, description } : { type: 'progress', stage }),
    onText: text => push({ type: 'text', text }),
    onReset: () => push({ type: 'reset' }),
  };
  const result = run(observer, signal).finally(finish);
  // Avoid an unhandled rejection if the caller consumes the stream before awaiting result.
  result.catch(() => {});
  const close = async () => {
    queue.length = 0;
    head = 0;
    finish();
    cancel.abort();
    await result.catch(() => undefined);
  };
  const iterable: AsyncIterable<StreamEvent> = {
    [Symbol.asyncIterator]() {
      return {
        async next() {
          if (queue.length) {
            const value = queue[head++];
            // Compact in batches so a slow reader drains a burst in linear time.
            if (head * 2 >= queue.length) {
              queue.splice(0, head);
              head = 0;
            }
            return { value, done: false };
          }
          if (closed) return { value: undefined, done: true };
          return new Promise<IteratorResult<StreamEvent>>(resolve => waiting.push(resolve));
        },
        async return() {
          await close();
          return { value: undefined, done: true };
        },
      };
    },
  };
  return { stream: iterable, result, close };
}

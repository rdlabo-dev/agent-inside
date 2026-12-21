export const defaultMaxOutputTokens = 2400;
export class InvalidAdmission extends TypeError {}
export class UnsupportedMedia extends InvalidAdmission {}

// A signal is unique to one timed submission, even when callers share a controller.
const deadlines = new WeakMap<AbortSignal, { end: number; stop: AbortController }>();

export function runSignal(ms: number | undefined, ...sources: (AbortSignal | undefined)[]) {
  const signals = sources.filter(source => source !== undefined);
  if (ms === undefined)
    return signals.length > 1 ? AbortSignal.any(signals) : (signals[0] ?? new AbortController().signal);
  const stop = new AbortController();
  const signal = AbortSignal.any([...signals, AbortSignal.timeout(ms), stop.signal]);
  deadlines.set(signal, { end: performance.now() + ms, stop });
  return signal;
}

export function requestTimeout(signal: AbortSignal | undefined, cap: number, minimum: number) {
  signal?.throwIfAborted();
  const deadline = signal && deadlines.get(signal);
  if (!deadline) return cap;
  const remaining = Math.floor(deadline.end - performance.now());
  if (remaining < minimum) {
    deadline.stop.abort(new DOMException('Insufficient time for a model request', 'TimeoutError'));
    deadline.stop.signal.throwIfAborted();
  }
  return Math.min(cap, remaining);
}

import type { Observer, StreamSignal } from '../types/events.js';
import { failureReason, type TurnResult } from './turn.js';
import { agentError } from '../transport/errors.js';
import type { AgentErrorCode } from '../types/errors.js';
import { Observation } from '../conversation/observation.js';
import type { RunResult } from '../types/result.js';

function finish(observation: Observation, result: TurnResult): RunResult {
  const usage = { ...result.usage, entries: observation.meter.snapshot() };
  // Approval can dispatch a tool without starting a model ledger.
  const trace = result.trace.length ? result.trace : observation.trace();
  const run = { ...result, usage, trace, runId: observation.runId };
  // A failed response or save must not erase a dispatched operation.
  const code = result.errorCode;
  const text = observation.receipt;
  if (!code || !text) return run;
  return { ...run, text, toResponse: () => agentError(code, text) };
}

// Own the entire operation, including the durable write and lock release.
// Returning SSE headers does not end a run.
export async function observeRun(
  observer: Observer | undefined,
  signal: AbortSignal | undefined,
  work: (run: Observation) => Promise<TurnResult>,
  stream?: (event: StreamSignal) => void,
): Promise<RunResult> {
  const run = new Observation(observer, stream);
  const { runId, startedAt } = run;
  run.notify({ type: 'run.started', runId, startedAt });
  let result: RunResult | undefined;
  let errorCode: AgentErrorCode | undefined;
  try {
    result = finish(run, await work(run));
    errorCode = result.errorCode;
    return result;
  } catch (error) {
    errorCode = signal?.aborted ? 'cancelled' : 'internal_error';
    throw error;
  } finally {
    const status = result?.finishReason ?? failureReason(errorCode ?? 'internal_error');
    const totalTokens = result ? result.usage.totalTokens : run.meter.totalTokens;
    const end = run.notify({
      type: 'run.completed',
      runId,
      startedAt,
      status,
      ...(errorCode && { errorCode }),
      durationMs: run.elapsed(),
      totalTokens,
    });
    stream?.(end);
  }
}

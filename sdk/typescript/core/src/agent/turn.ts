import { FinishReason } from '../types/events.js';
import type { RunResult, TurnAccounting, Usage } from '../types/result.js';
import { completeTokens } from '../usage/cost.js';
import { projectedResponse } from '../transport/projection.js';
import type { Interrupt, ResponseMetadata } from '../types/wire.js';
import { agentError } from '../transport/errors.js';
import { errorMessage, type AgentErrorCode } from '../types/errors.js';
import { tokenTotal } from '../usage/accounting.js';
import type { TurnUsage } from '../types/usage.js';

// Report an incomplete count as unknown, even when some calls were metered.
function publicUsage(usage?: TurnUsage): Usage {
  const { calls = [], totalTokens = 0, cost = 0 } = usage ?? {};
  return {
    totalTokens: completeTokens(
      totalTokens,
      calls.some(call => call.usageStatus === 'unknown'),
    ),
    inputTokens: tokenTotal(calls, 'inputTokens'),
    outputTokens: tokenTotal(calls, 'outputTokens'),
    cost,
    calls,
    entries: [],
    ...(usage?.budgetStopped && { budgetStopped: true }),
  };
}

export function failureReason(code: AgentErrorCode, maxStepsReached = false) {
  if (code === 'cancelled') return FinishReason.Cancelled;
  if (code === 'budget_exceeded') return FinishReason.BudgetExceeded;
  return maxStepsReached ? FinishReason.MaxSteps : FinishReason.Error;
}

// The observer assigns the run ID when publishing a finished turn.
export type TurnResult<R = RunResult> = R extends RunResult ? Omit<R, 'runId'> : never;

export function admissionFailure(threadId: string | null, errorCode: AgentErrorCode): RunResult {
  return { ...finishTurn(threadId, undefined, { errorCode }), runId: crypto.randomUUID() };
}

export function finishTurn(
  threadId: string | null,
  accounting: TurnAccounting | undefined,
  outcome:
    | { interrupt: Interrupt }
    | { text: string; actionStatus?: ResponseMetadata['actionStatus']; structured?: { data: unknown } }
    | { errorCode: AgentErrorCode; maxStepsReached?: boolean },
): TurnResult {
  const { usage, trace = [] } = accounting ?? {};
  const details = {
    threadId,
    trace,
    usage: publicUsage(usage),
  };
  if ('errorCode' in outcome) {
    const { errorCode } = outcome;
    const finishReason = failureReason(errorCode, outcome.maxStepsReached);
    return {
      ...details,
      finishReason,
      errorCode,
      text: errorMessage(errorCode),
      toResponse: () => agentError(errorCode),
    };
  }
  const status = 'actionStatus' in outcome && outcome.actionStatus ? { actionStatus: outcome.actionStatus } : {};
  const meta = {
    ...status,
    threadId,
    usage: { totalTokens: details.usage.totalTokens },
  };
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (threadId !== null) headers['X-Thread-Id'] = threadId;
  if ('interrupt' in outcome) {
    if (threadId === null) throw new TypeError('Approval requires a thread');
    const interrupt = Object.freeze(outcome.interrupt);
    return {
      ...details,
      threadId,
      finishReason: 'interrupted',
      text: interrupt.summary,
      interrupt,
      toResponse: () =>
        projectedResponse(
          {
            data: { text: interrupt.summary },
            meta: { ...meta, interrupt },
          },
          headers,
        ),
    };
  }
  const { text, structured } = outcome;
  return {
    ...details,
    ...status,
    text,
    ...(structured && { output: structured.data }),
    finishReason: FinishReason.Completed,
    toResponse(options?: { serialize: (output: unknown) => unknown }) {
      if (structured) {
        if (typeof options?.serialize !== 'function') throw new TypeError('Select public output with serialize');
        return projectedResponse({ data: options.serialize(structured.data), meta }, headers);
      }
      return projectedResponse({ data: { text, finishReason: FinishReason.Completed }, meta }, headers);
    },
  };
}

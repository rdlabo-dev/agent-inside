import type { Logger, LogFields, Result, TurnResult, Operation } from './types.js';

const receiptStatus: Partial<Record<Result['status'], LogFields['actionStatus']>> = {
  executed: 'completed',
  rejected: 'declined',
  not_executed: 'not_executed',
};

// Only SDK-owned metadata crosses this boundary. Never pass a Result or a provider response.
export function emit(
  logger: Logger | undefined,
  level: 'debug' | 'info' | 'warn' | 'error',
  start: number,
  fields: LogFields,
) {
  if (!logger) return;
  try {
    const durationMs = Math.round(performance.now() - start);
    const message = [
      'agent-inside',
      fields.operation,
      fields.event,
      fields.tool,
      fields.purpose,
      fields.tier,
      fields.classification,
      fields.compressionOutcome,
      fields.finishReason,
      fields.actionStatus,
      fields.limitReason,
      durationMs + 'ms',
      fields.failed && 'failed',
      fields.reviewFailures && 'reviewFailures=' + fields.reviewFailures,
      fields.tokens !== undefined && fields.tokens + ' tokens',
      fields.totalTokens !== undefined && fields.totalTokens + ' tokens',
    ]
      .filter(Boolean)
      .join(' ');
    const entry = { ...fields, durationMs, message };
    const write =
      level === 'info'
        ? 'info' in logger && typeof logger.info === 'function'
          ? logger.info
          : 'log' in logger
            ? logger.log
            : undefined
        : logger[level];
    const pending = write?.call(logger, entry);
    if (pending) void Promise.resolve(pending).catch(() => {});
  } catch {
    // A diagnostic sink must never affect dispatch or recovery.
  }
}

export async function observe<T>(
  logger: Logger | undefined,
  event: 'read' | 'preview' | 'execute',
  tool: string | undefined,
  work: () => Promise<T>,
) {
  const start = logger ? performance.now() : 0;
  try {
    const value = await work();
    emit(logger, 'debug', start, { event, tool });
    return value;
  } catch (error) {
    emit(logger, 'error', start, { event, tool, failed: true });
    throw error;
  }
}

export function finish(
  logger: Logger,
  start: number,
  operation: Operation['op'],
  result: TurnResult,
  totalTokens?: number,
  reviewFailures?: number,
) {
  const stop = result && 'stop' in result ? result : undefined;
  const status = result && 'status' in result ? result.status : undefined;
  const finishReason = stop?.stop ?? (status === 'pending' || status === 'outcome_unknown' ? status : 'completed');
  const actionStatus = status && receiptStatus[status];
  const limitReason = stop?.limitReason;
  const level =
    finishReason === 'error' ? 'error' : finishReason === 'completed' || finishReason === 'pending' ? 'info' : 'warn';
  emit(logger, level, start, {
    event: 'turn',
    operation,
    finishReason,
    ...(actionStatus && { actionStatus }),
    ...(limitReason && { limitReason }),
    ...(totalTokens !== undefined && { totalTokens }),
    ...(reviewFailures && { reviewFailures }),
  });
}

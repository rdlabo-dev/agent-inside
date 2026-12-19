// An app may include external calls in a report without changing the agent's metering.
export function summarizeRun({ trace, usage }, ...external) {
  function sum(field) {
    let total = 0;
    for (const record of [usage, ...external]) {
      if (record === undefined) continue;
      const count = record?.[field];
      if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(total + count)) return null;
      total += count;
    }
    return total;
  }

  const completed = trace.filter(event => event.stage === 'tool' && event.status === 'completed');
  return {
    completedTools: [...new Set(completed.map(event => event.name))],
    model: usage.calls.findLast(call => call.stage === 'generate')?.model ?? null,
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
  };
}

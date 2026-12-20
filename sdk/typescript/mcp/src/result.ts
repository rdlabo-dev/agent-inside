import type { CallToolResult } from '@modelcontextprotocol/server';

export const actionErrors = {
  not_executed: 'Action was not executed. Submit a new request to proceed.',
  outcome_unknown: 'Action outcome unknown. Check the operation status before retrying.',
};

export function actionError(status: keyof typeof actionErrors): CallToolResult {
  const receipt = result({ status });
  receipt.content.unshift({ type: 'text', text: actionErrors[status] });
  return { ...receipt, isError: true };
}

export function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

// Only the portable operation's public value reaches the protocol. A tool
// cannot supply protocol fields (isError, _meta, content) through its result.
export function bounded(output: CallToolResult, maxBytes: number, action: boolean): CallToolResult {
  if (new TextEncoder().encode(JSON.stringify(output)).length <= maxBytes) return output;
  return omit(
    output.structuredContent,
    action,
    output.isError
      ? 'Tool error. Check the input schema.'
      : 'Result too large. Narrow the query or request a smaller page.',
  );
}

function omit(data: unknown, action: boolean, message: string): CallToolResult {
  if (action && data && typeof data === 'object' && 'status' in data && data.status === 'completed')
    return result({ status: 'completed', outputOmitted: true });
  return failure(message);
}

export function result(
  value: unknown,
  plainText = false,
  validate?: (data: unknown) => boolean,
  action = false,
): CallToolResult {
  const json = JSON.stringify(value, (_, part) => {
    if (typeof part === 'number' && !Number.isFinite(part)) throw new TypeError('Non-finite tool result');
    return part;
  });
  if (json === undefined) return failure('The tool returned no result.');
  const data = JSON.parse(json);
  // Core checked the host value. JSON serialization can change the advertised shape.
  if (validate && !validate(data)) return omit(data, action, 'Tool result does not match its output schema.');
  return {
    content: [{ type: 'text', text: plainText && typeof data === 'string' ? data : json }],
    structuredContent: data,
  };
}

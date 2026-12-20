import { reportedCost } from '../../usage/cost.js';

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// Wrangler and Workers can return a Response from a different JS realm.
function isGatewayResponse(value: unknown): value is Response {
  return (
    record(value) &&
    typeof value.ok === 'boolean' &&
    typeof value.json === 'function' &&
    record(value.headers) &&
    typeof value.headers.get === 'function'
  );
}

export async function gatewayResult(raw: unknown, stream = false) {
  const response = isGatewayResponse(raw) ? raw : undefined;
  if (response?.ok && stream && !response.headers.get('content-type')?.includes('application/json'))
    return response.body;
  const body: unknown = response ? await response.json().catch(() => undefined) : raw;
  if ((response && !response.ok) || (record(body) && body.success === false)) {
    const result = record(body) && record(body.result) ? body.result : undefined;
    const report = result?.usage ?? (record(body) ? body.usage : undefined);
    const usage = record(report) ? report : {};
    throw Object.assign(new Error('Workers AI request failed'), {
      status: response?.ok === false ? response.status : 'failed',
      usage: { ...usage, cost: reportedCost(usage.cost) },
      error: record(body) ? body.error : undefined,
      responseHeaders: { 'retry-after': response?.headers.get('retry-after') },
    });
  }
  return record(body) && 'result' in body ? body.result : body;
}

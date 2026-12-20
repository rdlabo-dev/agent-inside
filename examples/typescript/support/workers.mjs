import { workersProvider } from '@agent-inside/core/cloudflare';
import { workersJev } from './decisions.mjs';

export function workersWithJev(ai, gatewayId, options) {
  return workersProvider(ai, gatewayId, { ...options, decide: workersJev(ai, gatewayId) });
}

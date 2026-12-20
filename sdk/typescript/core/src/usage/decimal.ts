import { policy, policyText } from '../wasm.js';

export function amount(charges: readonly (number | string)[]) {
  const core = policy(JSON.stringify(charges));
  const total = policyText(core, core.measure());
  if (!total) throw new RangeError('Invalid decimal amount');
  return total;
}

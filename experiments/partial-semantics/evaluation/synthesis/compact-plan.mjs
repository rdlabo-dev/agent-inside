import { proposedPlans } from './full-plan.mjs';

const aggregates = ['sum', 'count', 'avg', 'min', 'max'];

// Count the requested operation before the adapter binds or validates the plan.
export function compactPlan(defs, response) {
  const counts = { declared: 0, aggregate: 0, listing: 0, unsupported: 0 };
  for (const { plan } of proposedPlans(defs, response)) {
    counts.declared++;
    if (plan.operation === 'list') counts.listing++;
    else if (aggregates.includes(plan.operation)) counts.aggregate++;
    else counts.unsupported++;
  }
  return counts;
}

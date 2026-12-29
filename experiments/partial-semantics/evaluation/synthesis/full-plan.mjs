const keys = ['list', 'id', 'complete'];

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Observe each proposed object on the first response, before decoding removes _plan.
export function* proposedPlans(defs, response) {
  if (!object(defs) || !Array.isArray(response?.output)) return;
  for (const item of response.output) {
    if (item?.type !== 'function_call' || typeof item.arguments !== 'string') continue;
    const { name } = item;
    if (typeof name !== 'string' || !Object.hasOwn(defs, name)) continue;
    const def = defs[name];
    if (!def?.layout || def.blocked || !def.input || !def.output || Object.hasOwn(def.input, '_plan')) continue;
    if (!Object.values(def.output).some(column => object(column?.[0]))) continue;
    let args;
    try {
      args = JSON.parse(item.arguments);
    } catch {
      continue;
    }
    if (object(args) && Object.hasOwn(args, '_plan') && object(args._plan)) yield { name, plan: args._plan };
  }
}

export function fullPlan(defs, response) {
  const counts = { declared: 0, filled: 0, conflicts: 0 };
  for (const { name, plan } of proposedPlans(defs, response)) {
    const { layout } = defs[name];
    counts.declared++;
    // B5L rejects a conflict before filling any omitted layout keys.
    if (keys.some(k => Object.hasOwn(plan, k) && plan[k] !== layout[k])) counts.conflicts++;
    else if (keys.some(k => !Object.hasOwn(plan, k))) counts.filled++;
  }
  return counts;
}

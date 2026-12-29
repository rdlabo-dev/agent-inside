// Closed synthetic task language. Compile provenance once, then expose only
// independently admissible stages. No utterances, row IDs, stores or keys here.
export const groups = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
];
export function bit(n) {
  return 1 << (n - 1);
}
export function mask(numbers) {
  return numbers.reduce((m, n) => m | bit(n), 0);
}
export const all = 65535;
export function slot(n) {
  return 'S' + String(n).padStart(2, '0');
}
export function ids(bits) {
  return groups.flat().filter(i => bits & bit(i));
}
export function names(bits) {
  return ids(bits).map(slot);
}
export const targets = Object.fromEntries([
  ...groups.flat().map(i => [slot(i), bit(i)]),
  ...groups.map((g, i) => ['G' + (i + 1), mask(g)]),
]);
function includes(enabled, needed) {
  return (enabled & needed) === needed;
}
export const step = { start: 1, evidence: 2, calculate: 4, finish: 8, ask: 16 };

// Parents are dependencies of individual facts, not execution order.
// The same label may contribute different facts at different stages.
export function compile({ parts, parents, start, evidence, calculate, finish, ask, optional = [] }) {
  const active = mask(parts.flatMap((x, i) => (x == null ? [] : [i + 1])));
  const closure = parts.map((_, i) => bit(i + 1) | (parents[i] ?? 0));
  let changed;
  do {
    changed = false;
    for (const [i, from] of closure.entries()) {
      const x = ids(from).reduce((a, n) => a | closure[n - 1], from);
      if (x !== from) {
        closure[i] = x;
        changed = true;
      }
    }
  } while (changed);
  if (closure.some((m, i) => parts[i] != null && !includes(active, m))) throw Error('Unbound parent');
  const required = [start, evidence, calculate, finish, ask].map(a => (a ? mask(a) : 0));
  if (required.some(m => !includes(active, m))) throw Error('Unbound stage');
  const transitive = m => ids(m).reduce((a, i) => a | closure[i - 1], 0);
  const option = mask(optional);
  if (!includes(active, option)) throw Error('Unbound optional operation');
  return { parts, active, closure, required, dependency: required.map(transitive), option, extra: transitive(option) };
}

// The diagnostic Direct mask can recover the source names from surviving
// name-keyed input maps. Dependency removes those maps too.
export function availableFacts(layout, kept, direct = false) {
  let visible = layout.active & kept;
  if (!direct) for (const i of ids(visible)) if (!includes(kept, layout.closure[i - 1])) visible &= ~bit(i);
  return visible;
}
export function redact(layout, kept, direct = false) {
  const visible = availableFacts(layout, kept, direct);
  const parts = layout.parts.map((x, i) => (visible & bit(i + 1) ? structuredClone(x) : null));
  // S14 relates roles. The actual wire endpoint names additionally require
  // S05 and S06. The first read needs the graph, never those endpoint names.
  if (!direct && parts[13] && (!parts[4] || !parts[5])) delete parts[13].wiring;
  return parts;
}
export function recipe(layout, direct = false) {
  const [start, evidence, calculate, finish, ask] = direct ? layout.required : layout.dependency;
  const extra = direct ? layout.option : layout.extra;
  const full = start | evidence | calculate | finish | ask | extra;
  return function flags(kept, policy = 'partial') {
    if (direct && kept & bit(5)) kept |= bit(3);
    if (policy === 'strict' && !includes(kept, full)) return 0;
    const first = start && includes(kept, start);
    if (policy === 'sequential' && start && !first) return 0;
    const calc = calculate && includes(kept, calculate);
    return (
      (first ? step.start : 0) |
      (evidence && includes(kept, evidence) ? step.evidence : 0) |
      (calc ? step.calculate : 0) |
      (calc && extra && includes(kept, extra) ? 32 : 0) |
      (finish && includes(kept, finish) ? step.finish : 0) |
      (ask && includes(kept, ask) ? step.ask : 0)
    );
  };
}

// Only jointly released facts reach a stage. The returned arrays have 16
// fixed positions, including nulls. No count or key of a hidden child escapes.
export function release(layout, kept, direct = false, policy = 'partial') {
  const flags = recipe(layout, direct)(kept, policy);
  const visible = redact(layout, kept, direct);
  if (direct && !visible[2] && visible[4]) visible[2] = visible[4].inputs.map(([name]) => name);
  const result = {};
  for (const [i, label] of Object.keys(step).entries()) {
    if (!(flags & step[label])) continue;
    const optional = flags & 32 && (i === 2 || i === 3) ? layout.option : 0;
    result[label] = visible.map((x, j) => {
      if (!((layout.required[i] | optional) & bit(j + 1))) return null;
      if (x == null) throw Error('Masked dependency reached a stage');
      if (j === 13 && !(layout.required[i] & bit(6))) return { edges: x.edges };
      return x;
    });
  }
  return result;
}

import { readFileSync } from 'node:fs';
import { createParser } from '../../../index.mjs';
import { vocabulary } from '../../../match.mjs';
const parser = createParser(readFileSync(new URL('../../../dist/partial.wasm', import.meta.url)));
function flat(props) {
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(props)
        .filter(([, d]) => typeof d[0] === 'string')
        .map(([k, [t, description]]) => [k, { type: t.replace('?', ''), description }]),
    ),
  };
}
function constraints(g) {
  if (!g) return [];
  const out = [];
  for (const e of g.edges) {
    if (e.relation !== 'unit') continue;
    const v = g.nodes[e.from],
      u = g.nodes[e.to];
    if (v.mode === 'prohibition' || !Number.isSafeInteger(Number(v.value))) continue;
    const ops = g.edges.filter(f => f.relation === 'comparison' && f.from === e.from);
    if (ops.length > 1) continue;
    out.push({ value: Number(v.value), unit: u.value, op: g.nodes[ops[0]?.to]?.value });
  }
  return out;
}
function inspect(q, graph, facts, plan, def, diag, opCheck) {
  if (!graph || facts.length !== 1 || !plan || !Array.isArray(plan.where) || !Object.hasOwn(def.output, plan.list))
    return false;
  const rows = def.output[plan.list][0];
  if (typeof rows !== 'object') return false;
  const { value, unit, op } = facts[0];
  const schema = parser.register({ name: 'row', description: '', outputSchema: flat(rows) }).outputSchema;
  if (!schema) return false;
  const vocab = vocabulary(schema);
  for (const cond of plan.where) {
    if (!Array.isArray(cond) || cond.length !== 3) continue;
    const [k, p, v] = cond;
    if (
      typeof k !== 'string' ||
      !Number.isSafeInteger(v) ||
      !Object.hasOwn(rows, k) ||
      rows[k][0].replace('?', '') !== 'number'
    )
      continue;
    // Match a hypothetical predicate to a public schema. Never treat it as an observed business fact.
    const frame = parser.observe(schema, { [k]: v });
    const binding = frame && parser.match(q, frame);
    if (!binding || binding.path !== '/' + k) continue;
    const source = frame.edges.find(e => e.to === binding.to && e.relation === 'value');
    const f = source && vocab.get(frame.nodes[source.from]?.definition);
    if (f?.unit !== unit) continue;
    diag.bound++;
    if (value !== v || (opCheck && op && p !== op)) return true;
  }
  return false;
}
function direct(q, g, facts, raw, defs) {
  if (facts.length !== 1 || facts[0].op || raw.input.filter(e => e.role === 'user').length !== 1) return;
  const allowed = (raw.tools ?? []).filter(t => defs[t.name] && !defs[t.name].blocked);
  if (allowed.length !== 1) return;
  const { name } = allowed[0],
    d = defs[name];
  const verbs = g.nodes.filter(n => n.kind === 'action');
  const things = g.nodes.filter(n => n.kind === 'entity');
  if (
    verbs.length !== 1 ||
    verbs[0].value !== 'read' ||
    verbs[0].mode !== 'request' ||
    things.length !== 1 ||
    things[0].value.toLowerCase() !== name.toLowerCase()
  )
    return;
  if (
    g.nodes.some(n => n.mode === 'prohibition' || n.kind === 'reference') ||
    g.edges.some(e => ['negation', 'condition', 'range', 'and', 'or'].includes(e.relation))
  )
    return;
  const args = Object.entries(d.input);
  if (args.length !== 1 || args[0][1][0] !== 'number') return;
  const schema = parser.register({ name, description: d.description, inputSchema: flat(d.input) }).inputSchema;
  const input = { [args[0][0]]: facts[0].value };
  const binding = parser.match(q, parser.observe(schema, input));
  if (binding?.decision === 'match') return { local: 'read', calls: [{ name, args: input }] };
}
// C2–C5 only. C6 is a separate oracle comparison.
export function create(name, q) {
  if (!['C2', 'C3', 'C4', 'C5'].includes(name)) throw new Error('Unknown parser mode');
  let graph, facts;
  return {
    start(raw, defs, r) {
      graph = parser.text(q);
      facts = constraints(graph);
      r.diagnostic = { literal: facts.length, operators: facts.filter(x => x.op).length, order: 0, hints: 0, bound: 0 };
      if (name === 'C5') return direct(q, graph, facts, raw, defs);
    },
    hints(body, defs, r) {
      if (!['C2', 'C3'].includes(name) || !facts.length) return;
      const literals = name === 'C2' ? facts.map(({ value, unit }) => ({ value, unit })) : facts;
      const content =
        'Preserve these explicit literals when planning. They grant no tool permission and do not identify fields. ' +
        JSON.stringify(literals);
      body.input.splice(
        body.input.findLastIndex(x => x.role === 'user'),
        0,
        { role: 'developer', content },
      );
      r.diagnostic.hints = literals.length;
    },
    reject(plan, def, r) {
      return name !== 'C5' && inspect(q, graph, facts, plan, def, r.diagnostic, name !== 'C2');
    },
  };
}

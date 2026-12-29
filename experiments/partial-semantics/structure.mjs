const structural = Object.freeze({ level: 'strong', basis: 'structure' });
const sources = { inputSchema: 'input', outputSchema: 'output' };

function path(base, key) {
  return base + '/' + String(key).replaceAll('~', '~0').replaceAll('/', '~1');
}

function object(x) {
  return x !== null && typeof x === 'object';
}

function scalar(x) {
  return x === null || ['string', 'boolean', 'number'].includes(typeof x);
}

export function graph(source, context = {}) {
  return { source, context: { ...context }, nodes: [], edges: [] };
}

function node(g, kind, value, at, extra = {}) {
  return (
    g.nodes.push({
      kind,
      value,
      anchor: { source: g.source, path: at },
      mode: sources[g.source] ? 'definition' : g.source === 'input' ? 'argument' : 'observation',
      evidence: structural,
      ...extra,
    }) - 1
  );
}

function edge(g, from, relation, to, evidence = structural) {
  g.edges.push({ from, relation, to, evidence });
}

// These are declarations visible to this caller, not proof of validation or authorization.
export function definition(schema, source, context, describe) {
  if (!Object.hasOwn(sources, source) || !object(schema)) return;
  const g = graph(source, context);
  const relation = source === 'inputSchema' ? 'argument' : 'result';
  let incomplete = false;
  function walk(field, key, at, depth) {
    if (!object(field) || depth > 16 || g.nodes.length > 1536) {
      incomplete = true;
      return;
    }
    const ref = typeof field.$ref === 'string' && field.$ref.match(/^#\/(definitions|\$defs)\/([^/~]+)$/);
    const def = ref && Object.hasOwn(schema[ref[1]] ?? {}, ref[2]) ? schema[ref[1]][ref[2]] : field;
    if (!object(def) || (field.$ref && def === field) || def.oneOf || def.anyOf || def.allOf) {
      incomplete = true;
      return;
    }
    const here = def === field ? at : path('/' + ref[1], ref[2]);
    const id = node(g, key === null ? 'entity' : 'property', key, at);
    function add(kind, value, p, rel) {
      if (scalar(value)) edge(g, id, rel, node(g, kind, value, p));
    }
    const label = field.description ?? def.description;
    if (typeof label === 'string' && label) {
      const p = path(field.description === undefined ? here : at, 'description');
      add('value', label, p, 'description');
      const part = describe(label);
      if (part) {
        const offset = g.nodes.length;
        for (const n of part.nodes) {
          const { start, end } = n.anchor;
          edge(
            g,
            id,
            'annotation',
            node(g, n.kind, n.value, p, { anchor: { source, path: p, start, end }, evidence: n.evidence }),
            n.evidence,
          );
        }
        for (const e of part.edges) edge(g, e.from + offset, e.relation, e.to + offset, e.evidence);
      }
    }
    for (const [i, type] of [def.type].flat().entries())
      if (typeof type === 'string') {
        const p = path(here, 'type');
        add('value', type, Array.isArray(def.type) ? path(p, i) : p, 'type');
      }
    for (const k of [
      'minimum',
      'maximum',
      'exclusiveMinimum',
      'exclusiveMaximum',
      'minLength',
      'maxLength',
      'minItems',
      'maxItems',
      'const',
      'format',
    ]) {
      if (Object.hasOwn(def, k)) add('value', def[k], path(here, k), k);
    }
    if (Array.isArray(def.enum)) def.enum.forEach((x, i) => add('value', x, path(path(here, 'enum'), i), 'enum'));
    const children = new Map();
    for (const [name, value] of Object.entries(def.properties ?? {})) {
      const child = walk(value, name, path(path(here, 'properties'), name), depth + 1);
      if (child === undefined) continue;
      children.set(name, child);
      edge(g, id, relation, child);
    }
    for (const name of Array.isArray(def.required) ? def.required : [])
      if (children.has(name)) edge(g, id, 'required', children.get(name));
    for (const [k, list] of Object.entries(def.dependentRequired ?? def.dependencies ?? {})) {
      if (children.has(k) && Array.isArray(list))
        for (const dep of list) if (children.has(dep)) edge(g, children.get(k), 'requires', children.get(dep));
    }
    if (def.items) {
      const child = walk(def.items, null, path(here, 'items'), depth + 1);
      if (child !== undefined) edge(g, id, 'items', child);
    }
    return id;
  }
  walk(schema, null, '', 0);
  if (!incomplete && g.nodes.length <= 2048) return g;
}
// Walk only the declared fields of the visible JSON value. Preserve each array element's path.
export function observe(schema, value, context = {}) {
  if (!schema || !Object.hasOwn(sources, schema.source)) return;
  for (const k of ['tool', 'schema']) if (context[k] !== undefined && context[k] !== schema.context[k]) return;
  const g = graph(sources[schema.source], { ...schema.context, ...context });
  const index = new Map();
  for (const e of schema.edges) {
    if (!index.has(e.from)) index.set(e.from, []);
    index.get(e.from).push(e);
  }
  let overflow = false;
  function visit(i, v, at) {
    if (g.nodes.length > 2048) {
      overflow = true;
      return;
    }
    const f = schema.nodes[i];
    const id = node(g, f.kind, f.value, at, { definition: i });
    if (scalar(v)) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        overflow = true;
        return;
      }
      const state =
        g.source === 'output' &&
        typeof v === 'string' &&
        (index.get(i) ?? []).some(e => e.relation === 'enum' && schema.nodes[e.to].value === v);
      edge(g, id, 'value', node(g, state ? 'state' : 'value', v, at));
    } else if (object(v)) {
      for (const { relation, to } of index.get(i) ?? []) {
        const name = schema.nodes[to].value;
        if (relation === 'items' && Array.isArray(v)) {
          if (v.length > 1024) {
            overflow = true;
            break;
          }
          for (const [j, item] of v.entries()) edge(g, id, 'items', visit(to, item, path(at, j)));
        } else if ((relation === 'argument' || relation === 'result') && !Array.isArray(v) && Object.hasOwn(v, name)) {
          edge(g, id, relation, visit(to, v[name], path(at, name)));
        }
      }
    }
    return id;
  }
  visit(0, value, '');
  if (!overflow && g.nodes.length <= 2048) return g;
}

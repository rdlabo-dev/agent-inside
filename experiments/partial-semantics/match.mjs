function one(xs) {
  return xs.length === 1 ? xs[0] : undefined;
}

function ws(s) {
  return s.trim().toLowerCase();
}

const marker = /[\p{Script=Latin}0-9_]/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function literal(text, phrase) {
  const value = ws(phrase);
  if (!value || (value.length < 2 && marker.test(value))) return;
  const i = text.indexOf(value);
  if (i < 0 || text.indexOf(value, i + 1) !== -1) return;
  const end = i + value.length;
  if (marker.test(value[0]) && i > 0 && marker.test(text[i - 1])) return;
  if (marker.test(value.at(-1)) && end < text.length && marker.test(text[end])) return;
  return { start: encoder.encode(text.slice(0, i)).length, end: encoder.encode(text.slice(0, end)).length };
}

// Keep both terms, including any modifier. The tool supplies the vocabulary.
function variants(role) {
  const result = new Set([role]);
  const english = role.match(/^(\p{Script=Latin}{2,}) of (?:the )?(\p{Script=Latin}{2,})$/iu);
  if (english) result.add(english[2] + ' ' + english[1]);
  const noun = role.match(/^(\p{Script=Latin}{2,}) (\p{Script=Latin}{2,})$/iu);
  if (noun) for (const article of ['', 'the ']) result.add(noun[2] + ' of ' + article + noun[1]);
  const han = role.match(/^(\p{Script=Han}+)[の的](\p{Script=Han}+)$/u);
  if (han) result.add(han[1] + han[2]);
  return result;
}

export function vocabulary(schema) {
  const labels = new Map();
  if (!schema) return labels;
  const edges = new Map();
  for (const e of schema.edges) {
    if (!edges.has(e.from)) edges.set(e.from, []);
    edges.get(e.from).push(e);
  }
  for (const [id, n] of schema.nodes.entries()) {
    if (n.kind !== 'property' || n.evidence.basis !== 'structure') continue;
    const children = edges.get(id) ?? [];
    const select = rel => children.filter(e => e.relation === rel).map(e => schema.nodes[e.to]);
    const description = one(select('description'))?.value;
    const terms = select('annotation');
    let unit = one(terms.filter(n => n.kind === 'unit'));
    const scope = one(terms.filter(n => n.kind === 'property'))?.value;
    let names = new Set([n.value, n.value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')]);
    if (description) {
      const bytes = encoder.encode(description);
      if (unit && /[^\s.)。）]/u.test(decoder.decode(bytes.subarray(unit.anchor.end)))) unit = undefined;
      const stem = unit ? decoder.decode(bytes.subarray(0, unit.anchor.start)) : description;
      const role = stem.replace(/(?:\s+(?:in|en)|を|\s*[(（])\s*$/iu, '').trim();
      if (role) names = variants(role);
    }
    const format = one(select('format'))?.value;
    const types = select('type').map(n => n.value);
    labels.set(id, {
      names: [...names],
      description,
      scope,
      types,
      unit: unit?.value ?? (format === 'time' ? 'clock' : undefined),
    });
  }
  return labels;
}

function constraint(g) {
  if (
    !g ||
    g.nodes.some(
      n => n.mode === 'prohibition' || n.kind === 'reference' || (n.kind === 'time' && !/^\d\d:\d\d$/.test(n.value)),
    )
  )
    return;
  if (g.edges.some(e => ['negation', 'condition', 'range', 'and', 'or'].includes(e.relation))) return;
  const per = g.edges.find(e => e.relation === 'per');
  const terms = [];
  for (const [id, node] of g.nodes.entries()) {
    if (id === per?.to) continue;
    const clock = node.kind === 'time' && /^\d\d:\d\d$/.test(node.value);
    if (node.kind !== 'value' && !clock) continue;
    const prop = rel => one(g.edges.filter(e => e.from === id && e.relation === rel));
    const u = prop('unit');
    const unit = clock ? 'clock' : u && g.nodes[u.to].value;
    if (!unit) continue;
    const cmp = g.nodes[prop('comparison')?.to];
    const basis = per && g.nodes[per.to];
    const scope =
      per?.from === id
        ? basis.kind === 'unit'
          ? basis.value
          : g.nodes[one(g.edges.filter(e => e.relation === 'unit' && e.from === per.to))?.to]?.value
        : undefined;
    const span = [node.anchor];
    if (u) span.push(g.nodes[u.to].anchor);
    if (cmp) span.push(cmp.anchor);
    terms.push({
      id,
      node,
      unit,
      scope,
      start: Math.min(...span.map(a => a.start)),
      end: Math.max(...span.map(a => a.end)),
      op: cmp?.value ?? 'eq',
      postfix: cmp && cmp.anchor.start >= node.anchor.end,
    });
  }
  return one(terms);
}

// One local, explicit role and a single operand. Similar dimensions cannot establish a role.
export function bind(text, utterance, fields, observation, compare) {
  const q = constraint(utterance);
  if (!q || !observation || !fields) return;
  if (observation.source === 'input' && q.op !== 'eq') return;
  // Missing data on a sibling row is not evidence that this is the requested row.
  if (observation.edges.some(e => e.relation === 'items')) return;
  const lowered = text.replace(/[A-Z]/g, c => c.toLowerCase());
  if (
    /(?:not\b|without\b|unless\b|except\b|excepto\b|禁止|ではな|除外|未定|不确定|不是|不要|または|\bor\b|\bo\b|[~〜～–])/iu.test(
      text,
    )
  )
    return;
  const matches = [];
  const bytes = encoder.encode(text);
  // Resolve a unique declared role first. Missing siblings cannot resolve ambiguity.
  for (const [definition, d] of fields) {
    const role = d.names.map(name => literal(lowered, name)).find(Boolean);
    if (!role) continue;
    // The gap may contain only a copula or a connector. An unknown operator cannot stand for equality.
    if (role.start < q.end && q.start < role.end) continue;
    const between = decoder.decode(bytes.subarray(Math.min(role.end, q.end), Math.max(role.start, q.start))).trim();
    if (
      between &&
      !/^(?:is|was|are|to|of|at|as|de|es(?: de)?|a|en|como|:|：|を|は|が|で|に|の|为|是|是否|的|设为)$/iu.test(between)
    )
      continue;
    // A postfix comparison already delimits the operand. Otherwise check for an unparsed suffix.
    if (role.end <= q.start && !q.postfix) {
      const tail = decoder.decode(bytes.subarray(q.end)).trimStart();
      if (tail && !/^(?:[.。！!?？;；，,、]|です|ます|で|に|の|とする|吗|吧)/u.test(tail)) continue;
    }
    matches.push({ definition, d, role });
  }
  const row = one(matches);
  if (!row?.d.unit) return;
  const { definition, d, role } = row;
  const e = one(
    observation.edges.filter(e => e.relation === 'value' && observation.nodes[e.from].definition === definition),
  );
  if (!e) return;
  const b = observation.nodes[e.to];
  if (
    (d.scope === 'total' ? q.scope !== undefined : d.scope !== q.scope) ||
    (d.unit === 'clock' && typeof b.value !== 'string') ||
    (d.unit !== 'clock' && typeof b.value !== 'number')
  )
    return;
  if (!d.types.some(t => t === typeof b.value || (t === 'integer' && Number.isInteger(b.value)))) return;
  const ok = compare(String(b.value), d.unit, q.op, q.node.value, q.unit);
  if (ok === undefined) return;
  return {
    relation: 'binds',
    from: q.id,
    to: e.to,
    path: b.anchor.path,
    term: { source: 'utterance', ...role },
    decision: ok ? 'match' : 'conflict',
    evidence: { level: 'supported', basis: 'lexical' },
  };
}

// Model-facing extensions only. Preserve the host's original tools and schemas.
const names = [
  'list',
  'complete',
  'id',
  'where',
  'logic',
  'basis',
  'sort',
  'take',
  'distinct',
  'aggregate',
  'convert',
  'select',
  'render',
];
const short = ['l', 'c', 'i', 'w', 'j', 'b', 's', 'n', 'd', 'a', 'u', 'p', 'r'];
const inverse = { '=': 'eq', '!=': 'ne', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' };
function array(items = {}) {
  return { type: 'array', items };
}
const str = { type: 'string' };
const fields = [
  str,
  str,
  str,
  array(array()),
  str,
  array(),
  array(),
  { type: 'integer' },
  { type: 'boolean' },
  array(str),
  array(str),
  array(str),
  str,
];
function record(properties, required = []) {
  return { type: 'object', properties, required, additionalProperties: false };
}
export function wireSchema(compact) {
  const [list, complete, id, w, j, b, s, t, d, a, u, p, r] = compact ? short : names;
  const ops = compact ? '= != < <= > >=' : 'eq ne lt lte gt gte',
    dir = compact ? '+|-' : 'asc|desc';
  const description = `Optional result plan. Include for a single read that alone answers the request. Use exact Output keys. Arrays require ${list}:array key, ${complete}:all-pages boolean key, ${id}:row ID key. ${w}:[[key,op,value],...] ops ${ops} in contains (! negates). ${j}:and(default)|or. ${b}:[key,required basis] to check all matches. ${s}:[key,${dir}] then ID asc (also default). ${t}:top N after sort. ${d}:true to deduplicate identical IDs. ${a}:[count] or [sum|min|max|avg,key]. ${u}:[key,fromUnit,toUnit] for exact conversions. Otherwise ${p}:[keys to return, including supporting fields for prose]. ${r} required: scalar for a single value, list for one comma-separated column, table for CSV rows (empty lists/tables yield NONE), model for prose or other formats. Omit unused keys.`;
  return { ...record(Object.fromEntries((compact ? short : names).map((k, i) => [k, fields[i]])), [r]), description };
}
function object(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function parse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
function visible(t, defs, variant) {
  return (
    Object.hasOwn(defs, t.name) &&
    !defs[t.name].blocked &&
    !Object.hasOwn(defs[t.name].input, '_plan') &&
    (variant !== 'B5' || Object.values(defs[t.name].output).some(d => object(d[0])))
  );
}
export function encode(raw, variant, defs) {
  if (!raw.tools?.length || variant === 'B0' || variant === 'B6') return raw;
  const body = structuredClone(raw),
    schema = wireSchema(variant === 'B4');
  if (variant === 'B3') {
    const available = body.tools.map(t => ({ name: t.name, description: t.description, input: t.parameters }));
    const content =
      'Return only one JSON object {"call":{"name":toolName,"input":arguments},"plan":optionalResultPlan} or {"reply":string} when no tool is needed. For dependent reads request the first one only. ' +
      schema.description +
      ' Available tools: ' +
      JSON.stringify(available);
    body.input.splice(
      body.input.findLastIndex(x => x.role === 'user'),
      0,
      { role: 'developer', content },
    );
    body.tools = [];
  } else if (variant === 'B2') {
    if (Object.hasOwn(defs, 'planResult')) return raw;
    body.tools.push({
      type: 'function',
      name: 'planResult',
      description:
        'When a single read can answer the request, call this internal planner in the SAME response as the read. Set source to its exact tool name. It cannot read data.',
      parameters: record({ source: str, plan: schema }, ['source', 'plan']),
      strict: false,
    });
  } else for (const t of body.tools) if (visible(t, defs, variant)) t.parameters.properties._plan = schema;
  return body;
}
export function expand(p) {
  if (!object(p) || Object.keys(p).some(k => !short.includes(k))) return null;
  const result = Object.fromEntries(Object.entries(p).map(([k, v]) => [names[short.indexOf(k)], v]));
  if (Array.isArray(result.where))
    result.where = result.where.map(c => {
      if (!Array.isArray(c) || c.length !== 3 || typeof c[1] !== 'string') return c;
      const [k, op, v] = c;
      if (Object.hasOwn(inverse, op)) return [k, inverse[op], v];
      if (op.startsWith('!') && Object.hasOwn(inverse, op.slice(1))) return [k, '!' + inverse[op.slice(1)], v];
      return c;
    });
  if (Array.isArray(result.sort) && result.sort.length === 2) {
    const [k, d] = result.sort;
    result.sort = [k, d === '+' ? 'asc' : d === '-' ? 'desc' : d];
  }
  return result;
}
export function decode(data, variant, defs) {
  const calls = data.output.filter(o => o.type === 'function_call');
  const plans = [];
  let items = data.output;
  if (variant === 'B3') {
    const envelope = parse(
      items
        .filter(x => x.type === 'message')
        .flatMap(o => o.content.map(c => c.text))
        .join(''),
    );
    if (!object(envelope) || calls.length) return { retry: true };
    if (
      object(envelope.call) &&
      object(envelope.call.input) &&
      typeof envelope.call.name === 'string' &&
      Object.hasOwn(defs, envelope.call.name) &&
      !Object.hasOwn(envelope, 'reply')
    ) {
      const { name, input } = envelope.call;
      items = [
        {
          type: 'function_call',
          id: 'item0',
          call_id: 'call0',
          name,
          arguments: JSON.stringify(input),
          status: 'completed',
        },
      ];
      if ('plan' in envelope) plans.push({ source: name, plan: envelope.plan });
    } else if (typeof envelope.reply === 'string' && envelope.reply.trim() && Object.keys(envelope).length === 1) {
      items = [
        {
          type: 'message',
          id: 'item0',
          role: 'assistant',
          content: [{ type: 'output_text', text: envelope.reply, annotations: [] }],
          status: 'completed',
        },
      ];
    } else return { retry: true };
  } else if (variant === 'B2') {
    if (Object.hasOwn(defs, 'planResult')) return { data, count: 0 };
    items = items.filter(o => {
      if (o.type !== 'function_call' || o.name !== 'planResult') return true;
      plans.push(parse(o.arguments));
      return false;
    });
    if (!items.length) return { retry: true };
  } else {
    items = items.map(o => {
      if (o.type !== 'function_call' || !visible(o, defs, variant)) return o;
      const args = parse(o.arguments);
      if (!object(args) || !Object.hasOwn(args, '_plan')) return o;
      const { _plan, ...actual } = args;
      plans.push({ source: o.name, plan: variant === 'B4' ? expand(_plan) : _plan });
      return { ...o, arguments: JSON.stringify(actual) };
    });
  }
  const reads = items.filter(o => o.type === 'function_call');
  const bound =
    plans.length === 1 &&
    reads.length === 1 &&
    plans[0]?.source === reads[0].name &&
    Object.hasOwn(defs, reads[0].name) &&
    !defs[reads[0].name].blocked;
  return { data: { ...data, output: items }, count: plans.length, proposal: bound ? plans[0] : undefined };
}

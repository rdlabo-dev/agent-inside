// Alternative table-only contract. Host roles are static. The model chooses the calculation.
import { encode as original, decode as parse } from './protocol.mjs';

const field = { type: 'string' };
const compact = {
  type: 'object',
  description:
    'Optional. Use only if this one read fully answers the request with one number or a comma-separated list (NONE if empty). Use exact row keys. Omit field for count, require it otherwise. where is [[field,op,value],...] with eq ne gt gte lt lte, AND by default. For sorting give both by and direction, ties by row ID ascending. Omit unused keys. Otherwise omit the plan.',
  properties: {
    operation: { type: 'string', enum: ['list', 'sum', 'count', 'avg', 'min', 'max'] },
    field,
    where: { type: 'array', items: { type: 'array', items: {} } },
    logic: { type: 'string', enum: ['and', 'or'] },
    by: field,
    direction: { type: 'string', enum: ['asc', 'desc'] },
    take: { type: 'integer' },
  },
  required: ['operation'],
  additionalProperties: false,
};

function originalMode(variant) {
  return variant === 'H' || variant === 'B5L' ? 'B5' : variant;
}

export function encode(raw, variant, definitions) {
  const body = original(raw, originalMode(variant), definitions);
  if (variant === 'H')
    for (const tool of body.tools ?? []) {
      const def = definitions[tool.name];
      if (def?.layout && !def.blocked && !Object.hasOwn(def.input, '_plan') && tool.parameters.properties._plan)
        tool.parameters.properties._plan = compact;
    }
  return body;
}

function bindLayout(plan, layout, variant) {
  if (!layout || !plan || typeof plan !== 'object' || Array.isArray(plan)) return null;
  const { list, id, complete } = layout;
  if (variant === 'B5L') {
    for (const key of ['list', 'id', 'complete'])
      if (Object.hasOwn(plan, key) && plan[key] !== layout[key]) return null;
    return { ...plan, list, id, complete };
  }
  if (Object.keys(plan).some(k => !Object.hasOwn(compact.properties, k))) return null;
  const { operation, field, by, direction, ...constraints } = plan;
  if (!compact.properties.operation.enum.includes(operation)) return null;
  const hasField = Object.hasOwn(plan, 'field');
  if (operation === 'count' ? hasField : !hasField) return null;
  if ((by === undefined) !== (direction === undefined)) return null;
  if (by !== undefined) constraints.sort = [by, direction];
  const result =
    operation === 'list'
      ? { select: [field], render: 'list' }
      : { aggregate: operation === 'count' ? [operation] : [operation, field], render: 'scalar' };
  return { list, id, complete, ...constraints, ...result };
}

export function decode(response, variant, definitions) {
  const decoded = parse(response, originalMode(variant), definitions);
  if (decoded.proposal && (variant === 'B5L' || variant === 'H')) {
    const { source, plan } = decoded.proposal;
    decoded.proposal = { source, plan: bindLayout(plan, definitions[source].layout, variant) };
  }
  return decoded;
}

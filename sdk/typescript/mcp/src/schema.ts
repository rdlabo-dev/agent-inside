import { fromJsonSchema, type JsonSchemaType, type Tool } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';
import { actionErrors } from './result.js';

// Use the SDK's interpreter so validation also works where runtime code generation is disabled.
const validator = new CfWorkerJsonSchemaValidator();

function outputValidator(schema: Tool['outputSchema']) {
  if (!schema) return;
  const validate = validator.getValidator(schema);
  return (data: unknown) => {
    try {
      return validate(data).valid;
    } catch {
      return false;
    }
  };
}

function publicSchema(shape: Tool['outputSchema'], action: boolean): Tool['outputSchema'] {
  if (!action || !shape) return shape;
  // Nesting under anyOf would rebind references to the receipt root.
  if (/"\$(?:ref|dynamicRef|recursiveRef)":/.test(JSON.stringify(shape))) return;
  if (
    shape.type !== 'object' ||
    !shape.properties ||
    typeof shape.properties !== 'object' ||
    'status' in shape.properties ||
    Object.keys(shape).some(
      k => !['$schema', 'type', 'properties', 'required', 'additionalProperties', 'description', 'title'].includes(k),
    )
  )
    return;
  return {
    type: 'object',
    anyOf: [
      {
        ...shape,
        properties: { ...shape.properties, status: { const: 'completed' } },
        required: [...(Array.isArray(shape.required) ? shape.required : []), 'status'],
      },
      {
        properties: {
          status: { enum: ['confirmation_required', 'completed', ...Object.keys(actionErrors)] },
          outputOmitted: { const: true },
        },
        required: ['status'],
        additionalProperties: false,
      },
    ],
  };
}

function mapSchema<T extends object>(source: T, apply: (node: Record<string, unknown>, property: boolean) => void): T {
  const schema = structuredClone(source);
  function visit(node: unknown, reachable = false) {
    if (!node || typeof node !== 'object') return;
    apply(node as Record<string, unknown>, reachable && node !== schema);
    for (const [key, child] of Object.entries(node)) {
      if (['properties', 'patternProperties', 'dependentSchemas', '$defs', 'definitions'].includes(key)) {
        const direct = reachable && key === 'properties';
        for (const field of Object.values(child ?? {})) visit(field, direct);
      } else if (!['default', 'examples', 'example', 'const', 'enum'].includes(key)) {
        visit(child);
      }
    }
  }
  visit(schema, true);
  return schema;
}

export function inputFields(name: string, parameters: object) {
  const headers = new Set<string>();
  const inputSchema = mapSchema(parameters, (node, property) => {
    if (!('x-mcp-header' in node)) return;
    const header = node['x-mcp-header'];
    const error = (reason: string) => new TypeError('Invalid x-mcp-header on ' + name + ' (' + reason + ')');
    if (!property) throw error('expected a direct or nested object property');
    if (typeof header !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header))
      throw error('expected an HTTP field-name token');
    if (node.type !== 'string' && node.type !== 'integer' && node.type !== 'boolean')
      throw error('expected string, integer or boolean');
    if (headers.has(header.toLowerCase())) throw error('duplicate header name');
    if (Object.hasOwn(Object.prototype, name)) throw error('name reserved by the SDK tool registry');
    headers.add(header.toLowerCase());
  }) as Tool['inputSchema'] & JsonSchemaType;
  // Core owns argument validation and transforms. The SDK needs the wire
  // shape for its HTTP header checks before it invokes the callback.
  const input = headers.size ? fromJsonSchema(inputSchema, validator) : undefined;
  return { inputSchema, input };
}

export function outputFields(outputSchema: Tool['outputSchema'], action: boolean) {
  const shape = publicSchema(outputSchema, action);
  let portable = true;
  const schema =
    shape &&
    mapSchema(shape, node => {
      if (typeof node.multipleOf !== 'number') return;
      // SDK validators disagree on decimal divisors. For whole divisors the
      // equivalent integer type prevents tolerance from admitting fractions.
      if (!Number.isSafeInteger(node.multipleOf)) portable = false;
      else if (node.type === 'number') node.type = 'integer';
      else if (node.type !== 'integer') portable = false;
    });
  return { outputSchema: portable ? schema : undefined, validate: outputValidator(schema) };
}

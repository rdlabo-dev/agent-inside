import type { Schema, Output } from './types.js';

export function jsonSchema(schema: Schema, io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('Model calls require Standard JSON Schema');
  return converter[io]({ target: io === 'input' ? 'draft-07' : 'draft-2020-12' });
}

export async function validate<S extends Schema>(schema: S, value: unknown): Promise<Output<S>> {
  // Zod probes synchronous validation first, which runs async transforms twice.
  if (schema['~standard'].vendor === 'zod' && 'parseAsync' in schema && typeof schema.parseAsync === 'function')
    return schema.parseAsync(value);
  const result = await schema['~standard'].validate(value);
  if (result.issues) throw new TypeError(result.issues.map(issue => issue.message).join(', '));
  return result.value as Output<S>;
}

// Keep transformed values local while Rust and the reviewer see the original proposal.
export class CheckedInput {
  constructor(
    readonly schema: Schema,
    readonly value: unknown,
  ) {}
}

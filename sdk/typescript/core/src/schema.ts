import type { Schema, Output } from './types.js';

// JSON.parse accepts 1e999 as Infinity and JSON.stringify converts it to null.
export function finiteNumber(_key: string, value: unknown) {
  // JSON.stringify unboxes Number objects after calling the replacer.
  if (
    value !== null &&
    typeof value === 'object' &&
    (Symbol.toStringTag in value || Object.prototype.toString.call(value) === '[object Number]')
  ) {
    // A custom tag can mask a boxed number or make a plain object resemble one.
    try {
      Number.prototype.valueOf.call(value);
    } catch {
      return value;
    }
    value = +value;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Expected finite JSON numbers');
  return value;
}

// Providers may have already parsed and reserialized a rounded identifier.
export function modelNumber(key: string, value: unknown) {
  value = finiteNumber(key, value);
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new TypeError('Expected a safe integer');
  return value;
}

export function jsonSchema(schema: Schema, io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('Model calls require Standard JSON Schema');
  return converter[io]({ target: io === 'input' ? 'draft-07' : 'draft-2020-12' });
}

export async function check(schema: Schema, value: unknown) {
  // Zod probes synchronous validation first, which runs async transforms twice.
  if (
    schema['~standard'].vendor === 'zod' &&
    'safeParseAsync' in schema &&
    typeof schema.safeParseAsync === 'function'
  ) {
    const result = await schema.safeParseAsync(value);
    return result.success
      ? { value: result.data as unknown }
      : { issues: result.error.issues as { message: string }[], error: result.error as Error };
  }
  return schema['~standard'].validate(value);
}

export async function validate<S extends Schema>(schema: S, value: unknown): Promise<Output<S>> {
  const result = await check(schema, value);
  if (result.issues && 'error' in result) throw result.error;
  if (result.issues) throw new TypeError(result.issues.map(issue => issue.message).join(', '));
  return result.value as Output<S>;
}

// Validators may clone composite inputs. Compare their JSON structure without serializing transformed values.
export function unchanged(raw: unknown, parsed: unknown): boolean {
  if (Object.is(raw, parsed)) return true;
  if (!raw || !parsed || typeof raw !== 'object' || typeof parsed !== 'object') return false;
  if (Array.isArray(raw) !== Array.isArray(parsed) || Object.getPrototypeOf(raw) !== Object.getPrototypeOf(parsed))
    return false;
  return (
    Object.keys(raw).length === Object.keys(parsed).length &&
    Object.entries(raw).every(
      ([key, value]) => Object.hasOwn(parsed, key) && unchanged(value, (parsed as Record<string, unknown>)[key]),
    )
  );
}

// Keep transformed values local while Rust sees the original proposal.
export class CheckedInput {
  constructor(
    readonly schema: Schema,
    readonly value: unknown,
  ) {}
}

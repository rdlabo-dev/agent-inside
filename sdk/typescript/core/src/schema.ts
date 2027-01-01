import type { Schema, Output } from './types.js';
import type { core, ZodObject, ZodType } from 'zod';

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

// For flat, unannotated scalars, a definition and its references cost more than the fields.
function plainFields(schema: ZodType) {
  const def = schema.def as core.$ZodTypes['_zod']['def'];
  if (def?.type !== 'object' || (def.catchall && def.catchall._zod.def.type !== 'never')) return false;
  return Object.values(def.shape).every(node => {
    const field = node as ZodType;
    return (
      ['string', 'number', 'boolean'].includes(field.type) &&
      !field.def.checks?.length &&
      !('format' in field.def) &&
      typeof field.meta === 'function' &&
      !field.meta()
    );
  });
}

export function jsonSchema(schema: Schema, io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('Model calls require Standard JSON Schema');
  const target = io === 'input' ? 'draft-07' : 'draft-2020-12';
  const refs = io === 'input' && schema['~standard'].vendor === 'zod' && !plainFields(schema as ZodType);
  const result = converter[io]({ target, libraryOptions: refs ? { reused: 'ref' } : undefined });
  // Zod repeats the requested dialect in the model's output description.
  if (
    io === 'output' &&
    schema['~standard'].vendor === 'zod' &&
    result.$schema === 'https://json-schema.org/draft/2020-12/schema'
  ) {
    const { $schema, ...output } = result;
    return output;
  }
  return result;
}

// Snapshot what the provider would serialize under responseFormat.schema.
// A custom schema may deliberately hide app-only properties in toJSON.
export function answerSchema(answer: Schema) {
  const schema = jsonSchema(answer, 'input');
  if (schema.type !== 'object') throw new TypeError('Expected object output');
  const wire = JSON.parse(JSON.stringify({ schema })).schema;
  if (wire?.type !== 'object') throw new TypeError('Expected object output');
  return JSON.stringify(wire);
}

// Use one schema for validation and the model/MCP description. Zod objects silently
// strip unknown fields unless they have a catchall (including strict and loose).
export function toolInput<S extends Schema>(schema: S): S {
  if (schema['~standard'].vendor !== 'zod') return schema;
  if (!('def' in schema && 'clone' in schema))
    return 'strict' in schema && typeof schema.strict === 'function' ? schema.strict() : schema;
  const original = schema as S & ZodType;
  // Only a top-level object overrides an explicit catchall. A recursive child keeps it.
  const root = 'catchall' in original.def && original.def.catchall ? original.clone() : original;

  const inputs = new WeakMap<core.$ZodType, core.$ZodType>();
  let rejectUnknown: core.$ZodType | undefined;
  function visit(node: core.$ZodType): core.$ZodType {
    const cached = inputs.get(node);
    if (cached) return cached;
    const source = node as ZodType;
    const def = source.def as core.$ZodTypes['_zod']['def'];
    if (!def || typeof source.clone !== 'function') return node;
    const closeRoot = node === root && def.type === 'object' && typeof (source as ZodObject).strict === 'function';
    let fields: typeof def;
    if (def.type === 'object') {
      // Some Zod versions read the whole shape in strict(). Keep forward references lazy.
      const object = source as ZodObject;
      const catchall = closeRoot ? undefined : def.catchall;
      if (!catchall) rejectUnknown ??= object.clone({ type: 'object', shape: {} }).strict?.().def.catchall;
      let shape: core.$ZodShape;
      fields = {
        type: def.type,
        checks: def.checks,
        error: def.error,
        catchall: catchall ? visit(catchall) : rejectUnknown,
        get shape() {
          const entries = def.shape;
          return (shape ??= Object.fromEntries(
            Reflect.ownKeys(entries).map(key => [key, visit(entries[key as string])]),
          ));
        },
      };
    } else if (def.type === 'catch') {
      // A new validation error would silently select the app's fallback.
      return node;
    } else if ('innerType' in def) {
      const innerType = visit(def.innerType);
      if (innerType === def.innerType) return node;
      // Spreading a default would evaluate its factory at tool registration.
      fields = Object.defineProperties({} as typeof def, Object.getOwnPropertyDescriptors(def));
      fields.innerType = innerType;
    } else if (def.type === 'array') fields = { ...def, element: visit(def.element) };
    else if (def.type === 'pipe') {
      // Preprocessing feeds a schema. A normal transform consumes its input schema.
      const side = (def.in as ZodType).type === 'transform' ? 'out' : 'in';
      fields = { ...def, [side]: visit(def[side]) };
    } else if (def.type === 'union') fields = { ...def, options: def.options.map(visit) };
    else if (def.type === 'tuple') fields = { ...def, items: def.items.map(visit), rest: def.rest && visit(def.rest) };
    else if (def.type === 'record') fields = { ...def, valueType: visit(def.valueType) };
    else if (def.type === 'lazy')
      fields = { type: def.type, getter: () => visit(def.getter()), checks: def.checks, error: def.error };
    else return node;
    // A parent link would let JSON Schema reference the original, permissive shape.
    const copy = source.clone(fields);
    // Root metadata must not reopen the argument list. Never copy a registry id.
    const { id: _id, ...meta } = source.meta?.() ?? {};
    let input = copy;
    if (closeRoot) {
      if (source.description !== undefined) input = copy.describe(source.description);
    } else if (Object.keys(meta).length) input = copy.meta(meta);
    inputs.set(node, input);
    return input;
  }
  return visit(root) as S & ZodType;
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

// Standard Schema defines paths but leaves error codes to individual validators.
export function validationIssue(issue?: { readonly message: string }) {
  if (!issue || !('path' in issue) || !Array.isArray(issue.path) || issue.path.length > 8) return {};
  const path = issue.path.map(part => {
    const key = part && typeof part === 'object' ? part.key : part;
    return (typeof key === 'string' && !/\p{Surrogate}/u.test(key)) || typeof key === 'number' ? key : null;
  });
  const code = 'code' in issue ? issue.code : undefined;
  if (code === 'invalid_type') return { path, kind: 'type' };
  if (code === 'invalid_format') return { path, kind: 'format' };
  if (code === 'invalid_value') return { path, kind: 'choice' };
  if (code === 'too_big' || code === 'too_small') return { path, kind: 'range' };
  return { path };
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

// Copy own data properties without invoking accessors or toJSON. Action arguments
// may include dates or optional undefined fields. Plugin replies are bounded JSON.
export function snapshot<T>(input: T, jsonBudget?: number, maxDepth = 3): T {
  const active = new Set<object>();
  function copy(value: unknown): unknown {
    if (jsonBudget !== undefined) {
      jsonBudget -= typeof value === 'string' ? value.length + 2 : 1;
      // Allow extra depth for JSON values in plugin replies. Reject oversized
      // arrays before allocating an array of property names for the copy.
      if (
        jsonBudget < 0 ||
        active.size > maxDepth ||
        (Array.isArray(value) && value.length > jsonBudget) ||
        (typeof value === 'string' && /\p{Surrogate}/u.test(value))
      )
        throw new TypeError('Invalid plugin result');
    }
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      return value;
    if (!value || typeof value !== 'object' || active.has(value)) throw new TypeError('Expected JSON input');
    const proto = Object.getPrototypeOf(value);
    const keys = Reflect.ownKeys(value);
    if (jsonBudget === undefined && proto === Date.prototype && !keys.length) {
      const time = Date.prototype.getTime.call(value);
      if (Number.isFinite(time)) return new Date(time);
    }
    active.add(value);
    const field = (key: string) => {
      if (jsonBudget !== undefined && !Array.isArray(value)) {
        jsonBudget -= key.length + 3;
        if (jsonBudget < 0 || /\p{Surrogate}/u.test(key)) throw new TypeError('Invalid plugin result');
      }
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (!d?.enumerable || !('value' in d)) throw new TypeError('Expected JSON input');
      return d.value;
    };
    let result;
    if (Array.isArray(value) && proto === Array.prototype && keys.length === value.length + 1) {
      result = Array.from({ length: value.length }, (_, i) => copy(field(String(i))));
    } else if ((proto === Object.prototype || proto === null) && keys.every(key => typeof key === 'string')) {
      const entries = keys.sort().flatMap(key => {
        const item = field(key);
        return jsonBudget === undefined && item === undefined ? [] : [[key, copy(item)]];
      });
      result = Object.fromEntries(entries);
    } else throw new TypeError('Expected JSON input');
    active.delete(value);
    return result;
  }
  return copy(input) as T;
}

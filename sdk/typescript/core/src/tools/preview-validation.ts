import { policy } from '../wasm.js';
import { encode } from '../utils/json.js';

type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };
type Change =
  | { readonly before: JsonValue; readonly after?: JsonValue }
  | { readonly before?: JsonValue; readonly after: JsonValue };

/** A read-only account of the effects the host can commit at this revision. */
export interface ToolPreview {
  readonly revision: string;
  readonly summary: string;
  readonly changes: Readonly<Record<string, Change>>;
  readonly warnings?: readonly string[];
}

type Display = Omit<ToolPreview, 'revision'>;

function snapshotPreview(value: unknown, withRevision: boolean) {
  // Only inspect data descriptors. Never execute getters or toJSON during approval.
  const json = encode(value);
  if (!policy(json).valid_preview(withRevision))
    throw new TypeError(withRevision ? 'Invalid tool preview' : 'Invalid preview display');
  return JSON.parse(json);
}

export function validatePreview(value: unknown): ToolPreview {
  return snapshotPreview(value, true);
}

export function validateDisplay(value: unknown): Display {
  return snapshotPreview(value, false);
}

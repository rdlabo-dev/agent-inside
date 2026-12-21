import { canonicalJson } from '../utils/json.js';
import { AccessRevoked, available, type Availability } from './contract.js';
import type { ToolContext } from '../types/tool.js';
import type { ToolPreview } from './preview-validation.js';
export type { ToolPreview } from './preview-validation.js';

export type HostApproval = NonNullable<import('./adapter.js').InvocationOptions<ToolPreview>['consumeApproval']>;

/** Whether the host must obtain confirmation before executing this action. */
type ApprovalRequirement = 'required' | 'not_required';
type Requirement<I, C> = (input: I, context: ToolContext<C>) => ApprovalRequirement | Promise<ApprovalRequirement>;
type Preview<I, C> = (input: I, context: ToolContext<C>) => ToolPreview | Promise<ToolPreview>;

/** A dynamic requirement may request approval, so it must always have a preview. */
export type ActionPolicy<I, C> =
  | { approval: 'not_required'; preview?: Preview<I, C>; previewInChat?: never }
  /** Show the change only when asking for approval. Use previewInChat instead to also answer quotes. */
  | { approval?: Requirement<I, C>; preview: Preview<I, C>; previewInChat?: never }
  /** Explicitly share the display as a read-only chat tool. */
  | { approval?: Requirement<I, C>; previewInChat: Preview<I, C>; preview?: never };

// The validated snapshot is already JSON. Only protocol bindings need its schema.
export function displaySchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    required: ['summary', 'changes'],
    additionalProperties: false,
    properties: {
      summary: { type: 'string' },
      changes: {
        type: 'object',
        propertyNames: { type: 'string' },
        additionalProperties: {
          anyOf: [
            {
              type: 'object',
              properties: { before: {}, after: {} },
              required: ['before'],
              additionalProperties: false,
            },
            { type: 'object', properties: { after: {} }, required: ['after'], additionalProperties: false },
          ],
        },
      },
      warnings: { type: 'array', items: { type: 'string' } },
    },
  };
}

export async function inspectAction<I, C>(
  options: ActionPolicy<I, C> & { enabled?: Availability<C> },
  args: I,
  request: ToolContext<C>,
) {
  const validator = options.preview && (await import('./preview-validation.js'));
  request.abortSignal?.throwIfAborted();
  if (!available(options.enabled, request.context)) throw new AccessRevoked();
  const requirement =
    typeof options.approval === 'function'
      ? await options.approval(structuredClone(args), { ...request })
      : (options.approval ?? 'required');
  request.abortSignal?.throwIfAborted();
  if (requirement !== 'required' && requirement !== 'not_required') throw new TypeError('Invalid approval requirement');
  const preview =
    options.preview && validator!.validatePreview(await options.preview(structuredClone(args), { ...request }));
  request.abortSignal?.throwIfAborted();
  return { requirement, preview };
}

// A stateless equality check for direct callers. Never use it as approval evidence.
export const expectedHash = Symbol('expected preview hash');
export class PreviewMismatch extends Error {}

export async function previewHash(name: string, input: unknown, inspection: Awaited<ReturnType<typeof inspectAction>>) {
  const bytes = new TextEncoder().encode(canonicalJson([name, input, inspection.requirement, inspection.preview]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

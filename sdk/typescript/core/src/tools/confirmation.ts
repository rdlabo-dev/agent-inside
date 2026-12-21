import type { Pending } from '../types/approval.js';
import { jsonSnapshot, canonicalJson } from '../utils/json.js';
import writePolicy from './write-policy.js';
import type { ToolCall, ToolContext } from '../types/tool.js';
import type { ToolPreview } from './preview.js';

export class RenewApproval extends Error {
  constructor(readonly preview: ToolPreview) {
    super('Approval target changed');
  }
}

export const writeBoundary = new WeakMap<
  object,
  {
    expiresAt: number;
    release(): Promise<void>;
    claim(): Promise<string>;
    complete(): Promise<void>;
  }
>();
// Validate before normalizing. Storage keeps the original key order for v1 readers.
export function approvalKey(value: unknown) {
  return canonicalJson(jsonSnapshot(value));
}

export class Pause extends Error {
  constructor(
    readonly nameOfTool: string,
    readonly input: string,
    readonly args: string,
    readonly confirmation: ToolPreview,
  ) {
    super('Awaiting confirmation');
  }
}

type Resolution = keyof typeof writePolicy.reconcile;
type Receipt = Resolution | { status: 'completed'; text?: string };
export function resolveWrite(receipt: Receipt) {
  let status: Resolution;
  let text: string | undefined;
  if (typeof receipt === 'string') status = receipt;
  else {
    if (!receipt || Array.isArray(receipt) || !Object.hasOwn(receipt, 'status') || receipt.status !== 'completed')
      return { state: 'conflict' } as const;
    status = 'completed';
    text = Object.hasOwn(receipt, 'text') ? receipt.text : undefined;
    if (text !== undefined && (typeof text !== 'string' || !text.trim())) return { state: 'conflict' } as const;
  }
  return {
    state: Object.hasOwn(writePolicy.reconcile, status) ? writePolicy.reconcile[status] : 'conflict',
    text,
  } as const;
}
export type Reconcile<C> = (request: {
  idempotencyKey: string;
  context: C;
  abortSignal?: AbortSignal;
}) => Receipt | Promise<Receipt>;
// Only the registered operation itself carries these host capabilities.
export interface OperationDetails {
  implicit?: true;
  preview?: (call: ToolCall, ctx: unknown) => Promise<{ preview: Omit<ToolPreview, 'revision'>; hash: string }>;
  reconcile?: Reconcile<unknown>;
  resume?: (
    command: Pending & { preview: ToolPreview },
    context: ToolContext<unknown>,
    claim: () => Promise<void>,
    start: () => void,
  ) => Promise<string | false>;
}
export const operationDetails = new WeakMap<object, OperationDetails>();

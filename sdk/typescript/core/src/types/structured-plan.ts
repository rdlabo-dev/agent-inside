import type { StructuredQuery } from './provider.js';
import type { TurnTool } from './turn.js';

export interface StructuredStep {
  readonly context?: object;
  readonly abortSignal?: AbortSignal;
}

export type DialogueMessage = { role: 'user' | 'assistant'; content: string };
type Tool = { operationKind?: import('../tools/contract.js').ToolKind } & StructuredQuery['tools'][number] &
  TurnTool<StructuredStep>;
export interface StructuredPlan {
  /** Tools offered for this selection. */
  tools: readonly Tool[];
  /** Step instructions for this turn. */
  instructions?: string;
  // Complete dialogue including the latest user message.
  dialogue: readonly DialogueMessage[];
}

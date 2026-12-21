import type { ModelMessage } from 'ai';
import type { ToolCall, BoundOptions } from './tool.js';

// Internal model state for a single inference step.
export interface ModelContext {
  context?: object;
  messages: ModelMessage[];
  abortSignal?: AbortSignal;
}

// Bound session operation. Entries without execution are offer-only.
export interface AssistantTool extends BoundOptions {
  name: string;
  description: string;
  parameters: object;
  strict?: boolean;
  validate?(call: ToolCall): boolean | Promise<boolean>;
  execute?(call: ToolCall, context: ModelContext): Promise<unknown>;
}

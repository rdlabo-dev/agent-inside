export type Interrupt = {
  expiresAt: number;
  summary: string;
  changes: Record<string, unknown>;
  warnings?: string[];
};
export type Result<T = unknown> = {
  output?: T;
  totalTokens?: number;
  threadId?: string;
  finishReason: 'completed' | 'interrupted' | 'thread_conflict' | 'outcome_unknown' | 'error' | 'max_steps' | 'limit';
  text: string | null;
} & (
  | { interrupt: Interrupt; actionId: string; actionStatus?: never }
  | { interrupt?: never; actionId: string; actionStatus: 'completed' | 'declined' | 'not_executed' }
  | { interrupt?: never; actionId?: never; actionStatus?: never }
);

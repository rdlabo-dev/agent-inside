export type Interrupt = {
  interruptId: string;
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
  interrupt?: Interrupt;
  actionStatus?: 'completed' | 'declined' | 'not_executed';
};

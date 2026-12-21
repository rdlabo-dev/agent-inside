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
  text: string | null;
} & (
  | { finishReason: 'interrupted'; interrupt: Interrupt; actionId: string; actionStatus?: never }
  | {
      finishReason: 'completed';
      interrupt?: never;
      actionId: string;
      actionStatus: 'completed' | 'declined' | 'not_executed';
    }
  | {
      finishReason: 'completed' | 'thread_conflict' | 'outcome_unknown' | 'error' | 'max_steps' | 'limit';
      interrupt?: never;
      actionId?: never;
      actionStatus?: never;
    }
);

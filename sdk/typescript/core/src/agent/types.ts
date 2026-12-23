import type { runtime } from '../runtime.js';
import type {
  RunAccess,
  Proposal,
  ProposalControls,
  HasKnownAction,
  Result,
  Cancellation,
  DecisionInput,
  Store,
  Question,
  Initial,
  ObjectSchema,
  Output,
} from '../types.js';

type Runtime<C extends object> = ReturnType<typeof runtime<C>>;

type Thread<C extends object> = ReturnType<Runtime<C>['thread']>;

type ReadThread<C extends object> = Pick<Thread<C>, 'id' | 'run'>;

export type Chat<C extends object, T = ReadThread<C>> = Pick<Runtime<C>, 'handle'> & {
  run<O extends ObjectSchema = ObjectSchema>(
    question: Question,
    ...options: RunAccess<C, Initial<O>>
  ): Promise<Result<Output<O>>>;
  thread(options?: { id?: string }): T;
} & (T extends Thread<C>
    ? Pick<Runtime<C>, 'restore'> & {
        run(decision: DecisionInput, ...options: RunAccess<C, Cancellation & Store>): Promise<Result>;
      }
    : unknown);

export type Direct<C extends object, T> = Pick<Runtime<C>, 'handle' | 'restore'> & {
  run(proposal: Proposal<T>, ...options: RunAccess<C, ProposalControls>): Promise<Result>;
  run(decision: DecisionInput, ...options: RunAccess<C, Cancellation & Store>): Promise<Result>;
  thread(options: { id: string }): Omit<Thread<C>, 'run'>;
};

export type ChatThread<C extends object, T> =
  HasKnownAction<T> extends true ? Thread<C> : ReadThread<C> & Partial<Thread<C>>;

import type { runtime } from '../runtime.js';
import type { RunAccess, Proposal, HasKnownAction, Result, ProposalControls } from '../types.js';

type Runtime<C extends object> = ReturnType<typeof runtime<C>>;

type Thread<C extends object> = ReturnType<Runtime<C>['thread']>;

type ReadThread<C extends object> = Pick<Thread<C>, 'id' | 'run'>;

export type Chat<C extends object, T = ReadThread<C>> = Pick<Runtime<C>, 'run' | 'handle'> & {
  thread(options?: { id?: string }): T;
};

export type Direct<C extends object, T> = Pick<Runtime<C>, 'handle'> & {
  run(proposal: Proposal<T>, ...options: RunAccess<C, ProposalControls>): Promise<Result>;
  thread(options: { id: string }): Omit<Thread<C>, 'run'>;
};

export type ChatThread<C extends object, T> =
  HasKnownAction<T> extends true ? Thread<C> : ReadThread<C> & Partial<Thread<C>>;

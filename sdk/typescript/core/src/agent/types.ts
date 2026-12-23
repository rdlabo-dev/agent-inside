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
  Controls,
  HttpControls,
  ObjectSchema,
  Output,
} from '../types.js';

type Runtime<C extends object> = ReturnType<typeof runtime<C>>;

type Decisions<C extends object> = Pick<Runtime<C>, 'restore'> & {
  run(decision: DecisionInput, ...options: RunAccess<C, Cancellation & Store>): Promise<Result>;
};

type Endpoint<C extends object, S> = {
  handle(request: Request, ...options: RunAccess<C, HttpControls & S>): Promise<Response>;
};

type RequiredStore<T> = [T] extends [never] ? unknown : HasKnownAction<T> extends true ? Store : unknown;

export type Chat<C extends object, T = never> = Endpoint<C, RequiredStore<T>> & {
  run<O extends ObjectSchema = ObjectSchema>(
    question: string,
    ...options: RunAccess<C, Initial<O> & RequiredStore<T>>
  ): Promise<Result<Output<O>>>;
  run<O extends ObjectSchema = ObjectSchema>(
    question: Question,
    ...options: RunAccess<C, Controls<O> & Store & { prior?: never }>
  ): Promise<Result<Output<O>>>;
} & ([T] extends [never]
    ? unknown
    : HasKnownAction<T> extends true
      ? Decisions<C>
      : Partial<Pick<Runtime<C>, 'restore'>>);

export type Direct<C extends object, T> = Endpoint<C, Store> &
  Decisions<C> & {
    run(proposal: Proposal<T>, ...options: RunAccess<C, ProposalControls>): Promise<Result>;
  };

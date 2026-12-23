import type { runtime } from '../runtime.js';
import type {
  RunAccess,
  Read,
  HasKnownAction,
  Result,
  Cancellation,
  DecisionInput,
  Store,
  Initial,
  Controls,
  HttpControls,
  ObjectSchema,
  Output,
} from '../types.js';

type Runtime<C extends object> = ReturnType<typeof runtime<C>>;

type Decisions<C extends object> = Pick<Runtime<C>, 'restore'> & {
  run(...options: RunAccess<C, DecisionInput & Cancellation & Store>): Promise<Result>;
};

type Endpoint<C extends object, S> = {
  handle(request: Request, ...options: RunAccess<C, HttpControls & S>): Promise<Response>;
};

type RequiredStore<T> = [T] extends [never] ? unknown : HasKnownAction<T> extends true ? Store : unknown;

export type Chat<C extends object, T = never> = Endpoint<C, RequiredStore<T>> & {
  run<O extends ObjectSchema = never>(
    question: string,
    ...options: RunAccess<C, Initial<O> & RequiredStore<T> & { threadId?: never }>
  ): Promise<Result<[O] extends [never] ? string : Output<O>>>;
  run<O extends ObjectSchema = never>(
    question: string,
    ...options: RunAccess<C, Controls<O> & Store & { threadId?: string | undefined; prior?: never }>
  ): Promise<Result<[O] extends [never] ? string : Output<O>>>;
} & ([T] extends [Record<string, Read<C>>] ? unknown : Decisions<C>);

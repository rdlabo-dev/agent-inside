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

type Decisions<C extends object> = {
  restore(threadId: string, ...options: RunAccess<C, Store>): Promise<Result | null>;
  run(...options: RunAccess<C, DecisionInput & Cancellation & Store>): Promise<Result>;
};

type Endpoint<C extends object, S> = {
  handle(request: Request, ...options: RunAccess<C, HttpControls & S>): Promise<Response>;
};

type RequiredStore<T> = [T] extends [never] ? unknown : HasKnownAction<T> extends true ? Store : unknown;

type Question<T, O extends ObjectSchema> =
  | (Initial<O> & RequiredStore<T> & { threadId?: never })
  | (Controls<O> & Store & { threadId?: string | undefined; prior?: never });

export type Chat<C extends object, T = never> = Endpoint<C, RequiredStore<T>> & {
  run<O extends ObjectSchema>(
    question: string,
    ...options: RunAccess<C, Question<T, O> & { output: O }>
  ): Promise<Result<Output<O>>>;
  run(question: string, ...options: RunAccess<C, Question<T, never>>): Promise<Result>;
} & ([T] extends [Record<string, Read<C>>] ? unknown : Decisions<C>);

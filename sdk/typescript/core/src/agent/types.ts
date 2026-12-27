import type {
  RunAccess,
  Read,
  HasKnownAction,
  Result,
  Usage,
  Restored,
  StreamResult,
  Cancellation,
  DecisionInput,
  Store,
  ThreadSelection,
  Controls,
  HttpControls,
  ObjectSchema,
  Output,
} from '../types.js';

type Decisions<C extends object> = {
  run(...options: RunAccess<C, DecisionInput & Cancellation & Store>): Promise<Result & { usage: Usage }>;
};

type Endpoint<C extends object, S> = {
  handle(request: Request, ...options: RunAccess<C, HttpControls & S>): Promise<Response>;
};

type RequiredStore<T> = [T] extends [never] ? unknown : HasKnownAction<T> extends true ? Store : unknown;

type Question<T, O extends ObjectSchema> = Controls<O> &
  ((RequiredStore<T> & { threadId?: never; newThreadId?: never }) | (Store & ThreadSelection));

export type Chat<C extends object, T = never> = Endpoint<C, RequiredStore<T>> & {
  restore<O extends ObjectSchema>(
    threadId: string,
    ...options: RunAccess<C, Store & { output: O }>
  ): Promise<Restored<Output<O>> & { usage: Usage }>;
  restore(threadId: string, ...options: RunAccess<C, Store & { output?: never }>): Promise<Restored & { usage: Usage }>;
  run<O extends ObjectSchema>(
    question: string,
    ...options: RunAccess<C, Question<T, O> & { output: O }>
  ): Promise<Result<Output<O>> & { usage: Usage }>;
  run(question: string, ...options: RunAccess<C, Question<T, never>>): Promise<Result & { usage: Usage }>;
  stream<O extends ObjectSchema>(
    question: string,
    ...options: RunAccess<C, Question<T, O> & { output: O }>
  ): Omit<StreamResult, 'result'> & { result: Promise<Result<Output<O>> & { usage: Usage }> };
  stream(
    question: string,
    ...options: RunAccess<C, Question<T, never>>
  ): Omit<StreamResult, 'result'> & { result: Promise<Result & { usage: Usage }> };
} & ([T] extends [Record<string, Read<C>>] ? unknown : Decisions<C>);

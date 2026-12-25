import type {
  RunAccess,
  Read,
  HasKnownAction,
  Result,
  Restored,
  StreamResult,
  Cancellation,
  DecisionInput,
  Store,
  Controls,
  HttpControls,
  ObjectSchema,
  Output,
} from '../types.js';

type Decisions<C extends object> = {
  run(...options: RunAccess<C, DecisionInput & Cancellation & Store>): Promise<Result>;
};

type Endpoint<C extends object, S> = {
  handle(request: Request, ...options: RunAccess<C, HttpControls & S>): Promise<Response>;
};

type RequiredStore<T> = [T] extends [never] ? unknown : HasKnownAction<T> extends true ? Store : unknown;

type Question<T, O extends ObjectSchema> = Controls<O> &
  ((RequiredStore<T> & { threadId?: never }) | (Store & { threadId?: string | undefined }));

type StreamQuestion<T, O extends ObjectSchema> = Omit<Controls<O>, 'onProgress'> &
  ((RequiredStore<T> & { threadId?: never }) | (Store & { threadId?: string | undefined }));

export type Chat<C extends object, T = never> = Endpoint<C, RequiredStore<T>> & {
  restore(threadId: string, ...options: RunAccess<C, Store>): Promise<Restored>;
  run<O extends ObjectSchema>(
    question: string,
    ...options: RunAccess<C, Question<T, O> & { output: O }>
  ): Promise<Result<Output<O>>>;
  run(question: string, ...options: RunAccess<C, Question<T, never>>): Promise<Result>;
  stream<O extends ObjectSchema>(
    question: string,
    ...options: RunAccess<C, StreamQuestion<T, O> & { output: O }>
  ): StreamResult<Output<O>>;
  stream(question: string, ...options: RunAccess<C, StreamQuestion<T, never>>): StreamResult;
} & ([T] extends [Record<string, Read<C>>] ? unknown : Decisions<C>);

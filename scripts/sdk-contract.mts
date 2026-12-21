// Instantiate the public generics for a caller without required context.
// Project host services out at their boundary (see docs/sdk-differences.md).
import type { Agent, Thread } from '../sdk/typescript/core/src/index.js';
import type { AgentOptions } from '../sdk/typescript/core/src/server.js';

type First<F> = F extends { (...args: infer A): infer R; (...args: never[]): unknown } ? [A, Awaited<R>] : never;
type Text<F extends Agent['run'] | Thread['run']> = NonNullable<Parameters<F>[1]>;
type Options<F extends Agent['run'] | Thread['run']> = Omit<Text<F>, 'signal' | 'output'> &
  Partial<Pick<First<F>[0][1], 'output'>>;
type Portable<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Reply = First<Thread['run']>[1];

// Compare the shared registration fields, excluding AI SDK connection settings.
export type Constructor = Pick<AgentOptions, Exclude<keyof AgentOptions, 'ttlMs' | 'modelInputBytes'>>;
export type Open = NonNullable<Parameters<Agent['thread']>[0]>;
export type Run = Options<Agent['run']>;
export type Turn = Options<Thread['run']>;
export type Limits = NonNullable<Run['limits']>;
type Resume = Parameters<Thread<object, { version: string; interrupts: true }>['resume']>;
export type Decision = Resume[0] & Pick<NonNullable<Resume[1]>, 'limits'>;
export type Result = Portable<Reply, 'toResponse'>;
export type Accounting = Omit<Reply['usage'], 'budgetStopped' | 'entries'>;

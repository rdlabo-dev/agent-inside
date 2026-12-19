// Instantiate the public generics for a caller without required context.
// Project host services out at their boundary (see docs/sdk-differences.md).
import type { Agent, AgentOptions, Thread } from '../sdk/typescript/core/src/index.js';

type First<F> = F extends { (...args: infer A): infer R; (...args: never[]): unknown } ? [A, Awaited<R>] : never;
type Text<F extends Agent['run'] | Thread['run']> = NonNullable<Parameters<F>[1]>;
type Options<F extends Agent['run'] | Thread['run']> = Omit<Text<F>, 'signal' | 'output'> &
  Partial<Pick<First<F>[0][1], 'output'>>;
type Portable<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Reply = First<Thread['run']>[1];

export type Constructor = AgentOptions;
export type Open = NonNullable<Parameters<Agent['thread']>[0]>;
export type Run = Omit<Options<Agent['run']>, 'scope'>;
export type Turn = Options<Thread['run']>;
export type Limits = NonNullable<Run['limits']>;
export type Allowance = Portable<Extract<Run['budget'], { accountId?: string }>, 'store' | 'now' | 'holdTtlMs'>;
export type Decision = Parameters<Thread<object, { version: string; interrupts: true }>['resume']>[0];
export type Result = Portable<Reply, 'toResponse' | 'budget'>;
export type Accounting = Omit<Reply['usage'], 'budgetStopped' | 'entries'>;

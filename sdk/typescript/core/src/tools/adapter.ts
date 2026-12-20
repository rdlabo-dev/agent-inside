// Copied into the matching MCP package at build time. Keep transport callbacks
// off the named application API and out of spreads of a bound tool.
const dispatch = Symbol.for('@agent-inside/core/adapter/v1');

export interface CallChannels {
  readonly abortSignal?: AbortSignal;
  /** Optional screen progress channel. Use only display-safe stage and detail values. */
  readonly progress?: (stage: string, detail?: string) => Promise<void>;
}

export interface InvocationOptions<Preview> extends CallChannels {
  reauthorize?: () => Promise<void>;
  consumeApproval?: (name: string, input: unknown, preview: Preview) => Promise<string | undefined>;
}

export interface AdapterOptions<C, Preview> extends InvocationOptions<Preview> {
  context: C;
  onInvalidArguments?: (fields: string[]) => void;
  onActionStart?: () => void;
}

type Dispatch<C, P> = (args: unknown, options: AdapterOptions<C, P>) => Promise<unknown>;

export function attachAdapter<C, P>(tool: object, call: Dispatch<C, P>) {
  Object.defineProperty(tool, dispatch, { value: call });
}

export function adapterFor<C, P>(tool: object): Dispatch<C, P> {
  const call = (tool as { [dispatch]?: Dispatch<C, P> })[dispatch];
  if (!call) throw new TypeError('Expected a matching Core binding');
  return call;
}

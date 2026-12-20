import { checkKeys } from '../utils/options.js';
/** Identifies a read, an action that can change application state, or a proposal for the host to handle. */
export const ToolKind = Object.freeze({ Read: 'read', Action: 'action', Proposal: 'proposal' } as const);
export type ToolKind = (typeof ToolKind)[keyof typeof ToolKind];

export const pairedDescription = Symbol('paired description');
export function descriptionOf(tool: object) {
  return (tool as { [pairedDescription]?: (visible: ReadonlySet<string>) => string })[pairedDescription];
}

export const operationKeys = [
  'kind',
  'title',
  'description',
  'inputSchema',
  'enabled',
  'execute',
  'approval',
  'preview',
  'reconcile',
  'reply',
  'toModelOutput',
] as const;
export function checkBoundTool(tool: object) {
  checkKeys(
    tool,
    [
      'name',
      'title',
      'description',
      'parameters',
      'strict',
      'validate',
      'execute',
      'terminal',
      'read',
      'retain',
      'references',
      'outputSchema',
      'enabled',
      'reviewKind',
      'operationKind',
    ],
    'bound tool',
  );
}

export class AccessRevoked extends Error {
  constructor() {
    super('Tool disabled');
  }
}

export type Availability<C = unknown> = boolean | ((context: C) => boolean);

export function available<C>(enabled: Availability<C> | undefined, context: C) {
  if (typeof enabled !== 'function') return enabled !== false;
  const result = enabled(context);
  if (typeof result !== 'boolean') {
    // A rejected async predicate from a JavaScript caller must not go unobserved.
    void Promise.resolve(result).catch(() => {});
    throw new TypeError('Expected a synchronous boolean for enabled');
  }
  return result;
}

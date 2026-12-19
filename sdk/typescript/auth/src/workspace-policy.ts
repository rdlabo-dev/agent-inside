import type { Grant } from './policy.js';
import { tokenIssueScope } from '@agent-inside/core/portable';
import { resourceRoutes } from './resource-routes.js';

export const approvalMinutes = 5;
/** Returns the OAuth, discovery and token issuance paths for a workspace resource URL. */
export function workspaceRoutes(resource: string) {
  const routes = resourceRoutes(new URL(resource));
  return {
    authorize: '/oauth/authorize',
    token: '/oauth/token',
    register: '/oauth/register',
    resource: routes.resource,
    issue: routes.issue,
    serverMetadata: '/.well-known/oauth-authorization-server',
    resourceMetadata: routes.resourceMetadata,
  };
}

type Lifetime = number | 'never';
/** Request a personal token for exactly these scopes and resources. */
export interface TokenForm extends Grant {
  label: string;
  lifetime?: Lifetime;
}

export interface TokenOptions {
  readonly lifetimes: readonly Lifetime[];
  readonly scopes: readonly string[];
}

export function tokenOptions(
  scopes: readonly string[],
  lifetimes: readonly Lifetime[] = [90, 30, 7],
): TokenOptions | null {
  if (!scopes.includes(tokenIssueScope)) return null;
  if (
    !lifetimes.length ||
    !lifetimes.every(
      value =>
        value === 'never' ||
        (typeof value === 'number' &&
          value > 0 &&
          Number.isSafeInteger(value * 86400000) &&
          Number.isFinite(new Date(Date.now() + value * 86400000).getTime())),
    )
  )
    throw new TypeError('Invalid token lifetimes');
  const available = scopes.filter(scope => scope !== tokenIssueScope);
  return available.length ? { lifetimes, scopes: available } : null;
}

export function validToken(
  input: Partial<Record<keyof TokenForm, unknown>>,
  options: TokenOptions,
): input is TokenForm {
  return (
    typeof input.label === 'string' &&
    !!input.label.trim() &&
    input.label.length <= 80 &&
    Array.isArray(input.scopes) &&
    input.scopes.length > 0 &&
    input.scopes.every(scope => options.scopes.includes(scope)) &&
    (input.lifetime === undefined || options.lifetimes.some(days => days === input.lifetime))
  );
}

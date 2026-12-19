import assert from 'node:assert/strict';
import test from 'node:test';

import { createAuth, scopeGrant, tokenIssueScope } from '@agent-inside/auth';
import { createWorkspaceHandler } from '../dist/workspace-handler.js';

const principal = { userId: 'alice', tenantId: 'shop', scopeId: 'paris' };
const resource = 'https://example.com/mcp';
function fixture() {
  const rows = new Map();
  const storage = {
    async put(record) {
      rows.set(record.id, record);
    },
    async get(id) {
      return rows.get(id);
    },
    async list() {
      return [...rows.values()];
    },
    async delete(id) {
      rows.delete(id);
    },
  };
  async function authorize(owner) {
    return {
      context: ({ scopes }) => ({ owner, scopes }),
      scopes: ['inventory.read', 'inventory.write', 'tokens.issue'],
      accessVersion: '1',
    };
  }
  return { rows, storage, authorize, auth: createAuth({ resource, storage, authorize }) };
}
function request(secret, url = resource) {
  return new Request(url, { headers: { Authorization: 'Bearer ' + secret } });
}
const input = { principal, scopes: ['inventory.read'], label: 'desk', expiresAt: Date.now() + 60000 };

test('personal tokens bind the owner, resource, expiration and original grants', async () => {
  const { auth, storage, rows, authorize } = fixture();
  const { secret, id } = await auth.tokens.issue(input);
  assert.equal(JSON.stringify([...rows.values()]).includes(secret), false);
  assert.equal((await auth.tokens.list({ ...principal, scopeId: 'london' })).length, 0);
  assert.equal((await auth.tokens.list(principal))[0].id, id);
  await auth.tokens.revoke({ ...principal, scopeId: 'london' }, id);
  const verified = await auth.authenticate(request(secret));
  assert.ok(verified.accessVersion);
  assert.deepEqual(verified.context, {
    owner: principal,
    scopes: ['inventory.read'],
  });
  const other = resource + '/other';
  const second = createAuth({ resource: other, storage, authorize });
  assert.equal((await second.authenticate(request(secret, other))).status, 401);
  assert.equal((await auth.authenticate(request(secret, other))).status, 401);
  rows.get(id).expiresAt = Date.now() - 1;
  assert.equal((await auth.authenticate(request(secret))).status, 401);
  await auth.tokens.revoke(principal, id);
  assert.equal(rows.size, 0);
  await assert.rejects(auth.tokens.issue({ ...input, expiresAt: 1 }));
});

test('workspace routes include the exact metadata path advertised in the OAuth challenge', async () => {
  for (const [path, expected] of [
    ['/', '/.well-known/oauth-protected-resource'],
    ['/mcp', '/.well-known/oauth-protected-resource/mcp'],
    ['/mcp/', '/.well-known/oauth-protected-resource/mcp/'],
  ]) {
    const resource = 'https://example.com' + path;
    const auth = createAuth({
      resource,
      oauth: { issuer: 'https://issuer.example', verify: async () => null },
      authorize: async () => null,
    });
    const response = await auth.authenticate(new Request(resource));
    assert.equal(
      response.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://example.com' + expected + '"',
    );
    const handler = createWorkspaceHandler({
      resource,
      managementPath: '/manage',
      consentPage: 'https://example.com/consent',
      mcp: { authorization: 'catalog', handle: async () => new Response() },
    });
    assert.ok(handler.paths.includes(expected));
  }
});

test('OAuth discovery and verifier delegation fail closed on unknown or revoked subjects', async () => {
  const issuer = 'https://issuer.example';
  const auth = createAuth({
    resource,
    oauth: {
      issuer,
      async verify(token, audience) {
        assert.equal(audience, resource);
        if (token === 'error') throw Error('private');
        if (token === 'expired') return { principal, credentialVersion: '1', scopes: [], expiresAt: 1 };
        return token === 'ai_pat_opaque' ? { principal, credentialVersion: '1', scopes: ['inventory.read'] } : null;
      },
    },
    authorize: async () => null,
  });
  assert.deepEqual(await auth.metadata().json(), {
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
  });
  assert.equal((await auth.authenticate(new Request(resource))).status, 401);
  const malformed = await auth.authenticate(request('one two'));
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get('www-authenticate'), /invalid_request/);
  const response = await auth.authenticate(request('unknown'));
  assert.equal(response.status, 401);
  assert.equal(
    response.headers.get('www-authenticate'),
    'Bearer resource_metadata="https://example.com/.well-known/oauth-protected-resource/mcp", error="invalid_token"',
  );
  const expired = await auth.authenticate(request('expired'));
  assert.equal(expired.status, 401);
  assert.equal(expired.headers.get('www-authenticate'), response.headers.get('www-authenticate'));
  assert.equal((await auth.authenticate(request('ai_pat_opaque'))).status, 403);
  assert.equal((await auth.authenticate(request('error'))).status, 503);
});

test('delegation requires live consent and current access, and cannot escape the parent grant', async () => {
  const { storage, rows } = fixture();
  const all = ['tokens.issue', 'inventory.read', 'inventory.write'];
  let accessVersion = '1';
  let current = all,
    scopes = all.slice(0, 2),
    active = scopes;
  const expiresAt = Date.now() + 300000;
  const auth = createAuth({
    resource,
    storage,
    oauth: {
      issuer: 'https://issuer.example',
      verify: async bearer =>
        bearer === 'valid'
          ? { principal, credentialVersion: '1', expiresAt, clientId: 'client', grantId: 'grant', scopes }
          : null,
    },
    authorize: async owner => ({ context: ({ scopes }) => ({ owner, scopes }), scopes: current, accessVersion }),
    async activeScopes(parent) {
      assert.deepEqual(parent, { principal, clientId: 'client', grantId: 'grant' });
      return active;
    },
  });
  function issue(change = {}, bearer = 'valid') {
    return auth.issueToken(
      new Request(resource + '/tokens', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' },
        body: JSON.stringify({
          label: 'read only',
          scopes: ['inventory.read'],
          expiresAt: expiresAt - 1,
          ...change,
        }),
      }),
    );
  }
  assert.equal((await issue({}, 'invalid')).status, 401);
  assert.equal((await issue({ principal: { ...principal, scopeId: 'london' } })).status, 400);
  assert.equal((await issue({ expiresAt: expiresAt + 1 })).status, 403);
  assert.equal((await issue({ scopes: ['tokens.issue'] })).status, 403);
  assert.equal((await issue({ scopes: ['inventory.write'] })).status, 403);
  current = ['inventory.read'];
  assert.equal((await issue()).status, 403);
  current = all;
  scopes = ['inventory.read'];
  assert.equal((await issue()).status, 403);
  scopes = all.slice(0, 2);
  assert.equal(rows.size, 0);
  const result = await issue();
  assert.equal(result.status, 201);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const { secret } = await result.json();
  assert.equal((await issue({}, secret)).status, 403);
  const verified = await auth.authenticate(request(secret));
  assert.ok(verified.accessVersion);
  assert.deepEqual(verified.context, {
    owner: principal,
    scopes: ['inventory.read'],
  });
  accessVersion = '2';
  assert.equal((await issue()).status, 403);
  assert.equal((await auth.authenticate(request(secret))).status, 403);
  assert.equal((await auth.authenticate(request('valid'))).status, 403);
  accessVersion = '1';
  current = [];
  assert.deepEqual((await auth.authenticate(request(secret))).context.scopes, []);
  active = null;
  assert.equal((await auth.authenticate(request(secret))).status, 401);
  assert.equal((await issue()).status, 403);
});

test('personal tokens cannot cross membership lifetimes or omit their issuance version', async () => {
  const { storage, rows, authorize } = fixture();
  let member = await authorize(principal);
  const auth = createAuth({ resource, storage, authorize: async () => member });
  const old = await auth.tokens.issue(input);
  member = null;
  assert.equal((await auth.authenticate(request(old.secret))).status, 403);
  member = { ...(await authorize(principal)), accessVersion: '2' };
  assert.equal((await auth.authenticate(request(old.secret))).status, 403);
  member.credentialVersion = 'membership-A';
  const current = await auth.tokens.issue(input);
  member.accessVersion = '3';
  assert.deepEqual((await auth.authenticate(request(current.secret))).context.scopes, input.scopes);
  member.credentialVersion = 'membership-B';
  assert.equal((await auth.authenticate(request(current.secret))).status, 403);
  delete rows.get(current.id).credentialVersion;
  assert.equal((await auth.authenticate(request(current.secret))).status, 401);
});

test('application sessions cannot masquerade as Bearer verifiers', () => {
  const { authorize, storage } = fixture();
  const oauth = { issuer: resource, verify: async () => null };
  assert.throws(() => createAuth({ authorize }), TypeError);
  assert.equal('session' in createAuth({ resource, storage, authorize }), false);
  for (const options of [{ oauth }, { storage }, { resource }, { resource, oauth, activeScopes: async () => [] }])
    assert.throws(() => createAuth({ authorize, ...options }), TypeError);
});

test('invalid adapters fail at registration, unavailable adapters fail at request time', async () => {
  const { authorize, storage } = fixture();
  assert.throws(() => createAuth({}), /authorize/);
  for (const key of Object.keys(storage))
    assert.throws(
      () => createAuth({ resource, authorize, storage: { ...storage, [key]: undefined } }),
      new RegExp('storage[.]' + key),
    );
  assert.throws(() => createAuth({ resource, authorize, oauth: { issuer: resource } }), /oauth.verify/);
  const auth = createAuth({ resource, authorize, storage });
  const { secret } = await auth.tokens.issue(input);
  storage.get = async () => {
    throw Error('offline');
  };
  assert.equal((await auth.authenticate(request(secret))).status, 503);
});

test('selection is mandatory for current memberships and may only narrow on delegation', async () => {
  const { storage } = fixture();
  const scopes = ['tokens.issue', 'inventory.read'];
  const identity = {
    principal,
    clientId: 'client',
    grantId: 'grant',
    credentialVersion: '1',
    scopes,
    expiresAt: Date.now() + 120000,
  };
  let ids = ['A', 'B', 'C'];
  const auth = createAuth({
    resource,
    storage,
    oauth: { issuer: 'https://issuer.example', verify: async () => identity },
    authorize: async () => ({
      scopes,
      accessVersion: '1',
      resourceIds: ids,
      context: ({ resourceIds }) => ({ ids: resourceIds }),
    }),
    activeScopes: async () => scopes,
  });
  const delegate = resourceIds =>
    auth.issueToken(
      new Request(resource + '/tokens', {
        method: 'POST',
        headers: { authorization: 'Bearer oauth' },
        body: JSON.stringify({ label: 'child', expiresAt: Date.now() + 30000, scopes: input.scopes, resourceIds }),
      }),
    );
  assert.equal((await auth.authenticate(request('oauth'))).status, 403);
  assert.equal((await delegate(['A'])).status, 403);
  for (const resourceIds of [undefined, [], ['A', 'A'], ['unknown'], 'A'])
    await assert.rejects(auth.tokens.issue({ ...input, resourceIds }));
  identity.resourceIds = ['A', 'B'];
  const pat = await auth.tokens.issue({ ...input, resourceIds: ['A'] });
  assert.deepEqual((await auth.authenticate(request(pat.secret))).context.ids, ['A']);
  assert.equal((await delegate(['C'])).status, 403);
  const child = await (await delegate(['A'])).json();
  assert.deepEqual((await auth.authenticate(request(child.secret))).context.ids, ['A']);
  const inherited = await (await delegate()).json();
  assert.deepEqual((await auth.authenticate(request(inherited.secret))).context.ids, ['A', 'B']);
  ids = ['B'];
  for (const key of [pat.secret, child.secret, 'oauth'])
    assert.equal((await auth.authenticate(request(key))).status, 403);
  ids = undefined;
  assert.equal((await auth.authenticate(request(pat.secret))).status, 403);
});

test('OAuth without tenants, storage or selection returns a dispatch-ready grant', async () => {
  const auth = createAuth({
    resource,
    oauth: {
      issuer: 'https://issuer.example',
      verify: async () => ({
        principal: { userId: 'alice' },
        credentialVersion: '1',
        scopes: ['read', 'absent'],
      }),
    },
    authorize: async ({ userId }) => ({
      accessVersion: '1',
      scopes: ['read', 'edit'],
      context: ({ scopes }) => ({ userId, scopes }),
    }),
  });
  assert.equal('tokens' in auth, false);
  assert.equal('issueToken' in auth, false);
  const result = await auth.authenticate(request('oauth'));
  assert.deepEqual(result.context, { userId: 'alice', scopes: ['read'] });
  assert.equal('consumeApproval' in result, false);
  assert.equal('scopes' in result, false);
  assert.equal('metadata' in fixture().auth, false);
});

test('only challenge for missing OAuth scopes the current member may obtain', async () => {
  const { grant } = await import('../dist/policy.js');
  const metadata = 'https://example.com/.well-known/oauth-protected-resource/mcp';
  const identity = { principal, credentialVersion: '1', scopes: [] };
  const policy = { authorize: fixture().authorize };
  const check = (source, required) => grant(policy, identity, source, metadata, required);
  const missing = await check('oauth', ['inventory.read']);
  assert.equal(missing.status, 403);
  assert.equal(
    missing.headers.get('www-authenticate'),
    'Bearer resource_metadata="' + metadata + '", error="insufficient_scope", scope="inventory.read"',
  );
  for (const denied of [await check('personal', ['inventory.read']), await check('oauth', ['other'])]) {
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('www-authenticate'), false);
  }
});

test('nested grant checks cannot change the outer permission snapshot', () => {
  const grant = scopeGrant({
    current: ['inventory.read'],
    scopes: ['inventory.read'],
    get requested() {
      scopeGrant({ current: [], scopes: [] });
      return ['inventory.read'];
    },
  });
  assert.deepEqual(grant.scopes, ['inventory.read']);
  assert.equal(grant.allowsRequested, true);
});

test('grants intersect the credential and current membership', () => {
  const grant = scopeGrant({
    current: ['stock.read', 'stock.write'],
    scopes: ['stock.read', 'tokens.issue'],
    requested: ['stock.write'],
  });
  if (grant.scopes.join() !== 'stock.read' || grant.allowsRequested || grant.canIssue)
    throw Error('Scope grant exceeded the intersection of current permissions and token scopes');
});

test('issuance is never transferable and delegation ends with the parent grant', t => {
  t.mock.method(Date, 'now', () => 10);
  const current = [tokenIssueScope, 'read', 'write'];
  const scopes = [tokenIssueScope, 'read', 'private'];
  const delegation = { active: [tokenIssueScope, 'read'], required: ['read'], expiresAt: 20, parentExpiresAt: 20 };
  const check = (requested, changes = {}) =>
    scopeGrant({ current, scopes, requested, delegation: { ...delegation, ...changes } });
  for (const requested of [[], [tokenIssueScope], ['write'], ['private'], ['read', tokenIssueScope]]) {
    assert.equal(check(requested).canIssue, false);
    assert.equal(check(requested).canDelegate, false);
  }
  assert.equal(check(['read']).canDelegate, true);
  for (const change of [
    { active: ['read'] },
    { active: [tokenIssueScope] },
    { required: ['write'] },
    { expiresAt: 10 },
    { expiresAt: 21 },
    { parentExpiresAt: NaN },
  ])
    assert.equal(check(['read'], change).canDelegate, false);
});

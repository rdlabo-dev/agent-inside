import assert from 'node:assert/strict';
import test from 'node:test';

import { createAuth } from '@agent-inside/auth';
import { cloudflare } from '@agent-inside/auth/cloudflare';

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
      canIssueTokens: true,
      scopes: ['inventory.read', 'inventory.write'],
      accessVersion: '1',
    };
  }
  return { rows, storage, authorize, auth: createAuth({ resource, storage, authorize }) };
}
function request(secret, url = resource) {
  return new Request(url, { headers: { Authorization: 'Bearer ' + secret } });
}
const input = { principal, scopes: ['inventory.read'], label: 'desk', expiresAt: Date.now() + 60000 };

test('personal tokens compare every application identity field independent of order', async () => {
  const { auth } = fixture();
  const owner = { userId: 'alice', workspace: 'west', project: 'one' };
  const { id } = await auth.tokens.issue({ ...input, principal: owner });
  await auth.tokens.revoke({ ...owner, project: 'two' }, id);
  assert.equal((await auth.tokens.list({ userId: 'alice' })).length, 0);
  assert.equal((await auth.tokens.list({ project: 'one', workspace: 'west', userId: 'alice' }))[0].id, id);
});

test('personal tokens bind the owner, resource, expiration and original grants', async () => {
  const { auth, storage, rows, authorize } = fixture();
  const { secret, id } = await auth.tokens.issue(input);
  assert.equal(JSON.stringify([...rows.values()]).includes(secret), false);
  assert.equal((await auth.tokens.list({ ...principal, scopeId: 'london' })).length, 0);
  rows.get(id).internalNote = 'storage only';
  const listed = await auth.tokens.list(principal);
  assert.deepEqual(listed, [{ id, label: input.label, scopes: input.scopes, expiresAt: input.expiresAt }]);
  listed[0].scopes.push('inventory.write');
  assert.deepEqual(rows.get(id).scopes, input.scopes);
  await auth.tokens.revoke({ ...principal, scopeId: 'london' }, id);
  const verified = await auth.authenticate(request(secret));
  assert.ok(verified.accessVersion);
  assert.deepEqual(verified.context, {
    owner: principal,
    scopes: ['inventory.read'],
  });
  const other = resource + '/other';
  const second = createAuth({ resource: other, storage, authorize });
  assert.deepEqual(await second.tokens.list(principal), []);
  assert.equal((await second.authenticate(request(secret, other))).status, 401);
  assert.equal((await auth.authenticate(request(secret, other))).status, 401);
  rows.get(id).expiresAt = Date.now() - 1;
  assert.equal((await auth.authenticate(request(secret))).status, 401);
  await auth.tokens.revoke(principal, id);
  assert.equal(rows.size, 0);
  await assert.rejects(auth.tokens.issue({ ...input, expiresAt: 1 }));
});

test('the OAuth challenge identifies the resource metadata for the exact resource path', async () => {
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
    assert.equal(auth.metadataUrl, 'https://example.com' + expected);
    assert.equal((await auth.metadata().json()).resource, resource);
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

test('Bearer verification requires a resource, a credential source and supported settings', () => {
  const { authorize, storage } = fixture();
  const oauth = { issuer: resource, verify: async () => null };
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

test('approval and context use the grant verified before authorization', async () => {
  const identity = {
    principal: { ...principal },
    credentialVersion: '1',
    scopes: [...input.scopes],
    resourceIds: ['a'],
  };
  let mutate = false;
  const auth = createAuth({
    resource,
    oauth: {
      issuer: 'https://issuer.example',
      verify: async () => identity,
    },
    async authorize(owner) {
      if (mutate) {
        identity.principal.userId = 'bob';
        identity.scopes.push('inventory.write');
        identity.resourceIds[0] = 'b';
      }
      return {
        accessVersion: '1',
        scopes: ['inventory.read', 'inventory.write'],
        resourceIds: ['a', 'b'],
        context(grant) {
          if (mutate) identity.resourceIds[0] = 'c';
          return { owner, ...grant };
        },
      };
    },
  });
  const expected = await auth.authenticate(request('oauth'));
  assert.deepEqual(expected.context, { owner: principal, scopes: input.scopes, resourceIds: ['a'] });
  mutate = true;
  const actual = await auth.authenticate(request('oauth'));
  assert.deepEqual(actual.context, expected.context);
  assert.equal(actual.accessVersion, expected.accessVersion);
});

test('a revoked credential cannot adopt a new version during authorization', async () => {
  const identity = { principal, scopes: input.scopes, credentialVersion: 'revoked' };
  const { authorize } = fixture();
  const auth = createAuth({
    resource,
    oauth: { issuer: 'https://issuer.example', verify: async () => identity },
    authorize(owner) {
      identity.credentialVersion = '1';
      return authorize(owner);
    },
  });
  assert.equal((await auth.authenticate(request('oauth'))).status, 403);
});

test('selections must remain within current membership', async () => {
  const { storage } = fixture();
  const scopes = ['inventory.read'];
  const identity = {
    principal,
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
      canIssueTokens: true,
      resourceIds: ids,
      context: ({ resourceIds }) => ({ ids: resourceIds }),
    }),
  });
  assert.equal((await auth.authenticate(request('oauth'))).status, 403);
  for (const resourceIds of [undefined, [], ['A', 'A'], ['unknown'], 'A'])
    await assert.rejects(auth.tokens.issue({ ...input, resourceIds }));
  identity.resourceIds = ['A', 'B'];
  const pat = await auth.tokens.issue({ ...input, resourceIds: ['A'] });
  const listed = await auth.tokens.list(principal);
  assert.deepEqual(listed[0].resourceIds, ['A']);
  listed[0].resourceIds.push('B');
  assert.deepEqual((await auth.authenticate(request(pat.secret))).context.ids, ['A']);
  ids = ['B'];
  for (const key of [pat.secret, 'oauth']) assert.equal((await auth.authenticate(request(key))).status, 403);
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
  const result = await auth.authenticate(request('oauth'));
  assert.deepEqual(result.context, { userId: 'alice', scopes: ['read'] });
  assert.equal('consumeApproval' in result, false);
  assert.equal('scopes' in result, false);
  assert.equal('metadata' in fixture().auth, false);
});

test('only challenge for missing OAuth scopes the current member may obtain', async () => {
  const { authorize, storage } = fixture();
  const auth = createAuth({
    resource,
    storage,
    oauth: {
      issuer: 'https://issuer.example',
      verify: async () => ({ principal, credentialVersion: '1', scopes: [] }),
    },
    authorize: async user => ({ ...(await authorize(user)), stepUp: (_, tool) => tool.scopes }),
  });
  const grant = await auth.authenticate(request('oauth'));
  const missing = await grant.challenge({ scopes: ['inventory.read'] });
  assert.equal(missing.status, 403);
  assert.equal(
    missing.headers.get('www-authenticate'),
    'Bearer resource_metadata="' + auth.metadataUrl + '", error="insufficient_scope", scope="inventory.read"',
  );
  assert.equal(await grant.challenge({ scopes: ['other'] }), undefined);
  const { secret } = await auth.tokens.issue(input);
  assert.equal((await auth.authenticate(request(secret))).challenge, undefined);
});

test('Cloudflare and personal tokens share the resource without forwarding PATs to the issuer', async () => {
  const { authorize, storage } = fixture();
  const verified = [];
  const oauth = cloudflare({
    issuer: 'https://issuer.example',
    binding: {
      async validateToken(audience, token) {
        verified.push(token);
        return {
          userId: principal.userId,
          audience,
          scope: input.scopes,
          expiresAt: Math.floor(input.expiresAt / 1000),
          props: { credentialVersion: '1', tenantId: principal.tenantId, scopeId: principal.scopeId },
        };
      },
    },
  });
  const auth = createAuth({ resource, storage, oauth, authorize });
  const { secret, id } = await auth.tokens.issue(input);
  for (const token of ['oauth', secret]) {
    assert.deepEqual((await auth.authenticate(request(token))).context, { owner: principal, scopes: input.scopes });
  }
  await auth.tokens.revoke(principal, id);
  assert.equal((await auth.authenticate(request(secret))).status, 401);
  assert.deepEqual(verified, ['oauth']);
});

test('issuing a PAT needs host permission and cannot expand the current grant', async () => {
  const { authorize, storage, rows } = fixture();
  const member = await authorize(principal);
  const auth = createAuth({ resource, storage, authorize: async () => member });
  delete member.canIssueTokens;
  await assert.rejects(auth.tokens.issue(input));
  member.canIssueTokens = true;
  await assert.rejects(auth.tokens.issue({ ...input, scopes: ['unavailable'] }));
  assert.equal(rows.size, 0);
  const { id, secret } = await auth.tokens.issue(input);
  rows.get(id).parent = { grantId: 'retired' };
  assert.equal((await auth.authenticate(request(secret))).status, 401);
});

test('Cloudflare accepts only the selected identity fields and keeps the verified user authoritative', async () => {
  const { authorize } = fixture();
  let props = {
    credentialVersion: '1',
    principal: { workspace: 'north', project: 'bar' },
    privateNote: 'never expose',
  };
  const oauth = cloudflare({
    issuer: 'https://issuer.example',
    binding: {
      async validateToken(audience) {
        return { userId: 'alice', scope: input.scopes, audience, expiresAt: Math.floor(input.expiresAt / 1000), props };
      },
    },
  });
  const auth = createAuth({ resource, authorize, oauth });
  assert.deepEqual((await auth.authenticate(request('oauth'))).context.owner, {
    userId: 'alice',
    workspace: 'north',
    project: 'bar',
  });
  for (const invalid of [
    { principal: { userId: 'mallory' } },
    { principal: { org: {} } },
    { principal: null },
    { principal: [] },
    { principal: { workspace: 'north' }, tenantId: 'old' },
  ]) {
    props = { credentialVersion: '1', ...invalid };
    assert.equal((await auth.authenticate(request('oauth'))).status, 401);
  }
});

test('reject malformed bearer credentials and URL tokens before calling the verifier', async () => {
  const checked = [];
  const auth = createAuth({
    resource,
    oauth: {
      issuer: 'https://issuer.example',
      async verify(secret) {
        checked.push(secret);
        return null;
      },
    },
    authorize: async () => null,
  });
  for (const req of [
    request('a=b'),
    request('abc:xyz'),
    request('==='),
    request('valid', resource + '?access_token=other'),
    new Request(resource + '?access%5Ftoken=other'),
  ]) {
    const denied = await auth.authenticate(req);
    assert.equal(denied.status, 400);
    assert.match(denied.headers.get('www-authenticate'), /error="invalid_request"/);
  }
  assert.deepEqual(checked, []);
  const valid = 'A0-._~+/==';
  assert.equal((await auth.authenticate(request(valid))).status, 401);
  assert.deepEqual(checked, [valid]);
});

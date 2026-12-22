import assert from 'node:assert/strict';
import { protectMcp } from '@agent-inside/auth';

const resource = new URL('https://demo.test/mcp');
const issuer = new URL('https://login.test/auth');
const verifier = {
  async verifyAccessToken(token) {
    return {
      token,
      clientId: 'app',
      expiresAt: token === 'expired' ? 1 : Date.now() / 1000 + 30,
      resource: token === 'other' ? issuer : resource,
      scopes: token === 'limited' ? [] : ['read'],
    };
  },
};
let served = 0;
const endpoint = protectMcp({ resource, issuer, verifier, scopes: ['read'] }, async (_, principal) => {
  assert.equal('token' in principal, false);
  assert.equal(principal.clientId, 'app');
  served++;
  return new Response('ok');
});
const metadata = 'https://demo.test/.well-known/oauth-protected-resource/mcp';
const info = await (await endpoint(new Request(metadata))).json();
assert.equal(info.resource, resource.href);
assert.deepEqual(info.authorization_servers, [issuer.href]);
for (const [token, status] of [
  ['', 401],
  ['expired', 401],
  ['other', 401],
  ['limited', 403],
  ['ok', 200],
  ['  ok', 200],
  ['  limited', 403],
  ['wrong token', 401],
]) {
  const result = await endpoint(new Request(resource, { headers: token ? { authorization: 'Bearer ' + token } : {} }));
  assert.equal(result.status, status);
  if (status !== 200) assert.ok(result.headers.get('www-authenticate').includes(metadata));
}
assert.equal(served, 2);

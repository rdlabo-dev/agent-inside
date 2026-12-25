// Local-only OAuth and inference. No provider credential crosses into Angular.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { link, mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, extname } from 'node:path';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createOpenAI } from '@ai-sdk/openai';
import { EventSourceParserStream } from 'eventsource-parser/stream';

const issuer = 'https://auth.openai.com';
const jwks = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'));
const resource = 'https://api.openai.com/v1';
function random() {
  return randomBytes(32).toString('base64url');
}
function check(ok) {
  if (!ok) throw Error('Request rejected');
}
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.py': 'text/plain',
  '.mjs': 'text/javascript',
  '.whl': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.json': 'application/json',
};

async function request(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), ...options, redirect: 'error' });
  check(response.ok);
  return response;
}

export async function completedResponse(token, body, signal) {
  const stream = await request(resource + '/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]),
    body: JSON.stringify({ ...body, store: false, stream: true }),
  });
  const events = stream.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream());
  for await (const event of events) {
    if (event.data === '[DONE]') break;
    const data = JSON.parse(event.data);
    if (data.type === 'response.completed') return data.response;
    check(!['response.failed', 'response.incomplete', 'error'].includes(data.type));
  }
  throw Error('Stream ended before completion');
}

export function chatProvider(token, slug) {
  const client = createOpenAI({
    apiKey: token,
    async fetch(url, init) {
      check(String(url) === resource + '/responses');
      const body = JSON.parse(init.body);
      check(body.model === slug);
      return Response.json(await completedResponse(token, body, init.signal));
    },
  });
  return client.responses(slug);
}

async function json(req) {
  let data = '';
  for await (const chunk of req.setEncoding('utf8')) {
    data += chunk;
    check(data.length < 8192);
  }
  return JSON.parse(data);
}

export async function localServer(
  directory = join(homedir(), '.config', 'agent-inside-playground'),
  verificationKey = jwks,
  benchmark,
) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, 'registration.json');
  async function save(profile) {
    const dest = benchmark && !profile.sub ? join(directory, 'host.json') : file;
    const tmp = dest + '.' + random();
    await writeFile(tmp, JSON.stringify(profile), { mode: 0o600, flag: 'wx' });
    if (!benchmark) {
      await rename(tmp, file);
      return profile;
    }
    // Two benchmark processes can sign in concurrently. Never overwrite the winning registration.
    try {
      await link(tmp, dest);
      return profile;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const saved = JSON.parse(await readFile(dest, 'utf8'));
      check(saved.sub === profile.sub && saved.client === profile.client);
      return saved;
    } finally {
      await unlink(tmp);
    }
  }
  let profile;
  try {
    profile = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    profile = await save({ host: 'urn:uuid:' + randomUUID() });
  }
  let pending, session;
  const server = createServer(async (req, res) => {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const redirect_uri = origin + '/auth/callback';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const redirect = url => res.writeHead(303, { Location: String(url) }).end();
    const send = data => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    try {
      check('http://' + req.headers.host === origin && req.url.startsWith('/'));
      const { pathname, searchParams: q } = new URL(req.url, origin);
      const start = benchmark
        ? req.method === 'GET' && pathname === benchmark.path
        : req.method === 'POST' && pathname === '/auth/start';
      if (benchmark) check(start || (req.method === 'GET' && pathname === '/auth/callback'));
      if (req.method === 'POST' || start) {
        if (!benchmark) check(req.headers.origin === origin);
        if (start) {
          const state = random(),
            nonce = random(),
            verifier = random();
          const client = profile.client;
          pending = { state, nonce, verifier, client, expires: Date.now() + 300000 };
          res.setHeader('Set-Cookie', 'flow=' + state + '; Path=/auth; SameSite=Lax; HttpOnly; Max-Age=300');
          const args = new URLSearchParams({
            client_id: client ?? 'dynamic_agent_client',
            ext_agent_host_id: profile.host,
            ...(!client && { agent_name_hint: benchmark ? 'Agent Inside Benchmark' : 'Agent Inside Playground' }),
            response_type: 'code',
            redirect_uri,
            resource,
            state,
            nonce,
            scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
            code_challenge_method: 'S256',
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
          });
          return redirect(issuer + '/api/accounts/authorize?' + args);
        }
        check(session && session.expires > Date.now());
        if (pathname === '/auth/claim') {
          check(session.ticket && req.headers.cookie?.split('; ').includes('claim=' + session.ticket));
          session.ticket = null;
          res.setHeader('Set-Cookie', 'claim=; Path=/auth; Max-Age=0; HttpOnly');
          return send({ id: session.id, models: session.models });
        }
        check(req.headers.authorization === 'Bearer ' + session.id);
        if (pathname === '/logout') {
          session.chat?.close?.();
          session = null;
          return send({});
        }
        check(pathname === '/ask' && !session.busy);
        const current = session;
        current.busy = true;
        try {
          const { demo, question, thread, slug, language } = await json(req);
          check(['restaurant', 'inventory', 'shared'].includes(demo) && current.models.some(m => m.slug === slug));
          check(
            typeof question === 'string' && question.trim() && question.length <= 1000 && typeof thread === 'string',
          );
          const key = JSON.stringify([demo, thread, slug, language]);
          if (current.key !== key) {
            const provider = chatProvider(current.token, slug);
            const next =
              language === 'py'
                ? await (await import('./python-node.js')).localPythonSession(demo, provider)
                : (await import('./run.js')).createSession(demo, provider);
            current.chat?.close?.();
            current.chat = next;
            current.key = key;
          }
          return send(await current.chat.ask(question));
        } finally {
          current.busy = false;
        }
      }
      check(req.method === 'GET');
      if (pathname === '/auth/callback') {
        const flow = pending;
        check(
          flow &&
            flow.expires > Date.now() &&
            q.get('state') === flow.state &&
            req.headers.cookie?.split('; ').includes('flow=' + flow.state),
        );
        pending = null;
        const client = q.get('client_id') ?? flow.client;
        check(
          !q.has('error') &&
            q.get('code') &&
            client &&
            client !== 'dynamic_agent_client' &&
            (!flow.client || client === flow.client),
        );
        const credentials = await (
          await request(issuer + '/api/accounts/oauth/token', {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: client,
              code: q.get('code'),
              code_verifier: flow.verifier,
              redirect_uri,
              resource,
            }),
          })
        ).json();
        const { payload } = await jwtVerify(credentials.id_token, verificationKey, {
          issuer,
          audience: client,
          requiredClaims: ['exp', 'sub', 'nonce'],
          algorithms: ['RS256'],
        });
        check(payload.nonce === flow.nonce && payload.sub && (!profile.sub || profile.sub === payload.sub));
        check(credentials.scope.split(' ').includes('chatgpt.tokens.use.direct') && credentials.access_token);
        const registration = { host: profile.host, client, sub: payload.sub };
        if (!benchmark) profile = await save(registration);
        const token = credentials.access_token;
        const catalog = await (
          await request(resource + '/models', { headers: { Authorization: 'Bearer ' + token } })
        ).json();
        const models = catalog.models
          .filter(m => m.visibility === 'list')
          .map(({ slug, display_name }) => ({ slug, display_name }));
        check(models.length && credentials.expires_in > 0);
        if (benchmark) {
          const missing = benchmark.models.filter(name => !models.some(m => m.slug === name));
          if (missing.length) {
            const message = 'ChatGPT plan does not list ' + missing.join(', ');
            benchmark.failed?.(Error(message));
            return res.writeHead(400).end(message);
          }
          if (!profile.sub) profile = await save(registration);
          benchmark.connected({ token, expires: Date.now() + 1000 * credentials.expires_in });
          return res.end('Signed in. Return to the benchmark terminal.');
        }
        session?.chat?.close?.();
        session = {
          id: random(),
          ticket: random(),
          token,
          models,
          expires: Date.now() + 1000 * Math.min(3600, credentials.expires_in),
        };
        res.setHeader('Set-Cookie', 'claim=' + session.ticket + '; Path=/auth; SameSite=Lax; HttpOnly; Max-Age=60');
        return redirect('/?connected');
      }
      const path = pathname === '/' ? '/index.html' : pathname;
      check(/^\/(?:[\w-]+\/)?[\w.-]+$/.test(path) && Object.hasOwn(types, extname(path)));
      let data = await readFile(join('dist', path));
      if (path === '/index.html') data = data.toString().replace('<head>', '<head><meta name="local-auth">');
      res.writeHead(200, { 'Content-Type': types[extname(path)] }).end(data);
    } catch {
      res
        .writeHead(400, { 'Content-Type': 'text/plain' })
        .end(
          benchmark
            ? 'Sign-in failed. Retry from the terminal.'
            : 'Request failed. Return to the Playground and try signing in again.',
        );
    }
  });
  const timer = setInterval(() => {
    if (session?.expires <= Date.now()) {
      session.chat?.close?.();
      session = null;
    }
    if (pending?.expires <= Date.now()) pending = null;
  }, 30000).unref();
  server.on('close', () => clearInterval(timer));
  return server;
}

if (import.meta.main) {
  const server = await localServer();
  server.listen(0, '127.0.0.1', () => console.log('Playground http://127.0.0.1:' + server.address().port + '/'));
}

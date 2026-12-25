import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { completedResponse, localServer } from '../playground/chatgpt.js';

async function login(models) {
  const path = '/' + randomUUID();
  const { promise, resolve, reject } = Promise.withResolvers();
  const server = await localServer(join(homedir(), '.config', 'agent-inside-benchmark'), undefined, {
    path,
    models,
    connected: resolve,
    failed: reject,
  });
  server.listen(0, '127.0.0.1', () =>
    console.error('Sign in with ChatGPT to run the benchmark: http://127.0.0.1:' + server.address().port + path),
  );
  const timer = setTimeout(() => resolve(null), 300000);
  try {
    const session = await promise;
    if (!session) throw Error('ChatGPT sign-in timed out');
    return session;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

// Both SDKs send non-streaming Responses requests. Only this process holds the OAuth grant.
export function proxy({ token, expires }, models, key) {
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/v1/responses' || req.headers.authorization !== 'Bearer ' + key)
        return res.writeHead(403).end();
      if (Date.now() >= expires) return res.writeHead(401).end();
      let text = '';
      for await (const chunk of req.setEncoding('utf8')) {
        text += chunk;
        if (text.length > 4_000_000) return res.writeHead(413).end();
      }
      const { model, input, tools, parallel_tool_calls, tool_choice, reasoning, instructions } = JSON.parse(text);
      if (!models.includes(model) || !Array.isArray(input) || tools?.some(tool => tool.type !== 'function'))
        return res.writeHead(400).end();
      for (const item of input) {
        if (item.role === 'system') item.role = 'developer';
        if (item.type === 'function_call') item.namespace = 'tau';
      }
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      const response = await completedResponse(
        token,
        {
          model,
          input,
          instructions,
          reasoning,
          parallel_tool_calls,
          tool_choice,
          tools: tools?.length
            ? [{ type: 'namespace', name: 'tau', description: 'Simulator tools', tools }]
            : undefined,
        },
        controller.signal,
      );
      // The relay owns the namespace. Each runner registered the original, unqualified name.
      for (const item of response.output) {
        if (item.type === 'function_call' && item.namespace === 'tau') delete item.namespace;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(response));
    } catch {
      res.writeHead(502).end('ChatGPT request failed');
    }
  });
}

if (import.meta.main) {
  process.stdin.resume().on('end', () => process.exit());
  const models = process.argv.slice(2);
  const session = await login(models);
  const key = randomUUID();
  const server = proxy(session, models, key);
  server.listen(0, '127.0.0.1', () =>
    console.log(JSON.stringify({ base: 'http://127.0.0.1:' + server.address().port + '/v1', key })),
  );
}

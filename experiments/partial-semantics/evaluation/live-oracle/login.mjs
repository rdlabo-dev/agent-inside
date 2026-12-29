// The benchmark process owns the OAuth grant. Never print the relay key.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function login(model) {
  if (process.env.CHATGPT_SESSION) {
    const { connectSession } = await import(pathToFileURL(process.env.CHATGPT_SESSION));
    const session = await connectSession([model]);
    if (!session) throw Error('Login required');
    return { details: session.details, close: () => session.socket.destroy() };
  }
  const script = fileURLToPath(new URL('../../../../benchmark/chatgpt.mjs', import.meta.url));
  const child = spawn(process.execPath, [script, model], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  try {
    const line = await lines[Symbol.asyncIterator]().next();
    const details = JSON.parse(line.value);
    if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(details.base) || !details.key) throw Error();
    return { details, close: () => child.stdin.end() };
  } catch {
    child.stdin.end();
    throw Error('Benchmark login failed');
  } finally {
    lines.close();
  }
}

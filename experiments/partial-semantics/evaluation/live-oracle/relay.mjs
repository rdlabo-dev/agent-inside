import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { login } from './login.mjs';

export function read(path) {
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
}

export async function run(model, jobs, path, execute) {
  const seen = new Set(read(path).map(r => r.id));
  const queue = jobs.filter(j => !seen.has(j.id));
  if (!queue.length) return;
  const session = await login(model);
  let stopped = false,
    resumeAt = 0;
  const write = (file, row) => appendFileSync(file, JSON.stringify(row) + '\n');
  try {
    const workers = await Promise.allSettled(
      Array.from({ length: 6 }, async () => {
        while (!stopped && queue.length) {
          while (resumeAt > Date.now()) await wait(resumeAt - Date.now());
          if (stopped || !queue.length) return;
          const job = queue.shift();
          let retries = 0;
          const start = performance.now();
          let status, retryAfter, usageLimit;
          try {
            const result = await execute(job, async body => {
              while (true) {
                while (resumeAt > Date.now()) await wait(resumeAt - Date.now());
                if (stopped) throw Error('stopped');
                const at = performance.now();
                const res = await fetch(session.details.base + '/responses', {
                  method: 'POST',
                  redirect: 'error',
                  signal: AbortSignal.timeout(120000),
                  headers: { Authorization: 'Bearer ' + session.details.key, 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...body, model, reasoning: { effort: 'none' } }),
                });
                status = res.status;
                if (!res.ok) {
                  retryAfter = Number(res.headers.get('retry-after')) || undefined;
                  usageLimit = (await res.text()).includes('ChatGPT usage limit reached');
                  if (!usageLimit && [429, 502, 503, 504].includes(status) && retries < 5) {
                    retries++;
                    const seconds = retryAfter ?? (status === 429 ? 60 : 2 ** retries);
                    resumeAt = Math.max(resumeAt, Date.now() + 1000 * (seconds + 1));
                    write(path + '.errors', {
                      id: job.id,
                      status,
                      seconds,
                      retries,
                      ms: Math.round(performance.now() - at),
                    });
                    continue;
                  }
                  throw Error('relay ' + status);
                }
                return res.json();
              }
            });
            write(path, {
              id: job.id,
              ...result,
              ...(retries ? { retries } : {}),
              ms: Math.round(
                result.modelMs === undefined
                  ? performance.now() - start
                  : result.modelMs + result.toolMs + result.localMs,
              ),
            });
            seen.add(job.id);
            if (seen.size % 250 === 0) console.log(path, seen.size);
          } catch (error) {
            stopped = true;
            write(path + '.errors', {
              id: job.id,
              status,
              retryAfter,
              usageLimit,
              ...error.partial,
              ms: Math.round(performance.now() - start),
            });
            throw Error('Paused at ' + job.id + ', status ' + status, { cause: error });
          }
        }
      }),
    );
    const failure = workers.find(w => w.status === 'rejected');
    if (failure) throw failure.reason;
  } finally {
    session.close();
  }
}

export async function answer({ input }, send) {
  const result = await send({ input: [{ role: 'user', content: input }] });
  return decode(result);
}

export function decode(result) {
  const u = result.usage;
  const text = result.output
    .flatMap(item => item.content ?? [])
    .map(c => c.text ?? '')
    .join('')
    .trim();
  return {
    answer: text,
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cached: u.input_tokens_details?.cached_tokens,
    reasoning: u.output_tokens_details?.reasoning_tokens,
  };
}

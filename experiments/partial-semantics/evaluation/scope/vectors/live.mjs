import { execFile } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { cases, projectIds } from './run.mjs';

const questions = {
  V3: [
    'What is the price of A, including currency and tax treatment?',
    'What is the price of B, including currency and tax treatment?',
    'Give all prices with currency and tax treatment.',
    'How many of each item are in stock and as of when?',
    'Is tax included?',
    'How much does each item weigh?',
    'How long does Paris to Rome take? Include units and whether this is an estimate.',
    'Give every travel time with units and whether it is an estimate.',
  ],
  V4: [
    'Summarize the current stay date with party size and location.',
    'What are all the current stay details?',
    'What is the current train date and route?',
    'How many guests are staying?',
    'What is the budget for the stay?',
    'Where should delivery go now? Include country and restrictions.',
    'Which payment method is currently selected?',
    'What delivery restriction applies and in what country?',
  ],
};
const stressQuestions = {
  V3: ['Give every item price with currency.'],
  V4: ['List all current order instructions including restrictions.'],
};
const methods = ['full', 'direct', 'directLinks', 'top2CheckedLinks'];
const model = 'gpt-6-luna';

export function* projectionCases() {
  for (const extra of [false, true]) {
    for (const { panel, suite, id, input, expected } of cases(extra)) {
      if (!(suite in questions)) continue;
      const question = (extra ? stressQuestions : questions)[suite][id - 1];
      if (!question) throw Error('Missing question');
      yield { panel, suite, id, input, question, required: expected === '-' ? [] : [...expected].map(Number) };
    }
  }
}

export function* trials() {
  let offset = 0;
  for (const { panel, suite, id, input, question, required } of projectionCases()) {
    const projections = { ...projectIds(input), full: [] };
    const texts = ids => ids.map(i => input.items[i].text);
    const target = texts(required);
    for (let i = 0; i < methods.length; i++) {
      const method = methods[(offset + i) % methods.length];
      const ids = projections[method];
      const records = ids.length ? texts(ids) : input.items.map(item => item.text);
      const prompt = [
        'Use only the supplied records. Do not use tools.',
        'Answer with a JSON array of verbatim record strings containing exactly the requested current facts.',
        'Include available partial answers. Exclude unrelated, superseded and rejected facts. Return [] if unknown.',
        question,
        JSON.stringify(records),
      ].join('\n');
      yield { panel, suite, id, method, prompt, records, target };
    }
    offset++;
  }
}

export function score({ records, target }, answer) {
  const valid = Array.isArray(answer) && answer.every(s => typeof s === 'string');
  const facts = valid ? answer : [];
  const lost = target.filter(s => !records.includes(s));
  const missed = target.filter(s => records.includes(s) && !facts.includes(s));
  const extra = facts.filter(s => !target.includes(s));
  return {
    lost,
    missed,
    extra,
    exact: valid && !lost.length && !missed.length && !extra.length && facts.length === target.length,
  };
}

async function measure(trial, cwd) {
  const start = performance.now();
  const { prompt, ...data } = trial;
  const result = { ...data, model };
  try {
    const run = promisify(execFile)(
      'codex',
      [
        'exec',
        '--ignore-user-config',
        '--ephemeral',
        '--no-read-memories',
        '--no-subagents',
        '--web-search',
        'disabled',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--json',
        '-m',
        model,
        '--effort',
        'low',
        '-',
      ],
      { cwd, timeout: 90000 },
    );
    run.child.stdin.end(prompt);
    const { stdout } = await run;
    const events = stdout.trim().split('\n').map(JSON.parse);
    result.usage = events.find(e => e.type === 'turn.completed')?.usage;
    const items = events.filter(e => e.type === 'item.completed').map(e => e.item);
    if (items.some(item => !['agent_message', 'reasoning', 'error'].includes(item.type))) {
      throw Error('Unexpected tool');
    }
    result.reply = items.findLast(item => item.type === 'agent_message')?.text;
    result.answer = JSON.parse(result.reply);
  } catch (error) {
    result.error = error instanceof SyntaxError ? 'invalid JSON' : String(error.code ?? 'unexpected event');
  }
  return { ...result, ...score(trial, result.answer), ms: Math.round(performance.now() - start) };
}

export async function live(path, jobs = trials()) {
  appendFileSync(path, '', { flag: 'wx' });
  const cwd = mkdtempSync(tmpdir() + '/vectors-');
  try {
    const queue = [...jobs];
    const write = row => appendFileSync(path, JSON.stringify(row) + '\n');
    const first = await measure(queue.shift(), cwd);
    write(first);
    if (!first.usage) throw Error('No usage on first trial. Check Codex login and model availability.');
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (queue.length) write(await measure(queue.shift(), cwd));
      }),
    );
  } finally {
    rmdirSync(cwd);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , action, path] = process.argv;
  if (action === 'live' && path) await live(path);
  else if (action === 'report' && path) {
    const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
    for (const method of methods) {
      const group = rows.filter(r => r.method === method);
      const sum = f => group.reduce((n, r) => n + f(r), 0);
      console.log(method, {
        n: group.length,
        exact: sum(r => Number(r.exact)),
        lostCases: sum(r => Number(r.lost.length > 0)),
        errors: sum(r => Number(!!r.error)),
        missedCases: sum(r => Number(r.missed.length > 0)),
        extraCases: sum(r => Number(r.extra.length > 0)),
        input: sum(r => r.usage?.input_tokens ?? 0),
        output: sum(r => r.usage?.output_tokens ?? 0),
        ms: sum(r => r.ms),
      });
    }
  } else console.log('node live.mjs live NEW.jsonl | node live.mjs report NEW.jsonl');
}

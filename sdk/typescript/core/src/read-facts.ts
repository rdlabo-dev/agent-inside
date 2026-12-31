import { loadTurn } from '#turn';
import type { Turn } from '#turn';
import type { ReadFactsPlugin, ReadMeasurement } from './types.js';

export function registerReadPlugins(plugins: readonly ReadFactsPlugin[] = []) {
  if (!Array.isArray(plugins)) throw new TypeError('Expected an array of read plugins');
  if (!plugins.length) return;
  const Turn = loadTurn();
  const registered: ReadFactsPlugin[] = [];
  let remaining = Turn.body_limit();
  try {
    for (const plugin of plugins) {
      const { id, provideReadFacts } = plugin;
      if (typeof id !== 'string' || id.length >= remaining || typeof provideReadFacts !== 'function')
        throw new TypeError('Expected a plugin ID and provideReadFacts method');
      remaining -= id.length + 1;
      registered.push({ id, provideReadFacts: provideReadFacts.bind(plugin) });
    }
  } catch (cause) {
    throw new TypeError('Invalid read plugin', { cause });
  }
  if (!Turn.valid_read_plugins(JSON.stringify(registered.map(plugin => plugin.id))))
    throw new TypeError('Invalid or duplicate read plugin ID');

  return function forTurn(turn: Turn, question: string, checkAccess: () => void) {
    let cached: { measurement: string; facts?: readonly string[] } | undefined;
    return function readFacts(schema: string) {
      // Recheck the current schema on every generation, even when retrying the same reads.
      const measurement = turn.read_measurement(schema);
      if (!measurement) return;
      if (!cached || cached.measurement !== measurement) {
        const replies = collect(registered, question, measurement, checkAccess);
        const facts = replies?.length && turn.read_facts(JSON.stringify(replies));
        cached = { measurement, facts: facts ? JSON.parse(facts) : undefined };
      }
      return cached.facts;
    };
  };
}

function collect(plugins: readonly ReadFactsPlugin[], question: string, measurement: string, checkAccess: () => void) {
  const { field, description, values }: Omit<ReadMeasurement, 'question'> = JSON.parse(measurement);
  const replies: [string, string[]][] = [];
  const Turn = loadTurn();
  const limit = Turn.text_limit();
  let remaining = Turn.body_limit();
  for (const { id, provideReadFacts } of plugins) {
    checkAccess();
    const input = Object.freeze({ question, field, description, values: Object.freeze([...values]) });
    try {
      const result: unknown = provideReadFacts(input);
      if (result === undefined) continue;
      if (result instanceof Promise) {
        // An accidental async plugin cannot contribute or leave an unhandled rejection.
        void result.catch(() => {});
        return;
      }
      if (!Array.isArray(result) || result.length !== values.length) return;
      // Copy bounded primitives only. Never serialize plugin-owned objects or call their toJSON.
      const facts: string[] = [];
      for (let i = 0; i < values.length; i++) {
        const fact = result[i];
        if (typeof fact !== 'string' || fact.length > limit || fact.length > remaining) return;
        remaining -= fact.length;
        facts.push(fact);
      }
      replies.push([id, facts]);
    } catch {
      return;
    }
  }
  return replies;
}

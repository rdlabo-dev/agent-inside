import { loadTurn } from '#turn';
import type { Turn } from '#turn';
import type { Catalog, Entry, ReadFactsPlugin, ReadMeasurement } from './types.js';

export function registerReadPlugins(plugins: readonly ReadFactsPlugin[] = []) {
  if (!Array.isArray(plugins)) throw new TypeError('Expected an array of read plugins');
  if (!plugins.length) return;
  const Turn = loadTurn();
  const registered: ReadFactsPlugin[] = [];
  let remaining = Turn.body_limit();
  try {
    for (const plugin of plugins) {
      const { id, provideReadFacts, matchesField } = plugin;
      if (typeof id !== 'string' || id.length >= remaining || typeof provideReadFacts !== 'function')
        throw new TypeError('Expected a plugin ID and provideReadFacts method');
      if (typeof matchesField !== 'function') throw new TypeError('Expected a matchesField method');
      remaining -= id.length + 1;
      registered.push({
        id,
        matchesField: matchesField.bind(plugin),
        provideReadFacts: provideReadFacts.bind(plugin),
      });
    }
  } catch (cause) {
    throw new TypeError('Invalid read plugin', { cause });
  }
  if (!Turn.valid_read_plugins(JSON.stringify(registered.map(plugin => plugin.id))))
    throw new TypeError('Invalid or duplicate read plugin ID');

  return function forTurn(turn: Turn, question: string, checkAccess: () => void) {
    let cached: { fields: string; facts?: readonly (string | null)[] } | undefined;
    return function readFacts(history: Entry[], outputs: ReadonlyMap<string, string>, answerReads?: Catalog) {
      const schemas = new Map<string, string>();
      for (const row of history) {
        if (!('call' in row) || schemas.has(row.call.name)) continue;
        const { name } = row.call;
        let schema = outputs.get(name);
        // Refresh only used definitions when the final reply offers no tools.
        const tool = answerReads?.get(name);
        if (tool?.read) {
          try {
            schema = JSON.stringify(tool.outputSchema());
          } catch {
            return;
          }
        }
        if (!schema) return;
        schemas.set(name, schema);
      }
      if (!schemas.size) return;
      const fields = turn.read_fields(JSON.stringify(Object.fromEntries(schemas)), registered.length);
      if (!fields) return;
      // History is append-only within one turn. Rust includes the read count in the key.
      if (cached?.fields !== fields) {
        const replies = collect(registered, question, turn, JSON.parse(fields).fields, checkAccess);
        const facts = replies && turn.read_facts(replies);
        cached = { fields, facts: facts ? JSON.parse(facts) : undefined };
      }
      return cached.facts;
    };
  };
}

function collect(
  plugins: readonly ReadFactsPlugin[],
  question: string,
  turn: Turn,
  fields: [string, string][],
  checkAccess: () => void,
) {
  const selections = plugins.map(({ matchesField }) => {
    const matches: boolean[] = [];
    for (const [field, description] of fields) {
      checkAccess();
      try {
        const result: unknown = matchesField(question, field, description);
        if (result instanceof Promise) void result.catch(() => {});
        if (typeof result !== 'boolean') break;
        matches.push(result);
      } catch {
        break;
      }
    }
    // Keep plugin indices stable, but never trust a partial selection.
    return matches.length === fields.length ? matches : fields.map(() => false);
  });
  const measurement = turn.read_measurement(JSON.stringify(selections));
  if (!measurement) return;
  const {
    field,
    description,
    values,
    column,
    plugins: selected,
  }: Omit<ReadMeasurement, 'question'> & { column: number; plugins: number[] } = JSON.parse(measurement);
  const replies: [string, string[]][] = [];
  const Turn = loadTurn();
  const limit = Turn.text_limit();
  const budget = Turn.body_limit();
  let remaining = budget;
  calculators: for (const index of selected) {
    const { id, provideReadFacts } = plugins[index];
    checkAccess();
    const input = Object.freeze({ question, field, description, values: Object.freeze([...values]) });
    try {
      const result: unknown = provideReadFacts(input);
      if (result instanceof Promise) void result.catch(() => {});
      if (!Array.isArray(result) || result.length !== values.length) continue;
      // Copy bounded primitives only. Never serialize plugin-owned objects or call their toJSON.
      const facts: string[] = [];
      let bytes = 0;
      for (let i = 0; i < values.length; i++) {
        const fact = result[i];
        if (typeof fact !== 'string' || fact.length > limit || /\p{Surrogate}/u.test(fact)) continue calculators;
        const size = Turn.read_fact_size(fact);
        bytes += size;
        if (!size || bytes > budget) continue calculators;
        facts.push(fact);
      }
      // A failed calculator must not spend another calculator's budget.
      if (bytes > remaining) return;
      remaining -= bytes;
      replies.push([id, facts]);
    } catch {
      continue;
    }
  }
  if (replies.length) return JSON.stringify([column, replies]);
}

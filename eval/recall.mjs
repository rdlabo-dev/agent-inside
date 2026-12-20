// Rows must already be authorized. Search only projected fields, never
// serialized records, which can include private display text or references.
const encoder = new TextEncoder();

// The active budget is a retrieval target. Always give the nearest turn
// a chance to survive final packing, even if it alone exceeds the target.
/** Select relevant turns from the history the caller may access. */
export function recallTurns(rows, question, policy) {
  const turns = [];
  let current;
  for (const [index, row] of rows.entries()) {
    if (policy.startsTurn(row, rows[index - 1])) {
      current = policy.include?.(row) === false ? undefined : [row];
      if (current) turns.push(current);
    } else if (current && policy.belongs?.(row, current[0]) !== false) {
      current.push(row);
    }
  }
  const active = [];
  let remaining = policy.activeBudget;
  while (turns.length) {
    const entries = turns.at(-1).map(row => policy.project(row, false));
    const cost = encoder.encode(JSON.stringify(entries)).length;
    if (active.length && cost > remaining) break;
    active.push(entries);
    remaining -= cost;
    turns.pop();
  }
  const recent = active.reverse().flat();
  if (!turns.length || !question) return { archived: [], recent };

  const segmenter = new Intl.Segmenter(policy.locale, { granularity: 'word' });
  const normalize = value => value.normalize('NFKC').toLocaleLowerCase(policy.locale ?? 'und');
  function words(text) {
    return Array.from(segmenter.segment(text))
      .filter(({ isWordLike }) => isWordLike)
      .map(({ segment }) => segment);
  }
  const terms = words(normalize(question)).map(word => ({ word, weight: Array.from(word).length }));
  const needsBoundaries = terms.some(({ weight }) => weight === 1);
  let best = 0;
  let match;
  for (const turn of turns) {
    const text = normalize(turn.map(row => policy.searchable(row)).join(' '));
    // Keep partial matches for longer terms, but require a whole word for single characters.
    const tokens = needsBoundaries ? new Set(words(text)) : undefined;
    const score = terms.reduce((sum, { word, weight }) => {
      const found = weight === 1 ? tokens?.has(word) : text.includes(word);
      return found ? sum + weight : sum;
    }, 0);
    if (score > 0 && score >= best) {
      best = score;
      match = turn;
    }
  }
  if (!match) return { archived: [], recent };
  // Newest wins ties. Include competing snapshots of the same subjects
  // in chronological order, without following unrelated transitive links.
  const subjects = new Set(match.flatMap(row => policy.subjects?.(row) ?? []));
  const archived = turns
    .filter(turn => turn === match || turn.some(row => policy.subjects?.(row).some(key => subjects.has(key))))
    .flatMap(turn => turn.map(row => policy.project(row, true)));
  return { archived, recent };
}

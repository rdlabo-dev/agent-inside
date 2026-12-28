import { render } from './field-hints.mjs';
// Prototype restricted to one disclosed property and one read tool.
// A second field may qualify the number. Keep the original text then.
export function singleMeasurement(notes, reads, field) {
  const names = Object.keys(notes);
  if (names.length !== 1 || !reads.length) return null;
  const name = names[0];
  const keys = Object.keys(notes[name]);
  if (keys.length !== 1) return null;
  const key = keys[0];
  for (const read of reads) {
    const row = read.value;
    if (
      read.name !== name ||
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      Object.keys(row).length !== 1 ||
      !Object.hasOwn(row, key) ||
      !Number.isFinite(row[key]) ||
      row[key] < 0 ||
      row[key] > Number.MAX_SAFE_INTEGER
    )
      return null;
  }
  const label = notes[name][key];
  const data = field(key, label);
  if (!data?.meaning.entity || !data.meaning.unit) return null;
  return { name, key, label, unit: data.meaning.unit, compact: data.compact };
}

// The caller must own an explicit predicate and the complete ordered ID set.
// No extraction of a predicate from a general question or a previous turn.
export function select(notes, reads, ids, condition, parser) {
  const info = singleMeasurement(notes, reads, parser.field);
  if (!info || ids.length !== reads.length || new Set(ids).size !== ids.length) return null;
  const matched = [];
  for (const [i, read] of reads.entries()) {
    if (typeof read.id !== 'string' || !read.id || read.id !== ids[i]) return null;
    const result = parser.compareDecimal(String(read.value[info.key]), info.unit, condition);
    if (!result) return null;
    if (result.matches) matched.push(read.id);
  }
  return matched;
}

export function equivalence(notes, reads, question, parser) {
  const info = singleMeasurement(notes, reads, parser.field);
  if (!info) return null;
  const fact = parser.equation(question, info.unit);
  if (!fact) return null;
  return { ...info, fact };
}

export function conversionLines(notes, reads, question, parser) {
  const item = equivalence(notes, reads, question, parser);
  const original = (data, style = 'nestedOriginal') => render(data, parser.field, style);
  const add = label => (item ? { [item.name]: { [item.key]: label + ' ' + item.fact } } : notes);
  const compact = add(item?.compact);
  return {
    convert: original(add(item?.label)),
    short: original(compact),
    flat: original(notes, 'flatOriginal'),
    lean: original(compact, 'flatOriginal'),
  };
}

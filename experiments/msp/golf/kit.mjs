// Alternative implementation for the size experiment. Its only projection
// is the original definition plus one exact, explicit unit identity.
import property from './property.mjs';
import { descriptions, finalReads, insert } from '../field-hints.mjs';
import { equivalence } from '../measurement.mjs';
export { property };
const powers = { mm: 0, cm: 1, m: 3, km: 6 };
export function equation(question, unit) {
  if (
    !Object.hasOwn(powers, unit) ||
    question.length > 16384 ||
    question.includes('\0') ||
    new TextEncoder().encode(question).length + unit.length >= 16384
  )
    return null;
  let found = null;
  // Always consume a whole numeric run, even if no unit follows.
  for (const { index, 0: literal, 1: raw, 2: from } of question.matchAll(/([0-9][0-9.]*)(?:[ \t]*([mck]?m))?/g)) {
    if (!from) continue;
    const left = question.slice(0, index),
      right = question.slice(index + literal.length);
    if (
      found ||
      raw.length > 32 ||
      !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw) ||
      /[a-z.,:#_]$/i.test(left) ||
      /[\p{N}+\-−/×–〜~]$/u.test(left.trimEnd()) ||
      /^[a-z\p{N}]/iu.test(right) ||
      /^(?:[/^<_×−–〜~]|per )/u.test(right.trimStart())
    )
      return null;
    found = { raw, from };
  }
  if (!found || found.from === unit) return null;
  const { raw, from } = found;
  const [whole, part = ''] = raw.split('.');
  const digits = whole + part;
  const pos = whole.length + powers[from] - powers[unit];
  const a = digits.slice(0, Math.max(pos, 0)).padEnd(pos, '0').replace(/^0+/, '') || '0';
  const b = ('0'.repeat(Math.max(-pos, 0)) + digits.slice(Math.max(pos, 0))).replace(/0+$/, '');
  return raw + from + '=' + a + (b ? '.' + b : '') + unit;
}
const parser = {
  equation,
  field(k, s) {
    const meaning = property(k, s);
    return meaning && { meaning };
  },
};
export function attach(request, visible, atLimit) {
  const reads = finalReads(request, atLimit);
  const notes = descriptions(visible, reads);
  if (!Object.keys(notes).length) return request;
  const question = request.prompt.findLast(m => m.role === 'user').content[0].text;
  // Leave a previously prefixed turn untouched. Never parse the prefix as evidence.
  if (question.startsWith('{"lookupDescriptions":')) return request;
  const info = equivalence(notes, reads, question, parser);
  if (info) notes[info.name][info.key] += ' ' + info.fact;
  const line = JSON.stringify({ lookupDescriptions: notes }) + '\n';
  return insert(request, line);
}

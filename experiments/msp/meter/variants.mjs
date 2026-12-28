import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { descriptions, render } from '../field-hints.mjs';
import { conversionLines } from '../measurement.mjs';
import { tokens } from './tokenizer.mjs';

export function sha(x) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
function last(request) {
  return request.input.findLast(x => x.role === 'user').content[0];
}
function prefix(values) {
  return JSON.stringify({ lookupDescriptions: values }) + '\n';
}

// Only for synthetic final-answer records. The producer is responsible for
// verifying that each definition was visible at the time of the lookup.
export function receipts(request) {
  const start = request.input.findLastIndex(x => x.role === 'user');
  assert(start >= 0 && !request.tools?.length);
  const pending = new Map(),
    seen = new Set(),
    reads = [];
  for (const entry of request.input.slice(start + 1)) {
    if (entry.type === 'function_call') {
      assert(entry.call_id && !seen.has(entry.call_id));
      seen.add(entry.call_id);
      pending.set(entry.call_id, entry.name);
    }
    if (entry.type === 'function_call_output') {
      assert(pending.has(entry.call_id));
      const name = pending.get(entry.call_id);
      pending.delete(entry.call_id);
      reads.push({ name, value: JSON.parse(entry.output) });
    }
  }
  assert.equal(pending.size, 0);
  return reads;
}

export function variants(sample, project, reference, equation) {
  const { id, group, base, visible, full, words, hashes } = sample;
  const reads = receipts(base);
  const notes = descriptions(new Map(Object.entries(visible)), reads);
  const lines = { main: '', fields: render(notes, project, 'nestedOriginal') };
  if (words && Object.keys(words).length) lines.terms = prefix(words);
  if (full && Object.keys(full).length) lines.full = prefix(full);
  lines.object = render(notes, project, 'nestedObject');
  lines.compact = render(notes, project, 'nestedCompact');
  if (reference && ['business', 'price'].includes(group)) {
    lines.manual = render(
      notes,
      (key, text) => {
        if (Object.hasOwn(reference, text)) return { meaning: reference[text] };
        const parsed = project(key, text);
        assert(parsed, 'Missing independent example for ' + key);
        return parsed;
      },
      'nestedObject',
    );
  }
  const question = last(base).text;
  if (equation) Object.assign(lines, conversionLines(notes, reads, question, { field: project, equation }));
  const without = tokens(question),
    original = tokens(lines.fields + question);
  const rows = {};
  for (const [method, line] of Object.entries(lines)) {
    const request = structuredClone(base);
    last(request).text = line + question;
    const bytes = Buffer.byteLength(JSON.stringify(request));
    assert(bytes <= 65536, 'over budget ' + id);
    const hash = sha(request);
    if (hashes?.[method]) assert.equal(hash, hashes[method], id + ' ' + method);
    // Remove exactly the line. Prove the entire remainder is identical,
    // including order, the developer instruction and raw function output.
    const restored = structuredClone(request);
    last(restored).text = last(restored).text.slice(line.length);
    assert.deepEqual(restored, base);
    const n = tokens(last(request).text);
    rows[method] = {
      hash,
      request,
      bytes,
      added: n - without,
      delta: n - original,
      changed: line !== lines.fields,
      line,
    };
  }
  return rows;
}

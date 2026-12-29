import { isDeepStrictEqual as same } from 'node:util';
import { policy } from '../planning/prototype/decisions.mjs';
import { display } from './display.mjs';

const sentence = 'Verify current facts with authorized tools. ';

export function initial(item, enabled) {
  if (!enabled || item.role !== 'developer' || !item.content?.startsWith?.(sentence)) return item;
  return { ...item, content: item.content.slice(sentence.length) };
}

function disclosed(definition) {
  const tag = definition?.description?.split('\nOutput: ');
  if (tag?.length !== 2) return;
  try {
    return JSON.parse(tag[1]).anyOf[0].properties;
  } catch {
    return;
  }
}

// Ignore historical calls. A supplied string stays a string even when its contents look like JSON.
function viewOf(raw, receipts, definitions, defs, view) {
  if (!receipts.length) return;
  const user = raw.input.findLastIndex(x => x.role === 'user');
  if (user < 0) return;
  const current = raw.input.slice(user + 1);
  const calls = current.filter(x => x.type === 'function_call');
  const slots = current.filter(x => x.type === 'function_call_output');
  if (
    calls.length !== receipts.length ||
    slots.length !== calls.length ||
    new Set(calls.map(c => c.call_id)).size !== calls.length
  )
    return;
  const edits = new Map();
  for (const [i, receipt] of receipts.entries()) {
    const call = calls[i],
      slot = slots[i];
    const { name, args, value, decision } = receipt;
    if (
      !call.call_id ||
      slot.call_id !== call.call_id ||
      call.name !== name ||
      !Object.hasOwn(defs, name) ||
      current.indexOf(call) >= current.indexOf(slot)
    )
      return;
    try {
      if (!same(JSON.parse(call.arguments), args) || !same(JSON.parse(slot.output), value)) return;
    } catch {
      return;
    }
    if (decision !== 'read' || defs[name].blocked || value?.unavailable === true) continue;
    const refs = defs[name].refs;
    const recover = !raw.tools?.length && (view.includes('M') || view === (refs ? 'R' : 'F'));
    const out = display({
      data: value,
      properties: recover ? definitions.get(name) : undefined,
      refs,
      restore: recover,
      pack: view.includes('N'),
    });
    if (out) edits.set(slot, out);
  }
  if (!edits.size) return;
  const input = raw.input.map(x => (edits.has(x) ? { ...x, output: JSON.stringify(edits.get(x).data) } : x));
  return { body: { ...raw, input }, kinds: Array.from(edits.values(), x => x.kind) };
}

// Only a static app declaration can enroll a tool in the internal plan contract.
// Other tools remain callable with their original definitions and validation.
export function createPolicy({ omit, plan, view }, defs, record) {
  let step = 0;
  const definitions = new Map();
  const declared = Object.fromEntries(
    Object.entries(defs).filter(
      ([, d]) => d.layout && !d.blocked && d.input && d.output && !Object.hasOwn(d.input, '_plan'),
    ),
  );
  const variant = plan !== 'B0' && Object.keys(declared).length ? plan : 'B0';
  const decide = policy({ variant }, declared, record);
  record.shown = [];
  return (raw, receipts, prior) => {
    const first = step++ === 0;
    if (first && view) {
      for (const def of raw.tools ?? []) definitions.set(def.name, disclosed(def));
    }
    const work = decide(raw, receipts, prior);
    if (work.local) return work;
    if (first) {
      const head = initial(raw.input[0], omit);
      record.omitted = head !== raw.input[0];
      if (record.omitted) work.body = { ...work.body, input: [head, ...work.body.input.slice(1)] };
    } else if (view) {
      const result = viewOf(raw, receipts, definitions, defs, view);
      if (result) {
        work.body = result.body;
        record.shown.push(...result.kinds);
      }
    }
    return work;
  };
}

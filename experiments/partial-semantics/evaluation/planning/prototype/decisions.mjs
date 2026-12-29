import { isDeepStrictEqual as same } from 'node:util';
import { encode, decode } from './contract.mjs';
import { evaluatePlan } from './executor.mjs';
function message(text) {
  return {
    type: 'message',
    id: 'item0',
    role: 'assistant',
    content: [{ type: 'output_text', text, annotations: [] }],
    status: 'completed',
  };
}

export function translated(sem, format) {
  if (sem.sources.length !== 1) return;
  const source = sem.sources[0];
  if (sem.banned.includes(source)) return;
  const prose = format === 'reason' || format === 'free';
  const t = sem.table;
  if (t) {
    const { result, measure, unique, ...rule } = t;
    const operation =
      result === 'ids' ? { select: sem.select ?? [t.id] } : { aggregate: measure ? [result, measure] : [result] };
    const render = prose ? 'model' : result === 'ids' ? 'list' : 'scalar';
    return { source, plan: { ...rule, distinct: !!unique, ...operation, render } };
  }
  if (sem.dialog?.when === 'live' && !sem.dialog.missing && sem.dialog.result)
    return { source, plan: { select: sem.select ?? [sem.dialog.result], render: prose ? 'model' : 'scalar' } };
}
function labels(items) {
  return items.map((_, i) => '{item' + (i + 1) + '}');
}
function expand(data, facts) {
  const txt = data.output
    .filter(x => x.type === 'message')
    .flatMap(o => o.content.map(c => c.text))
    .join('');
  const refs = labels(facts.items);
  if (data.output.some(x => x.type === 'function_call') || !same(txt.match(/\{item\d+\}/g), refs)) return;
  const output = txt.replace(/\{item(\d+)\}/g, (_, n) => Object.values(facts.items[Number(n) - 1]).join(' '));
  return { ...data, output: [message(output)] };
}
function present(raw, variant, value, source) {
  const body = structuredClone(raw);
  const slot = body.input.findLast(x => x.type === 'function_call_output');
  const { facts, proof } = value;
  if (variant === 'E1') {
    slot.output = JSON.stringify({ observation: JSON.parse(slot.output), computed: facts });
  } else {
    const labelled = variant === 'E4' && facts.items?.length;
    const fields = new Set(proof.flatMap(row => Object.keys(row)));
    const original = body.tools?.find(t => t.name === source);
    let descriptions = {};
    if (original) {
      const tag = original.description?.split('\nOutput: ').at(-1);
      if (tag) {
        try {
          const cols = JSON.parse(tag).anyOf[0].properties;
          const output = Object.values(cols).find(x => x.type === 'array')?.items.properties ?? cols;
          descriptions = Object.fromEntries(
            Object.entries(output)
              .filter(([k]) => fields.has(k))
              .map(([k, v]) => [k, v.description]),
          );
        } catch {
          /* Static shape unavailable. Preserve the reference keys. */
        }
      }
    }
    const view = { computed: facts, evidence: proof, columns: descriptions };
    slot.output = JSON.stringify(view);
    if (original)
      original.description =
        (original.description ?? '').split('\nOutput: ')[0] +
        '\nCurrent result view includes computed facts, supporting evidence rows and column descriptions.';
    if (labelled) {
      body.tools = [];
      const refs = labels(facts.items);
      body.input.push({
        role: 'developer',
        content:
          'Write only the requested prose and explanations. Use these literal placeholders once each, in order, instead of repeating identifiers and selected fields: ' +
          refs.join(' ') +
          '. The application will insert the corresponding values from computed.items, in their displayed field order. Explain each matching item using only evidence.',
      });
      return { body, expand: d => expand(d, facts) };
    }
  }
  return { body };
}
export function policy({ variant, execution = 'E3', oracle, hybrid }, defs, r) {
  let candidate;
  r.variant = variant;
  r.execution = execution;
  r.initiated = 0;
  if (variant === 'B6') candidate = oracle;
  function decide(raw, receipts, prior) {
    if (!r.initiated++) {
      const automatic = hybrid?.start?.(raw, defs, r, prior);
      if (automatic) return automatic;
      if (variant === 'B0' || variant === 'B6') return { body: raw };
      const body = encode(raw, variant, defs);
      hybrid?.hints?.(body, defs, r);
      return {
        body,
        after(d) {
          const decoded = decode(d, variant, defs);
          r.planCount = decoded.count ?? 0;
          candidate = decoded.proposal;
          if (decoded.retry) r.malformed = true;
          if (decoded.count && !candidate) r.planState = 'unbound';
          return decoded.data;
        },
      };
    }
    if (r.initiated !== 2 || !candidate || r.proposals.length !== 1 || receipts.length !== 1) return { body: raw };
    const single = receipts[0],
      { source, plan } = candidate;
    r.candidate = candidate;
    const current = raw.input.slice(raw.input.findLastIndex(x => x.role === 'user') + 1);
    const calls = current.filter(x => x.type === 'function_call'),
      slots = current.filter(x => x.type === 'function_call_output');
    if (
      calls.length !== 1 ||
      slots.length !== 1 ||
      calls[0].call_id !== slots[0].call_id ||
      source !== calls[0].name ||
      single.name !== source ||
      single.decision !== 'read' ||
      !same(single.args, JSON.parse(calls[0].arguments)) ||
      !same(single.value, JSON.parse(slots[0].output)) ||
      !same(single.args, r.proposals[0].args)
    ) {
      r.planState = 'unbound';
      return { body: raw };
    }
    if (execution === 'E0') {
      r.planState = 'ignored';
      return { body: raw };
    }
    if (hybrid?.reject?.(plan, defs[source], r)) {
      r.planState = 'conflict';
      return { body: raw };
    }
    const value = evaluatePlan(plan, defs[source], single.value);
    r.planState = value.state;
    if (value.state !== 'ok') return { body: raw };
    r.computation = value.facts;
    const { text } = value;
    if (execution === 'E3' || (execution === 'E4' && plan.render !== 'model')) {
      if (text === undefined) {
        r.planState = 'open';
        return { body: raw };
      }
      return { local: 'answer', text };
    }
    const out = present(raw, execution, value, source);
    r.enriched = true;
    return { body: out.body, after: out.expand };
  }
  return decide;
}

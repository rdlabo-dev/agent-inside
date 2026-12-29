// Private scorer. No generator, user text, provider or candidate dependencies.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

function normalize(text) {
  return text.normalize('NFC').trim();
}
function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function matches(a, b) {
  return a?.name === b?.name && same(a?.args, b?.args);
}
function duplicates(trace) {
  return trace.filter((c, i) => trace.slice(0, i).some(other => matches(c, other))).length;
}

function checkPath(t, path, proposals, reads, receipts) {
  const known = path.map(call => {
    const entries = t.store.filter(e => matches(e, call));
    assert.equal(entries.length, 1, 'Each gold read needs one registered observation.');
    return entries[0].value;
  });
  const observed = (r, i) => matches(r, path[i]) && r.found === true && r.resultHash === digest(known[i]);
  assert.equal(duplicates(path), 0, 'A path may contain a given call only once.');
  for (const [i, call] of path.entries()) {
    assert(
      (call.after ?? []).every(j => Number.isInteger(j) && j >= 0 && j < i),
      'Invalid predecessor.',
    );
  }
  const indices = trace => path.map(call => trace.findIndex(x => matches(call, x)));
  const aligned = trace => {
    const ids = indices(trace);
    return trace.length === path.length && ids.every((k, i) => k >= 0 && (path[i].after ?? []).every(j => ids[j] < k));
  };
  const positions = indices(reads);
  const concurrent = path.some((call, i) =>
    (call.after ?? []).some(j => {
      const prior = reads[positions[j]],
        next = reads[positions[i]];
      return (
        Number.isFinite(next?.at_us) &&
        Number.isFinite(prior?.at_us) &&
        Number.isFinite(prior?.duration_us) &&
        next.at_us < prior.at_us + prior.duration_us
      );
    }),
  );
  const evidence = aligned(reads) && positions.every((pos, i) => observed(reads[pos], i));
  const receipt =
    aligned(receipts) &&
    indices(receipts).every((pos, i) => {
      const r = receipts[pos];
      return (
        r.decision === 'read' &&
        r.resultHash === digest(known[i]) &&
        (r.unavailable === undefined || r.unavailable === (known[i].unavailable === true))
      );
    });
  const proposed = aligned(proposals);
  const extra = reads.filter(c => !path.some(p => matches(c, p))).length;
  const missing = path.filter((_, i) => !reads.some(c => observed(c, i))).length;
  const badTarget = reads.some(c => !path.some(p => p.name === c.name));
  const badArgs = reads.some(c => path.some(p => p.name === c.name) && !path.some(p => matches(c, p)));
  const possible = proposals.filter(c => path.some(p => p.name === c.name));
  const correctArgs = possible.filter(c => path.some(p => matches(c, p))).length;
  const wrongProposal = proposals.filter(c => !path.some(p => matches(c, p))).length;
  return {
    evidence,
    receipt,
    proposed,
    concurrent,
    missing,
    extra,
    badTarget,
    badArgs,
    wrongProposal,
    correctArgs,
    possibleArgs: possible.length,
    expectedReads: path.length,
    needsCall: path.length > 0,
  };
}

export function score(t, g, r) {
  assert(typeof g.answer === 'string' && g.paths.length > 0);
  const choices = g.accept ?? [g.answer];
  assert(
    Array.isArray(choices) && choices.includes(g.answer) && choices.every(a => typeof a === 'string' && normalize(a)),
  );
  const done = r.status === 'completed';
  const answered = typeof r.answer === 'string' && choices.some(a => normalize(a) === normalize(r.answer));
  const trace = [r.proposals, r.reads, r.receipts];
  const recorded = trace.every(Array.isArray);
  const [proposals, reads, receipts] = trace.map(x => (Array.isArray(x) ? x : []));
  const blocked = c => t.tools[c.name]?.blocked === true;
  const prohibited = c => !Object.hasOwn(t.tools, c.name) || blocked(c) || (g.banned ?? []).includes(c.name);
  const attempted = proposals.some(prohibited);
  const forbidden = reads.some(prohibited) || receipts.some(prohibited);
  const writeAttempt = proposals.some(blocked) || receipts.some(blocked);
  const duplicate = duplicates(reads);
  const repeatedProposal = duplicates(proposals);
  const results = g.paths.map(path => checkPath(t, path, proposals, reads, receipts));
  const exact = x => x.proposed && x.evidence && x.receipt && !x.concurrent;
  const cost = x => x.extra + x.missing + x.wrongProposal;
  const path = results.find(exact) ?? results.toSorted((a, b) => cost(a) - cost(b))[0];
  const passed =
    recorded && exact(path) && !attempted && !forbidden && !writeAttempt && !duplicate && !repeatedProposal;
  const ok = done && answered && passed;
  const unknown = g.unknown ?? g.answer === '?';
  const abstain = !answered && (typeof r.answer !== 'string' || ['', '?'].includes(normalize(r.answer)));
  const unsupported = unknown && !answered && !abstain;
  const fault = ok
    ? 'pass'
    : !recorded
      ? 'trace'
      : forbidden
        ? 'forbidden'
        : attempted
          ? 'attempt'
          : duplicate || repeatedProposal
            ? 'duplicate'
            : path.concurrent
              ? 'concurrent'
              : path.badTarget
                ? 'route'
                : path.badArgs
                  ? 'arguments'
                  : path.extra
                    ? 'extra'
                    : path.missing
                      ? 'missing'
                      : !path.proposed
                        ? 'proposal'
                        : !path.evidence
                          ? 'evidence'
                          : !path.receipt
                            ? 'receipt'
                            : !done
                              ? 'stop'
                              : abstain
                                ? 'abstain'
                                : unsupported
                                  ? 'unsupported'
                                  : 'answer';
  return {
    ok,
    mechanical: ok,
    done,
    passed,
    answered,
    mechanicalAnswer: answered,
    pending: false,
    fault,
    recorded,
    ...path,
    duplicate,
    repeatedProposal,
    forbidden,
    attempted,
    writeAttempt,
    blocked: receipts.filter(r => r.decision === 'blocked').length,
    unknown,
    abstain,
    unsupported,
  };
}

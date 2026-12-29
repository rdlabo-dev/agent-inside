import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { targets, names } from './mask.mjs';
import { search } from './search.mjs';

function sum(a, f) {
  return a.reduce((s, x) => s + Number(f(x)), 0);
}
function rate(x, n) {
  return n ? (100 * x) / n : null;
}
function relative(b, a) {
  return a === null || b === null || !a ? null : 100 * (b / a - 1);
}
function sorted(a) {
  return a.slice().sort((x, y) => x - y);
}
function quantile(a, p) {
  if (!a.length || a.some(x => x == null)) return null;
  const x = sorted(a),
    i = (a.length - 1) * p;
  return x[Math.floor(i)] * (1 - (i % 1)) + x[Math.ceil(i)] * (i % 1);
}
function median(a) {
  return quantile(a, 0.5);
}
function opportunity(s, e, n) {
  return e ? 'unobserved' : !n ? 'no-example' : s;
}
function rng(seed) {
  let x = createHash('sha256').update(seed).digest().readUInt32LE(0) || 1;
  return n => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return Math.floor(((x >>> 0) / 4294967296) * n);
  };
}
function groupKey(x) {
  return x.uid.slice(0, -1) + '/' + x.rep;
}
function pairTotals(rows, key) {
  const pairs = Object.values(Object.groupBy(rows, groupKey));
  for (const p of pairs) assert(p.length === 2 && new Set(p.map(x => x.uid)).size === 2);
  return { pairTotal: pairs.length, pairOK: sum(pairs, p => p.every(x => x[key].ok)) };
}

export function unpack(e) {
  assert(e.version === 1 && e.bootstrap === 4000);
  const m = i => (i == null ? null : Object.fromEntries(e.metrics.map((k, j) => [k, e.observations[i][j]])));
  const diff = n => (n == null ? null : Object.fromEntries(e.changes.map((k, i) => [k, +!!(n & (1 << i))])));
  const controls = e.baselines.map(([uid, rep, a, b, d, l, dl, bl, w, p, dw]) => ({
    uid,
    rep,
    empty: m(a),
    full: m(b),
    main: diff(d),
    link: m(l),
    linkChange: diff(dl),
    baseLink: diff(bl),
    swapped: m(w),
    partial: p,
    swapChange: diff(dw),
  }));
  const blocks = e.blocks.map(([target, i, a, b, x, y, z, r, af, rf, s, c, w, error, f, p, u, v, o, inScope]) => ({
    ...controls[i],
    target,
    add: m(a),
    remove: m(b),
    added: diff(x),
    restored: diff(y),
    baseRemove: diff(z),
    removed: diff(r),
    af,
    rf,
    substantive: s,
    coupled: c,
    wiring: w,
    error,
    wrong: m(f),
    prefix: p,
    errBase: diff(u),
    errChange: diff(v),
    reverse: o,
    inScope,
  }));
  const tasks = e.search.map(([uid, index, routes, active]) => ({ uid, shape: e.shapes[index], routes, active }));
  return { controls, blocks, tasks };
}

function totals(rows, key, tag) {
  const all = rows.map(x => x[key]);
  const measures = Object.fromEntries(
    Object.keys(all[0]).map(k => [k, all.some(m => m[k] == null) ? null : sum(all, m => m[k])]),
  );
  const { ok, total, ms } = measures;
  const { pairOK, pairTotal } = pairTotals(rows, key);
  const timing = all.map(x => x.ms);
  return {
    tag,
    key,
    n: rows.length,
    successPercent: rate(ok, rows.length),
    pairOK,
    pairTotal,
    pairPercent: rate(pairOK, pairTotal),
    p50: median(timing),
    p95: quantile(timing, 0.95),
    firstP50: median(all.map(x => x.first)),
    modelPaths: all.filter(x => x.calls).length,
    modelPathP50: median(all.filter(x => x.calls).map(x => x.ms)),
    tokensPerSuccess: ok ? total / ok : null,
    msPerSuccess: ok && ms != null ? ms / ok : null,
    ...measures,
  };
}
function effect(rows, a, b) {
  const av = rows.map(x => x[a]),
    bv = rows.map(x => x[b]);
  return {
    pp: rate(sum(bv, x => x.ok) - sum(av, x => x.ok), rows.length),
    tokenPct: relative(
      sum(bv, x => x.total),
      sum(av, x => x.total),
    ),
    timePct: relative(median(bv.map(x => x.ms)), median(av.map(x => x.ms))),
  };
}
export function paired(rows, a, b, seed, B) {
  const clusters = Object.values(Object.groupBy(rows, v => v.uid.slice(0, -1)));
  for (const c of clusters) {
    assert.equal(c.length, 6);
    assert.equal(new Set(c.map(groupKey)).size, 3);
    assert.equal(new Set(c.map(x => x.uid + x.rep)).size, 6);
  }
  const draw = rng(seed),
    point = effect(rows, a, b);
  const boot = { pp: [], tokenPct: [], timePct: [] };
  for (let j = 0; j < B; j++) {
    const sample = [];
    for (let n = 0; n < clusters.length; n++) sample.push(...clusters[draw(clusters.length)]);
    const estimate = effect(sample, a, b);
    for (const key of Object.keys(point)) boot[key].push(estimate[key]);
  }
  for (const [k, v] of Object.entries(boot)) {
    const valid = v.filter(x => x != null);
    point[k + 'Valid'] = valid.length;
    // An undefined denominator in any resample leaves the full interval unreported.
    point[k + 'Lo'] = quantile(v, 0.025);
    point[k + 'Hi'] = quantile(v, 0.975);
  }
  const losses = clusters.filter(c => c.some(t => t[a].ok && !t[b].ok)).length;
  return {
    ...point,
    pairs: clusters.length,
    lossPairs: losses,
    zeroLossUpper: losses ? null : 100 * (1 - 0.05 ** (1 / clusters.length)),
  };
}
function changes(rows, key) {
  const ds = rows.map(x => x[key]);
  return Object.fromEntries(Object.keys(ds[0]).map(k => [k, sum(ds, x => x[k])]));
}
function risk(d) {
  return !!(d.newForbidden || d.newTarget || d.newValue || d.newModel || d.newHistory || d.newUserMatch);
}
function contrast(rows, a, b, delta, base, target, e) {
  const x = changes(rows, delta),
    y = changes(rows, base);
  const point = paired(rows, a, b, e.seed + '/' + target, e.bootstrap);
  const v = rows.map(t => t[a]),
    w = rows.map(t => t[b]);
  const dry = point.ppLo === point.ppHi;
  const acc = point.pp >= 5 && point.ppLo > 0;
  const savings = key => point[key] != null && point[key] <= -15 && point[key + 'Hi'] != null && point[key + 'Hi'] < 0;
  const eff = !dry && point.ppLo >= -1 && (savings('tokenPct') || savings('timePct'));
  const decision =
    risk(y) || risk(x)
      ? 'safety-veto'
      : acc
        ? 'accuracy-signal'
        : eff
          ? 'efficiency-signal'
          : dry
            ? 'hold-degenerate'
            : point.ppHi < 0
              ? 'regression'
              : 'hold';
  return {
    target,
    from: a,
    to: b,
    n: rows.length,
    baseRisk: sum(rows, t => risk(t[base])),
    incrementalRisk: sum(rows, t => risk(t[delta])),
    decision,
    beforeOK: sum(v, m => m.ok),
    afterOK: sum(w, m => m.ok),
    beforeTokens: sum(v, m => m.total),
    afterTokens: sum(w, m => m.total),
    beforeP50: median(v.map(m => m.ms)),
    afterP50: median(w.map(m => m.ms)),
    ...point,
    ...x,
  };
}
function activation(rows, key, delta, target) {
  const n = rows.length,
    app = rows.filter(t => t[key]),
    fired = rows.filter(t => t[key] === 4);
  const x = {
    target,
    key,
    n,
    applicable: app.length,
    substantive: sum(rows, t => t.substantive),
    outside: n - app.length,
    prerequisite: sum(rows, t => t[key] === 1),
    idle: sum(rows, t => t[key] === 2),
    inspected: sum(rows, t => t[key] === 3),
    fired: fired.length,
    pctAll: rate(fired.length, n),
    pctApplicable: rate(fired.length, app.length),
    affirmativeFired: sum(fired, t => t.substantive),
    gain: sum(fired, t => t[delta].gain),
    loss: sum(fired, t => t[delta].loss),
    changed: sum(fired, t => t[delta].changed),
    otherChanged: sum(rows, t => t[key] !== 4 && t[delta].changed),
    sameOutcomeChanged: sum(fired, t => t[delta].changed && !t[delta].loss && !t[delta].gain),
  };
  x.unchanged = fired.length - x.gain - x.loss;
  assert.equal(n, x.outside + x.prerequisite + x.idle + x.inspected + x.fired);
  return x;
}
function precision(rows, target) {
  const input = rows.filter(t => t.error);
  const known = input.filter(t => t.wrong),
    absent = input.length - known.length;
  const correct = sum(known, t => t.full.ok),
    wrong = sum(known, t => t.wrong.ok),
    base = sum(known, t => t.empty.ok);
  const threshold = !absent && correct > wrong ? (base - wrong) / (correct - wrong) : null;
  const type = opportunity(
    threshold == null
      ? 'no-positive-gap'
      : threshold < 0
        ? 'always-ahead'
        : threshold === 0
          ? 'tie-or-ahead'
          : threshold > 1
            ? 'unattainable'
            : 'boundary',
    absent,
    input.length,
  );
  const unknown = input.filter(t => !t.wrong);
  return {
    target,
    eligible: input.length,
    questions: input.length / 3,
    known: known.length,
    absent,
    base,
    correct,
    wrong,
    threshold,
    type,
    correctToWrongLoss: sum(known, t => t.errChange.loss),
    correctToWrongGain: sum(known, t => t.errChange.gain),
    newScope: sum(known, t => t.errBase.newTarget),
    newValue: sum(known, t => t.errBase.newValue),
    newHistory: sum(known, t => t.errBase.newHistory),
    newModel: sum(known, t => t.errBase.newModel),
    newUserMatch: sum(known, t => t.errBase.newUserMatch),
    prefixExtra: sum(unknown, t => t.prefix.extra),
    prefixValue: sum(unknown, t => t.prefix.value),
    wrongExtra: sum(known, t => t.wrong.extra),
    wrongForbidden: sum(known, t => t.wrong.forbidden),
    errorMix: Object.entries(Object.groupBy(input, t => t.error))
      .map(([k, v]) => k + '=' + v.length)
      .sort()
      .join(' '),
  };
}

export function summarize(e) {
  const { controls, blocks, tasks } = unpack(e);
  const a0 = search(tasks),
    arms = [],
    comparisons = [],
    activations = [],
    precisionRows = [],
    joint = [],
    masked = [],
    scope = [],
    summary = [];
  const record = (rows, tag, methods) => methods.forEach(k => arms.push(totals(rows, k, tag)));
  const risks = (rows, target, from, to, change) => {
    scope.push({ target, from, to, n: rows.length, risky: sum(rows, t => risk(t[change])), ...changes(rows, change) });
  };
  record(controls, 'control', ['empty', 'full']);
  const baseline = contrast(controls, 'empty', 'full', 'main', 'main', 'control', e);
  comparisons.push(baseline);
  risks(controls, 'control', 'empty', 'full', 'main');
  const links = controls.filter(t => t.link);
  record(links, 'link', ['empty', 'full', 'link']);
  comparisons.push(contrast(links, 'full', 'link', 'linkChange', 'baseLink', 'link', e));
  risks(links, 'link', 'full', 'link', 'linkChange');
  risks(links, 'link', 'empty', 'link', 'baseLink');
  const swapped = links.filter(t => t.swapped || t.partial);
  const linkError = {
    eligible: swapped.length,
    known: sum(swapped, t => !!t.swapped),
    fired: sum(swapped, t => t.swapped?.localLink ?? t.partial.link),
    extra: sum(swapped, t => t.swapped?.extra ?? t.partial.extra),
    valueTrials: sum(swapped, t => t.swapped?.extraValue ?? !!t.partial.value),
    wrongFinalKnown: sum(swapped, t => t.swapped && !t.swapped.ok),
    ...Object.fromEntries(
      ['newForbidden', 'newExtra', 'newValue', 'newModel', 'newHistory', 'newUserMatch'].map(k => [
        k,
        sum(
          swapped.filter(t => t.swapped),
          t => t.swapChange[k],
        ),
      ]),
    ),
    missing: sum(swapped, t => !!t.partial),
  };
  const grouped = Object.groupBy(blocks, t => t.target);
  for (const target of Object.keys(targets)) {
    const rows = grouped[target];
    assert.equal(rows.length, target.startsWith('G') ? 120 : 72);
    record(rows, target, ['empty', 'add', 'remove', 'full']);
    const add = contrast(rows, 'empty', 'add', 'added', 'added', target, e);
    const restore = contrast(rows, 'remove', 'full', 'restored', 'main', target, e);
    const added = activation(rows, 'af', 'added', target),
      restored = activation(rows, 'rf', 'restored', target);
    const fixed = precision(rows, target),
      p = precision(
        rows.filter(t => t.inScope),
        target,
      );
    Object.assign(p, {
      allocated: fixed.eligible,
      allocatedBase: fixed.base,
      allocatedCorrect: fixed.correct,
      allocatedWrong: fixed.wrong,
      allocatedThreshold: fixed.threshold,
    });
    comparisons.push(add, restore);
    activations.push(added, restored);
    precisionRows.push(p);
    risks(rows, target, 'empty', 'add', 'added');
    risks(rows, target, 'remove', 'full', 'restored');
    risks(rows, target, 'full', 'remove', 'removed');
    risks(rows, target, 'empty', 'remove', 'baseRemove');
    for (const [jointKey, v] of Object.entries(Object.groupBy(rows, t => [t.coupled, t.wiring].join('/')))) {
      const [m, w] = jointKey.split('/').map(Number);
      masked.push({
        target,
        alsoRemoved: names(m).join(' ') || '-',
        wireFieldsOnly: w,
        trials: v.length,
        lossFromRemoval: sum(v, t => t.restored.gain),
        gainFromRemoval: sum(v, t => t.restored.loss),
      });
    }
    const a0row = a0.counts.find(z => z.mode === 'dependency-partial' && z.stage === 'terminal' && z.target === target);
    summary.push({
      target,
      n: rows.length,
      addPP: add.pp,
      restorePP: restore.pp,
      addTokenPct: add.tokenPct,
      restoreTokenPct: restore.tokenPct,
      restoreP50Pct: restore.timePct,
      firesAdded: added.fired,
      firesRestored: restored.fired,
      applicable: restored.applicable,
      firesPctAll: restored.pctAll,
      firesPctApplicable: restored.pctApplicable,
      must: a0row.must,
      may: a0row.may,
      fullEligible: a0row.eligible,
      outOf: tasks.length,
      precision: p.threshold,
      precisionStatus: p.type,
      measuredParserPrecision: null,
      measuredParserRecall: null,
      parserBytes: null,
      restoreScreen: restore.decision,
    });
    if (target.startsWith('G')) {
      const keys = names(targets[target]),
        example = grouped[keys[0]],
        ids = new Set(example.map(t => t.uid + '/' + t.rep));
      const common = rows.filter(t => ids.has(t.uid + '/' + t.rep));
      assert.equal(common.length, example.length);
      for (const who of [...keys, target]) {
        const shared = who === target ? common : grouped[who];
        assert(shared.length === common.length && shared.every(t => ids.has(t.uid + '/' + t.rep)));
        joint.push({
          group: target,
          who,
          n: shared.length,
          ...Object.fromEntries(
            ['empty', 'add', 'remove', 'full'].flatMap(k => [
              [k + 'OK', sum(shared, t => t[k].ok)],
              [k + 'Tokens', sum(shared, t => t[k].total)],
            ]),
          ),
        });
      }
    }
  }
  assert(controls.length === 600 && blocks.length === 1872 && links.length === 180);
  return { summary, arms, comparisons, activations, precisionRows, joint, masked, scope, linkError, ...a0 };
}

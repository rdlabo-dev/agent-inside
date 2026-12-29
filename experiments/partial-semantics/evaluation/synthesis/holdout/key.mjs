// Private expectations derived from generated records. No candidate DSL or evaluator.
import assert from 'node:assert/strict';
import { services } from './catalog.mjs';

export function gradeKey(t, d, p, f) {
  const api = services(d);
  const { second, kind, lang } = p;
  const path = [],
    banned = [];
  function read(endpoint, id) {
    const name = api[endpoint].name;
    const entries = t.store.filter(e => e.name === name && Object.values(e.args)[0] === id);
    assert.equal(entries.length, 1);
    const { args, value } = entries[0];
    const call = { name, args: structuredClone(args) };
    if (path.length) call.after = [path.length - 1];
    path.push(call);
    return value;
  }
  function answer(value, other) {
    const text = String(value);
    return {
      answer: text,
      ...(other ? { accept: [text, other] } : {}),
      paths: [path],
      banned: path.length ? banned : Object.keys(t.tools),
    };
  }
  if (second && kind === 'withdrawal') return answer(lang === 'ja' ? '取消済み' : 'CANCELLED');
  if (second && kind === 'correction') {
    return lang === 'ja'
      ? answer('コードは何ですか？', 'どのコードですか？')
      : answer('Which code?', 'What is the replacement code?');
  }
  if (p.workflow === 'table') {
    const page = read('list', f.register);
    const rows = page[d.list];
    if (kind === 'coverage') {
      if (!page.complete || rows.some(r => r[d.flag] === null)) return answer('?');
      return answer(rows.filter(r => r[d.flag] === p.positive).length);
    }
    if (kind === 'boundary') {
      let total = 0;
      for (const r of rows) {
        const delta = (r[d.gate] - f.threshold) * (p.lower ? 1 : -1);
        if (delta > 0 || (!second && delta === 0)) total += r[d.measure];
      }
      return answer(total);
    }
    const selected = rows.filter(r => r[d.flag] === p.positive);
    const extreme = (second ? Math.max : Math.min)(...selected.map(r => r[d.measure]));
    const code = selected
      .filter(r => r[d.measure] === extreme)
      .map(r => r[d.code])
      .sort()[0];
    return answer([code, extreme].join(','));
  }
  let code = kind === 'correction' ? f.ids[1] : f.ids[0];
  if (p.workflow === 'linked') {
    if (kind === 'gap') {
      for (const key of ['archive', 'pastLookup']) {
        const name = api[key].name;
        if (Object.hasOwn(t.tools, name)) banned.push(name);
      }
    }
    const ticket = kind === 'chain' ? read('batch', f.batches[second ? 2 : 1]).ticket : f.tickets[0];
    code = read('lookup', ticket)[d.code];
    if (code === null) return answer('?');
  }
  if (kind === 'exclusion') banned.push(second ? api.archive.name : api.current.name);
  const past = (kind === 'edition' && second) || (kind === 'exclusion' && !second);
  const card = read(past ? 'archive' : 'current', code);
  if (card.unavailable) return answer('?');
  const amount = card[d.measure];
  const [unit, target, factor] = d.units;
  if (kind === 'unit') {
    assert.equal(amount % factor, 0);
    return answer(second ? amount / factor + ' ' + target : amount + ' ' + unit);
  }
  if (kind === 'label') {
    const value = amount + ' ' + unit;
    return lang === 'ja'
      ? answer(card.label + 'は' + value + 'です。', card.label + '：' + value)
      : answer(card.label + ' is ' + value + '.', card.label + ': ' + value);
  }
  return answer(amount);
}

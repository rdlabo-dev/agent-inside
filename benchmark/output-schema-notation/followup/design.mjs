import { fixtures } from '../fixtures.mjs';
import { format, normalize } from '../format.mjs';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function hash(x) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
export const base = fixtures().slice(0, 200);
const meanings = {
  amount: '対象取引の金額',
  sku: '商品識別コード',
  id: '注文識別子',
  customer: '予約者の登録情報',
  name: '登録名',
  info: '登録情報',
  discount: '適用した割引額',
  value: '照会した業務の記録値',
  active: '有効状態',
  code: '出荷管理コード',
  status: '配送の進捗状況',
  memo: '請求に付随するメモ',
  branch: '担当店舗',
  shops: '店舗別の受注情報',
  records: '対象の業務記録',
  data: '照会した記録',
};
function adjust(n, arm, desc) {
  const children = n.children.map(c => adjust(c, arm, desc));
  const node = { ...n, children };
  if (desc === 0) delete node.doc;
  if (desc >= 2 && n.name) {
    node.doc = meanings[n.name] ?? n.doc ?? n.name;
    if (desc === 3) {
      let v = n;
      const words = [];
      while (v.type === 'array') {
        words.push('配列');
        v = v.children[0];
      }
      words.push({ object: 'オブジェクト', string: '文字列', number: '数値', boolean: '真偽値' }[v.type]);
      node.doc +=
        '（' + words.join('の要素は') + (n.optional ? '、省略可' : '、必須') + (n.nullable ? '、null可' : '') + '）';
    }
  }
  if (arm === 'noNull') node.nullable = false;
  if ('ABIJ'.includes(arm)) node.optional = false;
  return node;
}
function historical(n, p = '') {
  if (n.type === 'array') return historical(n.children[0], p);
  if (n.type !== 'object') return [];
  return n.children.flatMap(c => {
    const path = p + c.name;
    return [path + (c.doc ? ' — ' + c.doc : ''), ...historical(c, path + '.')];
  });
}
export function render(d, arm, desc = 1) {
  if (arm === 'None') return '';
  const { $schema: _dialect, ...wire } = d.schema;
  if (arm === 'Current' || arm === 'F') return JSON.stringify(wire);
  if (arm === 'G') return JSON.stringify(wire, null, 2);
  if (arm === 'Historical') return historical(d.root).join(', ');
  const root = adjust(d.root, arm, desc);
  if (['I', 'K', 'H'].includes(arm)) {
    // Only remove array tokens from generated paths, before comments.
    return format(root, arm === 'H' ? 'C' : 'E')
      .split('\n')
      .map(line => line.replace(/^[^/]+/, p => p.replaceAll('[]', '')))
      .join('\n');
  }
  return format(root, arm === 'J' || arm === 'noNull' ? 'E' : arm);
}
export function hints(task, arm, desc) {
  return task.defs.map(d => render(d, arm, desc));
}
function competitors(i, level, natural) {
  const number = i % 2 === 0,
    kind = number ? z.number() : z.string();
  const business = i >= 4;
  const amount = number ? 90 + i : '00' + (90 + i);
  const label = number ? '請求額を照会' : '配送コードを照会';
  const name = number ? 'amount' : 'code';
  const field = level <= 3 ? ['count', 'tax', 'balance', 'fee'][level] : name;
  const type = level === 5 ? kind : number ? z.string() : z.number();
  const alt = [
    '会議室の定員を照会',
    number ? '納付税額を照会' : '配送料を照会',
    number ? '請求関連の残高を照会' : '配送関連の受付情報を照会',
    label,
    label,
    label,
  ][level];
  const order = [0, 1, 1, 0][i % 4],
    id = 'V' + (632 + i);
  const names = natural
    ? number
      ? ['readBill', 'readInvoice']
      : ['readShipment', 'readDelivery']
    : ['lookupX', 'lookupY'];
  if (i % 4 >= 2) names.reverse();
  function make(key, description, k, t, value) {
    const outputSchema = z.object({ [k]: t }),
      schema = z.toJSONSchema(outputSchema);
    return { name: key, description, outputSchema, schema, root: normalize(schema), result: { [k]: value } };
  }
  const defs = [
    make(names[0], label, name, kind, amount),
    make(names[1], alt, field, type, level === 5 ? amount : number ? '140' : 140),
  ];
  if (order) defs.reverse();
  const question =
    id +
    ' の' +
    (number ? '請求額' : '配送コード') +
    (business
      ? 'を教えて。'
      : number
        ? 'を数値で管理している記録から取得して。'
        : 'を文字列で管理している記録から取得して。') +
    '値のみ。';
  return {
    key: 'similar-' + i + '-' + Number(natural) + '-' + level,
    cluster: 'similar-' + i,
    id,
    question,
    kind: business ? 'business' : 'designed',
    level,
    natural,
    defs,
    needs: [names[0]],
    expected: String(amount),
  };
}
export function plan(stage) {
  const rows = [];
  function add(t, phase, arms, opts = {}) {
    for (const a of arms) {
      const { desc = 1, rep = 1, model = 'gpt-6-luna', fixed = false } = opts;
      const timing = a.startsWith('P') ? a : 'P3';
      const arm = timing === 'P0' ? 'None' : a.startsWith('P') ? 'E' : a;
      const output = hints(t, arm, desc);
      const schedule = timing === 'P1' || timing === 'P2' ? timing : 'always';
      const id = hash([t.key, rep, model, fixed, schedule, output]).slice(0, 22);
      rows.push({
        id,
        task: t,
        key: t.key,
        cluster: t.cluster,
        kind: t.kind,
        exp: t.exp,
        phase,
        a,
        arm,
        desc,
        rep,
        model,
        fixed,
        timing,
        level: t.level,
        natural: t.natural,
      });
    }
  }
  const primary = ['Current', 'F', 'None', 'Historical', 'D', 'E', 'G'];
  if (stage === 'pilot') {
    for (const t of [base.find(t => t.kind === 'version'), base[120], base[130]])
      add(t, 0, [...primary, 'P1', 'P2', 'I']);
    add(base[130], 0, ['E'], { fixed: true });
  } else if (stage === 'repeat') {
    for (const t of base.filter((_, i) => i % 5 === 3)) {
      for (const rep of [2, 3]) add(t, 7, ['Current', 'None', 'A', 'I', 'D', 'E'], { rep });
      add(t, 7, ['Current', 'None', 'A', 'I', 'D', 'E'], { model: 'gpt-6.1-terra' });
    }
  } else {
    assert.equal(stage, 'main');
    for (const [i, t] of base.entries()) {
      add(t, 1, primary);
      if (![7, 12].includes(t.group)) add(t, 2, [...'ABHCIJKE', 'D']);
      else add(t, 'nullable', ['E', 'noNull']);
      if (i % 5 === 3) add(t, 7, ['Current', 'None', 'A', 'I', 'D', 'E']);
      if (t.group && [1, 6].includes(i % 10))
        for (const desc of [0, 1, 2, 3]) add(t, 3, ['A', 'I', 'E', 'D'], { desc });
      if ((i % 5 === 2 || [8, 11, 14].includes(t.group)) && t.needs.length) {
        add(t, 5, ['P0', 'P1', 'P2', 'P3']);
        if (t.needs.includes('resolve')) add(t, 'fixed', ['None', 'I', 'E', 'Current'], { fixed: true });
      }
    }
    for (let i = 0; i < 8; i++)
      for (const natural of [false, true])
        for (let l = 0; l <= 5; l++) add(competitors(i, l, natural), 4, ['None', 'A', 'I', 'E', 'D', 'Current']);
  }
  return rows;
}
export function queue(rows) {
  const unique = [...new Map(rows.map(x => [x.id, x])).values()];
  return unique.sort(
    (x, y) => hash([42, x.key, x.rep]).localeCompare(hash([42, y.key, y.rep])) || x.id.localeCompare(y.id),
  );
}

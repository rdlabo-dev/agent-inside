import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { normalize } from './format.mjs';

const legacy = JSON.parse(gunzipSync(readFileSync(new URL('legacy.json.gz', import.meta.url))));
const num = z.number(),
  str = z.string(),
  bool = z.boolean();
function lookup(name, description, schema, result, input) {
  return { name, description, outputSchema: schema, result, input };
}
function task(group, i) {
  const id = 'R' + (410 + i * 17),
    code = '00' + (30 + i),
    n = 13 + i * 7,
    k = i % 2 ? 'data' : 'records';
  const a = 'read' + (i % 2 ? 'B' : 'A'),
    b = i % 2 ? 'readA' : 'readB';
  const item = z.object({ sku: str, amount: num.describe('金額') });
  const rows = [
    { sku: 'K', amount: n },
    { sku: 'J', amount: 10 },
    { sku: 'K', amount: 4 },
  ];
  const defs = [],
    needs = [a];
  let question, expected;
  function pair(label, field, t, v, other, w, q, e) {
    defs.push(
      lookup(a, label, z.object({ [field]: t }), { [field]: v }),
      lookup(b, label, z.object({ [field]: other }), { [field]: w }),
    );
    question = q;
    expected = String(e);
  }
  function next(value, type) {
    needs.push('resolve');
    defs.push(
      lookup(
        'resolve',
        '対象コードで配送状況を照会',
        z.object({ status: str }),
        { status: ['配達済', '準備中', '発送済'][i % 3] },
        value,
      ),
    );
    expected = defs.at(-1).result.status;
    defs.at(-1).inputType = type;
  }
  const discount = i % 2 ? 'value' : 'discount';
  const state = i % 4;
  switch (group) {
    case 1:
      if (i % 3) pair('注文照会', k, item.array(), rows, item, rows[0], '全明細の合計金額は？', n + 14);
      else pair('注文照会', k, item, rows[1], item.array(), rows, '一覧を使わず単独の代表注文の金額は？', 10);
      break;
    case 2:
      pair(
        '売上照会',
        k,
        item.array(),
        rows,
        z.object({ total: num }),
        { total: n + 14 },
        '商品Kだけの売上合計は？',
        n + 4,
      );
      break;
    case 3: {
      const store = z.object({ branch: str, [k]: item.array() });
      pair(
        '店舗別注文照会',
        'shops',
        store.array(),
        [
          { branch: '東', [k]: rows },
          { branch: '西', [k]: rows.slice(1) },
        ],
        store,
        { branch: '東', [k]: rows },
        '全店舗合計で商品Kの金額は？',
        n + 8,
      );
      break;
    }
    case 4: {
      const t = z.object({ id: str, [discount]: num.optional() });
      pair(
        '割引照会',
        k,
        t.array(),
        [{ id: 'X' + i }, { id: 'Y' + i, [discount]: 0 }, { id: 'Z' + i, [discount]: n }],
        num,
        n,
        '割引額の記録がある注文IDを0円も含めて順にカンマ区切りで列挙して。',
        'Y' + i + ',Z' + i,
      );
      break;
    }
    case 5: {
      const t = z.object({ name: str });
      pair(
        '予約照会',
        i % 2 ? 'info' : 'customer',
        t.optional(),
        i % 3 ? undefined : { name: '法人' + i },
        str,
        '受付',
        '顧客名は？顧客情報がなければ「顧客名を教えてください」と確認して。',
        i % 3 ? '顧客名を教えてください' : '法人' + i,
      );
      break;
    }
    case 6:
      pair(
        '配送照会',
        k,
        str.array().optional(),
        [undefined, [], [code]][i % 3],
        str,
        code,
        '配送履歴が未取得なら未取得、空ならなし、それ以外は先頭コードは？',
        ['未取得', 'なし', code][i % 3],
      );
      break;
    case 7:
      pair(
        '請求照会',
        'memo',
        str.nullable().optional(),
        [null, undefined, '0', ''][state],
        num,
        n,
        '請求メモがnullなら未確定、欠損なら未取得、空文字なら空、他は原文で。',
        ['未確定', '未取得', '0', '空'][state],
      );
      break;
    case 8: {
      const t = z.object({ active: bool, code: str });
      pair(
        '出荷照会',
        k,
        t.array(),
        [
          { active: false, code: '01' },
          { active: true, code },
        ],
        t,
        { active: false, code: '01' },
        '有効な出荷のコードで配送状況を調べて。',
        '',
      );
      next(code, 'string');
      break;
    }
    case 9:
      pair(
        '売上照会',
        'value',
        num,
        n,
        str,
        String(n + 20),
        '文字列表記を使わず計算用の数値の売上に10を足して。',
        n + 10,
      );
      break;
    case 10:
      pair(
        '会員照会',
        'active',
        bool,
        !!(i % 2),
        str,
        String(!(i % 2)),
        '文字列を除き会員フラグが真なら有効、偽なら無効で答えて。',
        i % 2 ? '有効' : '無効',
      );
      break;
    case 11:
      pair('配送照会', 'code', str, code, num, Number(code), '先頭のゼロを保持した配送コードで状況を調べて。', '');
      next(code, 'string');
      break;
    case 12:
      pair(
        '請求照会',
        'amount',
        num.nullable(),
        i % 2 ? null : 0,
        str,
        '0',
        '請求額がnullなら未確定、確定済みなら金額は？',
        i % 2 ? '未確定' : 0,
      );
      break;
    case 13:
      pair(
        '在庫照会',
        k,
        num.array(),
        [n, 0, 3],
        str.array(),
        [code, '1'],
        '文字列コードを除いて数値の在庫数を合計して。',
        n + 3,
      );
      break;
    case 14:
      pair(
        '出荷照会',
        'code',
        i % 2 ? num : str,
        i % 2 ? n : code,
        str,
        'X',
        '出荷コードを' + (i % 2 ? '数値' : '文字列') + 'で配送状況照会に渡して結果を答えて。',
        '',
      );
      next(i % 2 ? n : code, i % 2 ? 'number' : 'string');
      if (i % 2 === 0) defs.splice(1, 1);
      break;
  }
  if ((i >> 1) % 2) defs.reverse();
  for (const d of defs) d.result = JSON.parse(JSON.stringify(d.result));
  return {
    key: 'case-' + group + '-' + i,
    group,
    id,
    question: id + ' の' + question + '答えのみ。数値は単位なし。',
    expected,
    needs,
    defs,
    kind: 'group' + group,
    clarify: group === 5 && !!(i % 3),
  };
}
export function fixtures() {
  const tasks = legacy.map(t => ({
    ...t,
    exp: 1,
    clarify: t.kind === 'missing',
    defs: t.defs.map(d => ({ ...d, outputSchema: z.fromJSONSchema(d.schema) })),
  }));
  for (let g = 1; g <= 14; g++) for (let i = 0; i < 10; i++) tasks.push({ ...task(g, i), exp: g <= 8 ? 2 : 3 });
  for (let i = 0; i < 8; i++) {
    const t = task(i + 1, i);
    for (const count of [4, 8, 16])
      for (const near of [false, true]) {
        const defs = [...t.defs];
        while (defs.length < count) {
          const j = defs.length;
          defs.push(
            lookup(
              'archive' + j,
              (near ? t.defs[0].description : '備品棚卸') + '（過去' + j + '年前）',
              z.object({ total: num }),
              { total: j },
            ),
          );
        }
        const offset = i % 4;
        defs.unshift(...defs.splice(-offset || defs.length));
        tasks.push({ ...t, exp: 4, near, defs, key: t.key + '-' + count + '-' + near });
      }
    for (const history of [0, 1, 4, 'live']) tasks.push({ ...t, exp: 5, history, key: t.key + '-' + history });
  }
  return tasks.map(t => {
    const defs = t.defs.map(d => {
      const schema = z.toJSONSchema(d.outputSchema);
      d.outputSchema.parse(d.result);
      return { ...d, schema, root: normalize(schema) };
    });
    return {
      ...t,
      defs,
      cluster: t.key
        .split('-')
        .slice(0, t.exp === 1 ? 2 : 3)
        .join('-'),
    };
  });
}

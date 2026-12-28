// Rebuild the detailed tables from the retained measurements.
import { readFileSync } from 'node:fs';
function load(name) {
  return JSON.parse(readFileSync('dist/' + name + '.json'));
}
function number(x) {
  return x == null ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function rate(x) {
  return x == null ? '—' : (100 * x).toFixed(1) + '%';
}
function pair(x) {
  return x ? [rate(x.precision), rate(x.recall)].join(' / ') : '—';
}
function count(x) {
  return x ? [x.tp, x.fp, x.fn].join(' / ') : '—';
}
function table(headers, rows) {
  const row = a => console.log('| ' + a.join(' | ') + ' |');
  row(headers);
  row(headers.map((_, i) => (i ? '---:' : '---')));
  rows.forEach(row);
  console.log();
}
function p(text) {
  console.log(text + '\n');
}
const groups = {
  business: '日英12業務・36問',
  price: '価格・8問',
  fresh: '初回の長さ・12問',
  additional: '換算の追加試験・新作16問',
  repeat: '換算の再確認・既出12問',
  cord: '巻きひもの再確認・3問',
};
const labels = {
  main: '追加なし',
  fields: '② 項目原文',
  full: '③ 全体',
  object: '④ 構造化',
  compact: '短縮文',
  manual: '手作業併用',
  convert: '原文＋換算',
  short: '短縮＋換算',
  flat: '平坦・原文',
  lean: '平坦・短縮＋換算',
};
const first = load('live'),
  second = load('equation-live');
const results = { ...first.summary, ...second.summary };
const checks = { ...load('check-live').groups, ...load('check-equation').groups };
p('# MSP 実測表');
p('## 最終回答の比較');
p(
  '各問2回。入力・出力・合計は全試行の実トークン数。1正解あたりのトークンと秒数には失敗分も含めました。時間は最後のモデル呼び出しの実測で、照会と待機間隔を除きます。中央値とP95はミリ秒です。表の行は独立ではありません。同一の質問・同一の反復で同じ送信内容になった方式は結果を共有します。',
);
p(
  '「改善 / 退行」は②を基準に、誤答から正答、正答から誤答に変わった件数です。「選択」「保留」は正解がそれぞれIDの一覧、不明回答である試行の正解数です。「余計なID」は選択すべき試行で正解以外の要素を含んだ回数です。「過剰保留」は選択可能なのに不明とした回数です。',
);
for (const [group, title] of Object.entries(groups)) {
  p('### ' + title);
  const price = group === 'price';
  const entries = Object.entries(results[group]).filter(
    ([m, x]) => x.measured && checks[group][m] && !(price && m === 'manual'),
  );
  if (price)
    p(
      '※ 自由回答の事後チェックです。金額と区分がそろい、矛盾や不明の表現を検出しなかった件数を表示しています。意味の正しさは保証できません。手作業併用と④は同じ入力です。',
    );
  table(
    ['方式', price ? '整合※' : '完全一致', '入力', '出力', '合計', '合計/正解', '中央値', 'P95', '秒/正解'],
    entries.map(([k, { measured: m }]) => [
      labels[k],
      (m.ok ?? m.consistent) + ' / ' + m.n,
      ...[
        m.input,
        m.output,
        m.total,
        m.tokensPerSuccess,
        m.medianMs,
        m.p95Ms,
        m.msPerSuccess == null ? null : m.msPerSuccess / 1000,
      ].map(number),
    ]),
  );
  if (!price)
    table(
      ['方式', '原文から変更した問数', '改善 / 退行', '選択', '保留', '余計なID', '過剰保留', '保留すべき時の断定'],
      entries.map(([k, x]) => {
        const m = x.measured,
          g = checks[group][k],
          p = x.pairedChanges;
        return [
          labels[k],
          x.changed + ' / ' + x.cases,
          p ? p.fixed + ' / ' + p.broken : '—',
          g.answeredCorrectly + ' / ' + g.answerable,
          g.abstainedCorrectly + ' / ' + g.unanswerable,
          m.extra,
          m.overcautious,
          m.unsupported,
        ];
      }),
    );
  else
    table(
      ['方式', '正解語の共起', '整合※'],
      entries.map(([k, { measured: m }]) => [labels[k], m.mentionsAll, m.consistent]),
    );
}
p('## 旧試験の再集計');
p('こちらはツール照会を含む元の実験です。過去の採点を使用しています。今回の最終回答だけの試験とは合算しません。');
const past = JSON.parse(readFileSync('evidence/history.json'));
table(
  ['旧試験', '正答', '入力', '出力', '合計', '中央値 ms'],
  ['business', 'price'].flatMap(g =>
    ['main', 'terms', 'fields', 'full'].map(m => {
      const x = past[g][m];
      return [
        (g === 'business' ? '日英業務' : '価格') + '・' + (labels[m] ?? '① 関連語'),
        x.ok + ' / ' + x.n,
        ...[x.input, x.output, x.tokens, x.medianMs].map(number),
      ];
    }),
  ),
);
const test = load('golf-test'),
  extra = load('golf-extra'),
  dev = load('golf-dev'),
  perf = load('golf-perf2').aggregate,
  again = load('golf-verify-perf').aggregate;
const keys = Object.keys(extra).sort((a, b) => extra[a].size.bytes - extra[b].size.bytes);
p('## Semantic Parsing Golf');
p(
  'サイズはバイト。JSは圧縮前の縮小済みESモジュール、Wasmはホストが読む非圧縮バイナリです。「最適化前」は小型WasmのBinaryen実行前です。P95は256文字の7負荷のうち最も大きい値を、別の2回の測定についてマイクロ秒で示しました。',
);
table(
  ['候補', '形式', '予算', '最適化前', '非圧縮', 'gzip', 'P95', '再測定P95'],
  keys.map(k => {
    const v = extra[k].size;
    return [
      k,
      v.initialBytes ? 'Wasm' : 'JS',
      ...[v.budget, v.beforeOz, v.bytes, v.gzip, perf[k].worstP95, again[k].worstP95].map(number),
    ];
  }),
);
p('### 正解関係と予測の照合');
p(
  '件数は正解 / 誤り / 見逃し、割合は適合率 / 再現率。出力ゼロの適合率は未定義です。例文10件と開発用343件は独立評価に含めません。最初の結果を確認してから作成した window と inline は追加標本のみで評価しました。',
);
table(
  ['候補', '例文10件', '開発用343件', '最初450文', '適合率 / 再現率', '追加450文', '適合率 / 再現率'],
  keys.map(k => {
    const a = test[k]?.measured.total,
      b = extra[k].measured.total;
    return [k, count(dev[k].sets.first.total), count(dev[k].sets.dev.total), count(a), pair(a), count(b), pair(b)];
  }),
);
p('### 言語別の適合率と再現率');
p(
  '各言語30文。翻訳は同じ原文に由来するため、450件を独立した試行とみなせません。全候補の言語別件数は同梱のJSONにも記録しました。',
);
for (const [title, set, items] of [
  ['最初の標本', test, ['rules', 'preserved', 'micro', 'small', 'msp']],
  ['追加標本', extra, ['window', 'inline', 'rules', 'preserved', 'small', 'msp']],
]) {
  p('#### ' + title);
  table(
    ['言語', '正解関係数', ...items],
    Object.keys(set.msp.measured.byLanguage).map(l => {
      const g = set.msp.measured.byLanguage[l];
      return [l, g.tp + g.fn, ...items.map(k => pair(set[k].measured.byLanguage[l]))];
    }),
  );
}
p('### 追加標本の関係別件数');
p('正解 / 誤り / 見逃し。正解数の少ない関係ほど、精度の推定に注意が必要です。');
const rel = ['quantity', 'unit', 'minimum', 'maximum', 'range'];
table(
  ['候補', ...rel],
  keys.map(k => [k, ...rel.map(r => count(extra[k].measured.byRelation[r]))]),
);
p('### UD の構文上の代理指標');
p(
  '十進数字のみの nummod と、数値を親にする clf について、元の文のUTF-8バイト範囲が両端とも一致した組を数えました。構文と意味は一致しない場合があります。',
);
const ud = load('ud');
table(
  ['言語', '文', '対象関係', '予測', '一致', '適合率 / 再現率'],
  [...Object.entries(ud.byLanguage), ['計', ud.aggregate]].map(([l, w]) => [
    l,
    number(w.sentences),
    number(w.eligible),
    w.predictions,
    w.numMatches + w.clfMatches,
    pair(w),
  ]),
);
console.log('各言語のTreebank名と利用条件は [データ一覧](test/ud-sources.tsv) で確認できます。');

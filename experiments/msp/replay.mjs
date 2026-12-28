// From the self-contained local distribution. No npm, login, SDK or model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const read = name => readFileSync(new URL('dist/' + name, import.meta.url), 'utf8');
const run = args =>
  execFileSync(process.execPath, ['--permission', '--allow-fs-read=' + root, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
for (const prefix of ['', 'equation-']) {
  const trial = prefix !== '';
  const expected = read(prefix + 'live.json');
  const measured = run([
    'dist/measure.mjs',
    'dist/' + prefix + 'inputs.json',
    'dist/' + prefix + 'live.jsonl',
    trial ? '-' : 'test/fields/reference.json',
    trial ? 'dist/equation.wasm' : 'dist/fields.wasm',
  ]);
  assert(measured === expected, 'Meter result differs from ' + prefix + 'live.json');
  const checked = run(['meter/verify.mjs', ...(trial ? ['--equation'] : [])]);
  assert(checked === read(trial ? 'check-equation.json' : 'check-live.json'), 'Plan or counts changed');
  const { total, groups } = JSON.parse(checked);
  const { summary } = JSON.parse(measured);
  console.log(trial ? '\n換算試験' : '項目説明の試験');
  console.log(
    total.completed +
      '/' +
      total.requests +
      ' 応答、入力差分の一致 ' +
      total.exactDifferences +
      '/' +
      total.uniqueDifferences,
  );
  for (const [group, methods] of Object.entries(groups)) {
    const rows = {};
    for (const name of Object.keys(methods)) {
      const x = summary[group][name],
        m = x.measured;
      assert(m && m.n === x.expected);
      rows[name] = {
        [group === 'price' ? '整合※' : '正解']: (m.ok ?? m.consistent) + '/' + m.n,
        入力: m.input,
        出力: m.output,
        合計: m.total,
        中央値ms: m.medianMs,
        P95ms: m.p95Ms,
        '合計/正解': m.tokensPerSuccess?.toFixed(1) ?? '—',
      };
    }
    console.log(group);
    console.table(rows);
    if (group === 'price') console.log('※ 自由回答の事後チェック。正答率とは別集計。manual は object と同じ入力。');
  }
}
console.log('両試験とも、保存済みの入力と観測記録から同一の集計を再現しました。');

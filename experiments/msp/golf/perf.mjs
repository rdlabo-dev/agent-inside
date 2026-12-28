import { cpus, arch } from 'node:os';
import assert from 'node:assert/strict';
import { load, candidates, followup } from './load.mjs';
const samples = 2000,
  warmup = 300;
const seeds = {
  plain: 'An unstructured question about an unknown place. Tell me more about it. ',
  japanese: '17匹のカエルと3羽の鳥を、2つの部屋に入れる。ワインは3本。注文 #42 は取り消さないで。 ',
  mixed: '🪶 ๑๗ kg、१७ कमरे、¥5,000 以上。If 3 cups of sugar, 19:30. #301 「確認」 ',
  dense: '1% ',
  bounds: '≥1%;',
  independent: '1 2 3 4 ',
  longDigits: '０１２３４５６７８９',
};
const aggregate = {};
for (const candidate of [...candidates, ...followup]) {
  const { name, parse } = await load(candidate);
  const profiles = {};
  for (const [key, pattern] of Object.entries(seeds)) {
    const text = [...pattern.repeat(256)].slice(0, 256).join('');
    assert.equal([...text].length, 256);
    const hits = parse(text).length;
    for (let i = 0; i < warmup; i++) parse(text);
    const times = [];
    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      const row = parse(text);
      times.push((performance.now() - start) * 1000);
      assert.equal(row.length, hits);
    }
    times.sort((a, b) => a - b);
    const quantile = p => +times[Math.ceil(samples * p) - 1].toFixed(3);
    profiles[key] = { hits, p50: quantile(0.5), p95: quantile(0.95), p99: quantile(0.99), max: quantile(1) };
  }
  aggregate[name] = { profiles, worstP95: Math.max(...Object.values(profiles).map(x => x.p95)) };
}
console.log(
  JSON.stringify(
    { unit: 'microseconds', arch: arch(), device: cpus()[0].model, node: process.version, warmup, samples, aggregate },
    null,
    2,
  ),
);

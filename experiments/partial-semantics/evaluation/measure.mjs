import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createParser } from '../index.mjs';

const parser = createParser(readFileSync(new URL('../dist/partial.wasm', import.meta.url)));
const samples = {
  ja: '明日は19時以降、4人の席を調べて。予約はまだしないで。計測値は5kg以下、機材は2台。報告書を表示して。長さは120cm以上？',
  en: 'Look up rooms for 4 people tomorrow after 19:00. Do not book. Keep each package under 5 kg. Show the report with a width of 12 cm. ',
  es: 'Busca hoteles para 4 personas mañana a partir de las 19:00. No reserves. Como máximo 3 kg. Muestra el informe antes de las 18:00. ',
  zh: '明天19:00以后，查找4人座位。不要预订。最多3kg，每人500日元。检查记录。今天小于30cm。',
};

const results = {};
for (const [lang, sample] of Object.entries(samples)) {
  const text = [...sample.repeat(10)].slice(0, 256).join('');
  assert.equal([...text].length, 256);
  const times = [];
  for (let i = 0; i < 3300; i++) {
    const start = performance.now();
    const graph = parser.text(text);
    const elapsed = (performance.now() - start) * 1000;
    assert.ok(graph?.nodes.length);
    if (i >= 300) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  results[lang] = {
    bytes: Buffer.byteLength(text),
    p50Us: ((times[1499] + times[1500]) / 2).toFixed(2),
    p95Us: times[2849].toFixed(2),
  };
}
console.log(
  process.version,
  process.platform,
  process.arch,
  '256 code points, 300 warmups and 3,000 samples per language',
);
console.table(results);

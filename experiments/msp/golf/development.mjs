import { development } from '../test/score.mjs';
import { annotated } from '../test/blind.mjs';

export const first = [
  ['ja', '17匹のかえる', '匹', 'かえる'],
  ['zh', '3只青蛙', '只', '青蛙'],
  ['ja', '長さ：120cm', 'cm', '長さ'],
  ['ar', 'وزن: ٣ kg', 'kg', 'وزن'],
  ['hi', 'किताबें × १७', null, 'किताबें'],
  ['en', 'Order #17', null, null],
  ['ja', '17匹のかえるがいる', '匹', 'かえる'],
  ['en', '17 frogs', null, 'frogs'],
  ['ja', 'カエル17匹', '匹', 'カエル'],
  ['en', 'frogs × 17', null, 'frogs'],
].map(([lang, text, unit, head], id) => {
  const span = s => {
    const p = Buffer.byteLength(text.slice(0, text.indexOf(s)));
    return [p, p + Buffer.byteLength(s)];
  };
  const n = span(text.match(/\p{Nd}+/u)[0]);
  const gold = [];
  if (unit) gold.push(['unit', n, span(unit)]);
  if (head) gold.push(['quantity', n, span(head)]);
  return [lang, text, gold, 'example-' + id];
});
export const dev = [...new Map([...development, ...annotated].map(row => [row[1], row])).values()];
export const sources = { first, synthetic: development, ud: annotated, dev };

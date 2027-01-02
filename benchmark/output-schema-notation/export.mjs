import { fixtures } from './fixtures.mjs';
import { format, arms } from './format.mjs';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
function depth(n) {
  return (n.type === 'object' ? 1 : 0) + Math.max(0, ...n.children.map(depth));
}
function width(n) {
  return Math.max(n.children.length, ...n.children.map(width));
}
const rows = fixtures().map(({ defs, ...t }) => {
  const relevant = defs.filter(d => t.needs.includes(d.name));
  return {
    ...t,
    array: [1, 2, 3, 4, 6, 8, 13].includes(t.group) || t.kind === 'version',
    optional: [4, 5, 6, 7].includes(t.group),
    typed: t.group >= 9 && !(t.group === 14 && defs.length === 2),
    nullable: [7, 12].includes(t.group),
    depth: Math.max(0, ...relevant.map(d => depth(d.root))),
    width: Math.max(0, ...relevant.map(d => width(d.root))),
    minimum: t.needs.length,
    tools: defs.length,
    defs: defs.map(({ root, outputSchema, ...d }) => ({
      ...d,
      hints: Object.fromEntries(arms.map(a => [a, format(root, a)])),
    })),
  };
});
writeFileSync('results/tasks.json.gz', gzipSync(JSON.stringify(rows)));

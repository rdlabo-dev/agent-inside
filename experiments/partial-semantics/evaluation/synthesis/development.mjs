import { make as confirmation } from '../planning/confirmation/build.mjs';
import { topics } from '../planning/confirmation/lexicon.mjs';
import { make as counter } from '../planning/counterpanel/build.mjs';
import { make as labels } from './labels/build.mjs';

// Declare both draft and final lists from the public tool catalog, independent of the query.
const layouts = new Map(
  topics.flatMap(([, stem, list, id]) =>
    ['preview', 'get'].map(prefix => [prefix + stem + 'Register', { list, id, complete: 'allPages' }]),
  ),
);
export function development() {
  const cases = [],
    gold = {};
  for (const [source, generate] of [
    ['confirmation', confirmation],
    ['counter', counter],
    ['labels', labels],
  ]) {
    const data = generate();
    for (const t of data.cases) {
      if (!['ja', 'en'].includes(t.lang)) continue;
      const task = structuredClone(t);
      if (source === 'confirmation')
        for (const [name, def] of Object.entries(task.tools)) {
          const layout = layouts.get(name);
          if (layout) def.layout = layout;
        }
      if (source === 'labels') task.stepLimit = 1;
      cases.push({ ...task, source });
      gold[t.uid] = data.gold[t.uid];
    }
  }
  return { cases, gold };
}

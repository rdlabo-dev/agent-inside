// Cross only interventions that have a source of evidence at request time.
export function candidates() {
  const result = {};
  for (const omit of [false, true]) {
    for (const plan of ['B0', 'H', 'B5L']) {
      for (const view of ['', 'M', 'N', 'MN']) {
        const name = [omit && 'P', plan !== 'B0' && plan, view].filter(Boolean).join('-') || 'B0';
        result[name] = { omit, plan, view };
      }
    }
  }
  for (const view of ['F', 'R']) result[view] = { omit: false, plan: 'B0', view, probe: true };
  return result;
}

import { readFileSync, appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PILOT_DIR, NOTATION_ARM, INSIDE_TAU_OUTPUT } = process.env;
const all = Object.values(JSON.parse(readFileSync(PILOT_DIR + '/catalog.json')));
let catalog;
export function typed(name, validation) {
  const options = all.filter(d => d[name]);
  if (options.length === 1) catalog = options[0];
  return {
    '~standard': {
      version: 1,
      vendor: 'tau2',
      validate: v => validation['~standard'].validate(v),
      jsonSchema: { output: () => catalog[name].schema },
    },
  };
}
const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  assert.equal(url.toString(), process.env.INSIDE_TAU_BASE + '/responses');
  const body = JSON.parse(init.body);
  let shown = 0;
  for (const t of body.tools ?? []) {
    const d = catalog[t.name],
      base = d.official.description;
    if (t.description === base) continue;
    assert.equal(t.description, base + '\nOutput: ' + JSON.stringify(d.schema));
    shown++;
    if (NOTATION_ARM !== 'Current') t.description = base + (NOTATION_ARM === 'U2' ? '\nOutput: ' + d.hint : '');
  }
  for (const m of body.input)
    if (
      ['system', 'developer'].includes(m.role) &&
      m.content.includes('\nRead result schemas:') &&
      NOTATION_ARM !== 'Current'
    ) {
      const [before, lines] = m.content.split('\nRead result schemas:');
      m.content = before;
      if (NOTATION_ARM === 'U2')
        m.content +=
          '\nRead result schemas:' +
          lines
            .trim()
            .split('\n')
            .map(x => {
              const name = JSON.parse(x.slice(0, x.indexOf(': ')));
              return '\n' + JSON.stringify(name) + ': ' + catalog[name].hint;
            })
            .join('');
    }
  const response = await transport(url, { ...init, body: JSON.stringify(body) });
  const usage = response.ok ? (await response.clone().json()).usage : null;
  appendFileSync(
    INSIDE_TAU_OUTPUT + '/wire.jsonl',
    JSON.stringify({ at: new Date(), shown, count: body.tools?.length ?? 0, status: response.status, usage }) + '\n',
  );
  return response;
};

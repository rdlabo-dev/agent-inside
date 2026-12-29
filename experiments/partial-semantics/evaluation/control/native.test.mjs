import assert from 'node:assert/strict';
import test from 'node:test';
import { capture, catalogs } from './native.mjs';
import { jobs, schema } from './study.mjs';

const rows = await capture();

test('all six original questions retain all six native tools and the requested arguments', () => {
  const questions = [...jobs()].filter(r => r.id === 'SC0').map(r => r.key);
  for (const [panel, tools] of catalogs()) {
    const group = rows.filter(r => r.panel === panel);
    assert.equal(group.length, questions.length * 9);
    for (const q of questions) {
      const arms = group.filter(r => r.question === q);
      assert.equal(new Set(arms.map(r => r.arm)).size, 9);
      for (const { body } of arms) {
        const payload = JSON.parse(body);
        assert.equal(payload.input.at(-1).content[0].text, q);
        assert.deepEqual(
          payload.tools.map(t => t.name),
          tools.map(t => t.name),
        );
        const byName = name => payload.tools.find(t => t.name === name).parameters;
        assert.ok(!byName('waitlist').required.includes('day'));
        assert.ok(byName('deposit').required.includes('day'));
        assert.equal(byName('deposit').properties.guests.maximum, 6);
        assert.equal(byName('groupRate').properties.guests.minimum, 9);
        assert.equal(byName('waitlist').properties.guests.minimum, panel === 'qualified' ? 0 : 1);
      }
    }
  }
});

test('only redundant type annotations may be dropped, including on the counterexample', () => {
  for (const { panel, arm, lost } of rows) {
    if (arm === 'SC2' || (arm === 'SC1' && panel === 'qualified')) assert.ok(lost.length > 0);
    else assert.deepEqual(lost, []);
  }
  const altered = rows.find(r => r.panel === 'qualified' && r.arm === 'suffix');
  assert.match(altered.body, /including children/);
  assert.match(altered.body, /venue local time/);
  assert.match(altered.body, /keep leading zeros/);
});

test('each added summary is the only difference from the matching native control', () => {
  const panels = catalogs();
  for (const { panel, question, arm, body } of rows) {
    if (!arm.startsWith('SC0+')) continue;
    const { input, ...rest } = JSON.parse(body);
    const baseline = rows.find(r => r.panel === panel && r.question === question && r.arm === 'SC0');
    assert.deepEqual(input.shift(), { role: 'system', content: schema(Number(arm.at(-1)), panels.get(panel)) });
    assert.deepEqual({ input, ...rest }, JSON.parse(baseline.body));
  }
});

test('the frozen text summaries collapse different upper bounds when the minimum is zero', () => {
  const qualified = catalogs().get('qualified');
  const changed = structuredClone(qualified);
  changed.find(t => t.name === 'waitlist').parameters.properties.guests.maximum = 6;
  assert.notEqual(schema(0, qualified), schema(0, changed));
  for (let i = 3; i <= 7; i++) assert.equal(schema(i, qualified), schema(i, changed));
});

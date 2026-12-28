// Expand the shared portions of the recorded synthetic SDK requests. The
// request schedules and every observation remain pinned to their original hashes.
import { readFileSync } from 'node:fs';

function expand({ id, group, question, reads, full, words = {}, gold }, template) {
  const base = structuredClone(template);
  base.input.push({ role: 'user', content: [{ type: 'input_text', text: question }] });
  for (const [index, [name, key, value]] of reads.entries()) {
    const call_id = 'read' + index;
    base.input.push(
      { type: 'function_call', call_id, name, arguments: JSON.stringify({ id: key }) },
      { type: 'function_call_output', call_id, output: JSON.stringify(value) },
    );
  }
  const visible = {};
  for (const [name, text] of Object.entries(full)) {
    const schema = JSON.parse(text.split('\nOutput: ')[1]);
    const properties = {};
    for (const [key, { description }] of Object.entries(schema.properties)) {
      if (description) properties[key] = { description };
    }
    if (Object.keys(properties).length) visible[name] = { properties };
  }
  return { id, group, base, visible, full, words, gold };
}

export function fixtures(template) {
  const fields = [];
  const equation = [];
  for (const line of readFileSync('evidence/cases.jsonl', 'utf8').trimEnd().split('\n')) {
    const row = expand(JSON.parse(line), template);
    if (row.group === 'additional') equation.push(row);
    else {
      fields.push(row);
      if (row.gold.family === 'workshop') equation.push({ ...row, group: 'cord' });
      if (row.group === 'fresh') equation.push({ ...row, group: 'repeat' });
    }
  }
  return { fields, equation };
}

import { readFileSync } from 'node:fs';
import { measurementComparison } from '@agent-inside/plugins';

const check = measurementComparison().hooks.beforeGenerate;
const inputs = JSON.parse(readFileSync(0, 'utf8'));
const results = inputs.map(({ question, tool, result }) => {
  const getReads = () => [{ tool, args: {}, result }];
  const output = check({ question, step: 1, tools: [], answerOnly: true, getReads });
  return output?.notes.map(note => [note.readIndex, JSON.parse(note.text)]) ?? [];
});
console.log(JSON.stringify(results));

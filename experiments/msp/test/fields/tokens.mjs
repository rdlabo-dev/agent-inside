import { readFileSync } from 'node:fs';
export { tokens } from '../../meter/tokenizer.mjs';
export const load = name => JSON.parse(readFileSync(name, 'utf8'));
export const user = req => req.input.findLast(x => x.role === 'user').content[0];

import { readFileSync } from 'node:fs';
export { tokens } from '../../meter/tokenizer.mjs';
export function load(name) {
  return JSON.parse(readFileSync(name, 'utf8'));
}
export function user(req) {
  return req.input.findLast(x => x.role === 'user').content[0];
}

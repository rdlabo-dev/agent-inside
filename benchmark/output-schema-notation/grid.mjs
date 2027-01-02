import { normalize, format, arms } from './format.mjs';
import { once } from 'node:events';
export function synthetic(depth, width, arrays, opt, nullable, long, words, shared) {
  const obj = properties => ({ type: 'object', properties, required: Object.keys(properties) });
  const wrap = (node, i) => {
    for (let j = 1; j < depth; j++) {
      node = obj({ ['parent' + (long ? 'Transaction' : '') + j + '_' + i]: node });
    }
    return node;
  };
  const fields = {};
  for (let i = 0; i < width; i++) {
    let v = { type: i * 100 < width * nullable ? ['number', 'null'] : 'number' };
    for (let j = 0; j < arrays; j++) v = { type: 'array', items: v };
    if (words) v.description = 'Transaction amount'.repeat(words);
    fields[(long ? 'transactionAmount' : 'x') + i] = v;
  }
  function group(properties, offset) {
    return {
      ...obj(properties),
      required: Object.keys(properties).filter((_, i) => (i + offset) * 100 >= width * opt),
    };
  }
  if (shared || depth === 1) return wrap(group(fields, 0), 0);
  return obj(Object.assign({}, ...Object.entries(fields).map(([k, v], i) => wrap(group({ [k]: v }, i), i).properties)));
}
if (import.meta.main) {
  for (const depth of [1, 2, 3, 5, 8])
    for (const width of [1, 2, 4, 8, 16, 32])
      for (const arrays of [0, 1, 2, 3])
        for (const opt of [0, 25, 50, 75, 100])
          for (const nullable of [0, 25, 50, 75, 100])
            for (const [long, words, shared] of [
              [0, 1, 1],
              [1, 1, 1],
              [0, 0, 1],
              [0, 4, 1],
              ...(depth > 1 && width > 1 ? [[0, 1, 0]] : []),
            ]) {
              const args = [depth, width, arrays, opt, nullable, long, words, shared];
              const s = synthetic(...args),
                r = normalize(s);
              if (
                !process.stdout.write(JSON.stringify([args, ...arms.map(a => format(r, a)), JSON.stringify(s)]) + '\n')
              )
                await once(process.stdout, 'drain');
            }
}

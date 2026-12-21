import { loadTurn } from '#turn';

export function usage(left: unknown, right: unknown) {
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  return loadTurn().usage(left, right);
}

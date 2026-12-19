// Include non-enumerable and inherited settings without evaluating accessors.
export function checkKeys(options: object, keys: readonly string[], target: string) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError('Expected ' + target + ' options');
  const unsupported = unknownKey(options, keys);
  if (unsupported !== undefined) throw new TypeError('Unsupported ' + target + ' setting: ' + unsupported);
}

/** Validate adapter options without reading getters or ignoring inherited settings. */
export function knownKeys(value: object, keys: readonly string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && unknownKey(value, keys) === undefined;
}
function unknownKey(options: object, keys: readonly string[]) {
  for (
    let current: object | null = options;
    current && current !== Object.prototype;
    current = Object.getPrototypeOf(current)
  ) {
    for (const key of Object.getOwnPropertyNames(current)) {
      if (current !== options && key === 'constructor') continue;
      if (!keys.includes(key)) return key;
    }
  }
}

type Keys<T> = T extends unknown ? keyof T : never;
export type ExactKeys<T, Shape> = Record<Exclude<Keys<T>, Keys<Shape>>, never>;

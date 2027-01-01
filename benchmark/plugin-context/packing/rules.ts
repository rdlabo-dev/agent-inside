// These are phrases supported by this shop. A request can override the suggested box size.
export function packingRequest(question: string, defaultSize: number | null) {
  const normal = /^([A-Z])は何箱になる？$/u.exec(question);
  const custom = /^([A-Z])を([1-9][0-9]{0,3})本ずつ詰めると何箱？$/u.exec(question);
  const sku = custom?.[1] ?? normal?.[1];
  const size = custom ? Number(custom[2]) : defaultSize;
  if (!sku || size == null || !Number.isSafeInteger(size) || size < 1) return;
  return { sku, size };
}

export function confirmedBottles(result: unknown) {
  if (
    !result ||
    typeof result !== 'object' ||
    !('confirmed' in result) ||
    result.confirmed !== true ||
    !('bottles' in result)
  )
    return;
  const count = result.bottles;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return;
  return count;
}

export function packingText(result: unknown, size: number) {
  const count = confirmedBottles(result);
  if (count === undefined) return;
  return `${size}本入りで${Math.floor(count / size)}箱、端数${count % size}本`;
}

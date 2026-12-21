export function tokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function usage(...counts: unknown[]) {
  let total = 0;
  for (const count of counts) {
    if (!tokenCount(count)) return undefined;
    total += count;
  }
  return tokenCount(total) ? total : undefined;
}

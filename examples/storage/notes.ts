// Return the object shape read by earlier SDKs only when its numbers survive that round trip.
export function compatibleNotes(raw: string): Record<string, unknown> | string {
  if (!portableNumbers(raw)) return raw;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return raw;
    const notes = value as Record<string, unknown>;
    if (notes.version !== undefined && notes.version !== 1) return raw;
    if (typeof notes.messageId !== 'number' || typeof notes.summary !== 'string' || !Array.isArray(notes.goals))
      return raw;
    return notes;
  } catch {
    return raw;
  }
}

function portableNumbers(raw: string) {
  const maxSafe = '9007199254740991';
  let index = 0;
  let string = false;
  let escaped = false;
  while (index < raw.length) {
    const byte = raw.charCodeAt(index);
    if (string) {
      if (escaped) escaped = false;
      else if (byte === 92) escaped = true;
      else if (byte === 34) string = false;
      index++;
      continue;
    }
    if (byte === 34) {
      string = true;
      index++;
      continue;
    }
    if (byte !== 45 && (byte < 48 || byte > 57)) {
      index++;
      continue;
    }
    if (byte === 45) index++;
    const start = index;
    while (index < raw.length && raw.charCodeAt(index) >= 48 && raw.charCodeAt(index) <= 57) index++;
    if (start === index) continue;
    if (raw[index] === '.' || raw[index] === 'e' || raw[index] === 'E') return false;
    const digits = raw.slice(start, index).replace(/^0+/, '');
    if (digits.length > maxSafe.length || (digits.length === maxSafe.length && digits > maxSafe)) return false;
  }
  return true;
}

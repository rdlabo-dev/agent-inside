import type { AgentInput, ClientInput, InputPart, MediaInput, UploadMedia, UploadPart } from '../types/input.js';

export function attachment(type: unknown): type is Exclude<InputPart['type'], 'text'> {
  return type === 'image' || type === 'audio' || type === 'file';
}

export const maxInputParts = 32;
export const maxAttachmentBytes = 10 * 1024 * 1024;

const invalid = { kind: 'start', input: '' } as const;

// The native getter accepts blobs from other windows and rejects lookalikes.
function blobSize(data: unknown): number {
  try {
    return Reflect.get(Blob.prototype, 'size', data);
  } catch {
    return 0;
  }
}

// Snapshot before the first await, including Buffer views. Only the text
// representation is eligible for conversation history and classification.
export function start(input: ClientInput, mode: 'upload'): { kind: 'start'; input: string; media?: UploadMedia };
export function start(input: AgentInput, mode?: 'multipart'): { kind: 'start'; input: string; media?: MediaInput };
export function start(input: ClientInput, mode?: 'upload' | 'multipart') {
  if (typeof input === 'string') return { kind: 'start', input };
  const content = input?.content;
  if (!Array.isArray(content) || content.length > maxInputParts) return invalid;
  const parts: (InputPart | UploadPart)[] = [];
  const text: string[] = [];
  let bytes = 0;
  for (const part of content) {
    if (!part) return invalid;
    const { type } = part;
    if (type === 'text') {
      const value = part.text;
      if (typeof value !== 'string' || !value.trim()) return invalid;
      parts.push({ type, text: value });
      text.push(value);
      continue;
    }
    const { data, mediaType: declared } = part;
    if (!attachment(type)) return invalid;
    const blob = mode === 'upload' && !(data instanceof Uint8Array);
    const size = blob ? blobSize(data) : data instanceof Uint8Array ? data.byteLength : 0;
    if (!size) return invalid;
    const mime = blob && declared === undefined ? data.type : declared;
    if (typeof mime !== 'string') return invalid;
    const mediaType = mime.toLowerCase();
    if (blob && data.type && data.type !== mediaType) return invalid;
    const [category, subtype, extra] = mediaType.split('/');
    if (!category || !subtype || extra !== undefined || mediaType.trim() !== mediaType) return invalid;
    if (type !== 'file' && !mediaType.startsWith(type + '/')) return invalid;
    bytes += size;
    if (bytes > maxAttachmentBytes) return invalid;
    if (mode === 'upload') {
      const file = blob && data.type ? data : new Blob([blob ? data : new Uint8Array(data)], { type: mediaType });
      parts.push({ type, mediaType, data: file });
    } else parts.push({ type, mediaType, data: mode === 'multipart' ? data : new Uint8Array(data) });
    text.push('[' + type + ' attachment]');
  }
  return { kind: 'start', input: text.join('\n'), ...(bytes && { media: { parts, bytes } }) };
}

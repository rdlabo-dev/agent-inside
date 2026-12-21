import type { AgentInput, ClientInput, InputPart, MediaInput, UploadMedia, UploadPart } from '../types/input.js';

export const maxInputParts = 32;
export const maxAttachmentBytes = 10 * 1024 * 1024;

const invalid = { kind: 'start', input: '' } as const;

// Snapshot before the first await, including Buffer views. Only the text
// representation is eligible for conversation history and classification.
export function start(input: ClientInput, mode: 'upload'): { kind: 'start'; input: string; media?: UploadMedia };
export function start(input: AgentInput): { kind: 'start'; input: string; media?: MediaInput };
export function start(input: ClientInput, mode?: 'upload') {
  if (typeof input === 'string') return { kind: 'start', input };
  if (!input || !Array.isArray(input.content) || input.content.length > maxInputParts) return invalid;
  const parts: (InputPart | UploadPart)[] = [];
  const text: string[] = [];
  let bytes = 0;
  for (const part of input.content) {
    if (!part) return invalid;
    const { type } = part;
    if (type === 'text') {
      if (typeof part.text !== 'string' || !part.text.trim()) return invalid;
      parts.push({ type, text: part.text });
      text.push(part.text);
      continue;
    }
    const { data, mediaType: declared } = part;
    const blob = mode === 'upload' && data instanceof Blob;
    const mediaType = blob && declared === undefined ? data.type : declared;

    if (type !== 'image' && type !== 'audio' && type !== 'file') return invalid;
    if (typeof mediaType !== 'string' || (blob && data.type && data.type !== mediaType.toLowerCase())) return invalid;
    const [category, subtype, extra] = mediaType.split('/');
    if (!category || !subtype || extra !== undefined || mediaType.trim() !== mediaType) return invalid;
    if (type !== 'file' && !mediaType.startsWith(type + '/')) return invalid;
    const size = blob ? data.size : data instanceof Uint8Array ? data.byteLength : 0;
    if (!size) return invalid;
    bytes += size;
    if (bytes > maxAttachmentBytes) return invalid;
    if (mode === 'upload') {
      const file = blob && data.type ? data : new Blob([blob ? data : new Uint8Array(data)], { type: mediaType });
      parts.push({ type, mediaType, data: file });
    } else parts.push({ type, mediaType, data: new Uint8Array(data) });
    text.push('[' + type + ' attachment]');
  }
  return { kind: 'start', input: text.join('\n'), ...(bytes && { media: { parts, bytes } }) };
}

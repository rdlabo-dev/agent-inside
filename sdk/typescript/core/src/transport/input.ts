import { decision } from '../utils/decision.js';
import { record } from '../utils/json.js';
import { withSignal } from './abort.js';
import { attachment, maxAttachmentBytes, maxInputParts, start } from '../utils/input.js';
import type { AgentInput, InputPart, UploadMedia, UploadPart } from '../types/input.js';

function requestFormat(request: Request) {
  switch (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()) {
    case 'application/json':
      return 'json';
    case 'multipart/form-data':
      return 'multipart';
    default:
      return undefined;
  }
}

export function requestBody(headers: Headers, body: object, media?: UploadMedia) {
  if (!media) {
    headers.set('Content-Type', 'application/json');
    return JSON.stringify(body);
  }
  // Fetch chooses the boundary. Use stable part indices, never client filenames.
  headers.delete('Content-Type');
  const form = new FormData();
  const content = media.parts.map((part, index) => {
    if (part.type === 'text') return part;
    const { type, mediaType, data } = part;
    const name = 'part-' + index;
    form.append(name, data, name);
    return { type, mediaType };
  });
  form.append('body', JSON.stringify({ ...body, message: { content } }));
  return form;
}

function invalid(): never {
  throw new TypeError('Invalid agent request');
}

/** Parse a JSON or multipart message and untrusted body fields. Authenticate and limit body size first. */
export async function readAgentRequest(request: Request): Promise<{
  message: AgentInput;
  body: Record<string, unknown>;
}> {
  const format = requestFormat(request);
  if (!format) return invalid();
  const parsed = await parseRequest(request, format, false);
  if (parsed.kind === 'resume') return invalid();
  const { input, media } = parsed.command;
  return { message: media ? { content: media.parts } : input, body: parsed.body };
}

async function parseRequest(request: Request, format: 'json' | 'multipart', canResume: boolean) {
  const form = format === 'multipart' ? await request.formData() : undefined;
  const json = form ? form.get('body') : await request.text();
  if (typeof json !== 'string') return invalid();
  const payload: unknown = JSON.parse(json);
  if (!record(payload)) return invalid();
  if (!form && canResume && !Object.hasOwn(payload, 'message'))
    return { kind: 'resume' as const, decision: decision(payload) };
  const { message, ...body } = payload;
  if (!form) {
    if (typeof message !== 'string' || !message.trim()) return invalid();
    return { command: start(message), body };
  }
  if (!record(message) || Object.keys(message).length !== 1) return invalid();
  const { content } = message;
  if (!Array.isArray(content) || content.length > maxInputParts) return invalid();
  const parts: UploadPart[] = [];
  let bytes = 0;
  // Reject duplicate or extra form entries before reading any attachment bytes.
  const fields = new Map<string, FormDataEntryValue>();
  for (const [name, value] of form) {
    if (fields.has(name)) return invalid();
    fields.set(name, value);
  }
  fields.delete('body');
  for (const part of content) {
    if (!record(part) || Object.keys(part).length !== 2) return invalid();
    const { type, text, mediaType } = part;
    if (type === 'text' && typeof text === 'string') {
      parts.push({ type, text });
      continue;
    }
    if (!attachment(type)) return invalid();
    const key = 'part-' + parts.length;
    const file = fields.get(key);
    if (!file || typeof file === 'string' || typeof mediaType !== 'string' || file.type !== mediaType.toLowerCase())
      return invalid();
    fields.delete(key);
    bytes += file.size;
    if (bytes > maxAttachmentBytes) return invalid();
    parts.push({ type, mediaType, data: file });
  }
  if (fields.size) return invalid();
  const decoded: InputPart[] = [];
  for (const part of parts) {
    decoded.push(part.type === 'text' ? part : { ...part, data: new Uint8Array(await part.data.arrayBuffer()) });
  }
  // File.arrayBuffer() already gave us private bytes for this turn.
  const command = start({ content: decoded }, 'multipart');
  if (!command.media) return invalid();
  return { command, body };
}

// The standard route accepts input only. Extra fields belong to custom adapters.
export async function readTurn(request: Request, signal: AbortSignal, canResume: boolean) {
  if (request.method !== 'POST') return 'method_not_allowed';
  const format = requestFormat(request);
  if (!format) return 'unsupported_media_type';
  if (signal.aborted) return 'cancelled';
  const parsed = await withSignal(() => parseRequest(request, format, canResume), signal).catch(() => undefined);
  if (signal.aborted) return 'cancelled';
  if (!parsed) return 'invalid_request';
  if (parsed.kind === 'resume') return parsed;
  if (Object.keys(parsed.body).length) return 'invalid_request';
  return parsed.command;
}

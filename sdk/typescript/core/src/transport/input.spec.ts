import { expect, it, vi } from 'vitest';
import { readAgentRequest } from './input.js';
import { start } from '../utils/input.js';

it('rejects a duplicate multipart field before loading any file bytes', async () => {
  const form = new FormData();
  const file = new File(['a'], 'a', { type: 'image/png' });
  const bytes = vi.spyOn(file, 'arrayBuffer');
  form.append('part-0', file);
  form.append('part-0', file);
  form.append('body', JSON.stringify({ message: { content: [{ type: 'image', mediaType: file.type }] } }));
  const request = new Request('https://app.invalid', { method: 'POST', body: form });
  vi.spyOn(request, 'formData').mockResolvedValue(form);
  await expect(readAgentRequest(request)).rejects.toThrow('Invalid agent request');
  expect(bytes).not.toHaveBeenCalled();
});

it('snapshots input accessors once for the transcript and model', () => {
  const text = vi.fn().mockReturnValueOnce('guest').mockReturnValue('private');
  const content = vi.fn(() => [
    {
      type: 'text' as const,
      get text() {
        return text();
      },
    },
  ]);
  const command = start({
    get content() {
      return content();
    },
  });
  expect(content).toHaveBeenCalledOnce();
  expect(text).toHaveBeenCalledOnce();
  expect(command.input).toBe('guest');
});

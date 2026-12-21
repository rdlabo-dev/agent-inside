import { expect, test } from 'vitest';
import { toolEntries } from './registry.js';
import * as core from '../index.js';
import { bindTools } from '../tools.js';
import { tool, ToolKind } from '../index.js';

test('tool definitions reject misplaced authorization settings', () => {
  const read = { kind: ToolKind.Read, description: 'Read', execute: () => 1 } as const;
  // @ts-expect-error OAuth scopes do not belong on tool definitions.
  expect(() => tool({ ...read, ...{ scopes: ['inventory.read'] } })).toThrow(/scopes/);
  const unexpected = { ...read, permission: 'ignored' };
  // @ts-expect-error Unknown settings must also fail through variables.
  expect(() => tool(unexpected)).toThrow(/permission/);
});
test('only an explicit previewInChat shares an approval preview', async () => {
  const options = {
    kind: ToolKind.Action,
    description: 'Book',
    enabled: true,
    preview: () => ({ revision: 'private', summary: 'Book', changes: {} }),
    execute() {
      throw Error('unexpected write');
    },
  } as const;
  // @ts-expect-error Static approval is required by default.
  expect(() => tool({ ...options, approval: 'required' })).toThrow(/approval/);
  expect(toolEntries({ book: tool(options) }).map(t => t.name)).toEqual(['book']);
  expect(() => tool({ ...options, previewInChat: true } as never)).toThrow();
  const { preview, ...rest } = options;
  const book = tool({ ...rest, previewInChat: preview });
  expect(toolEntries({ book }).map(t => t.name)).toEqual(['preview_book', 'book']);
  const prefix = 'a'.repeat(56);
  expect(() => core.createAgent({ model: 'test', tools: { [prefix + 'a']: book, [prefix + 'b']: book } })).toThrow(
    /Duplicate tool/,
  );
  const { book: action } = bindTools({ book });
  expect(await action({}, { context: {} })).toMatchObject({ status: 'confirmation_required' });
  expect(() => tool({ ...options, approval: undefined } as never)).toThrow(/approval/);
  expect(() => core.createAgent({ model: 'test', tools: { book, preview_book: book } })).toThrow(/Duplicate tool/);
});

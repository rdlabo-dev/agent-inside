import { expect, test } from 'vitest';
import { chatTools } from './registry.js';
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
test('only an explicit previewInChat shares a preview regardless of approval syntax', async () => {
  const options = {
    kind: ToolKind.Action,
    description: 'Book',
    enabled: true,
    preview: () => ({ revision: 'private', summary: 'Book', changes: {} }),
    execute() {
      throw Error('unexpected write');
    },
  } as const;
  for (const variant of [options, { ...options, approval: 'required' as const }]) {
    expect(Object.keys(chatTools({ book: tool(variant) }))).toEqual(['book']);
    expect(Object.keys(chatTools({ book: tool({ ...variant, previewInChat: true }) }))).toEqual([
      'preview_book',
      'book',
    ]);
  }
  const book = tool({ ...options, previewInChat: true });
  const prefix = 'a'.repeat(56);
  expect(() => core.createAgent({ model: {} as never, tools: { [prefix + 'a']: book, [prefix + 'b']: book } })).toThrow(
    /Duplicate tool/,
  );
  const { book: action } = bindTools({ book });
  expect(await action.execute({}, { context: {} })).toMatchObject({ status: 'confirmation_required' });
  expect(() => tool({ ...options, approval: undefined } as never)).toThrow(/approval/);
  expect(() => core.createAgent({ model: {} as never, tools: { book, preview_book: book } })).toThrow(/Duplicate tool/);
});

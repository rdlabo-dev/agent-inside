import assert from 'node:assert/strict';
import type { AgentPlugin, PluginRead } from '@agent-inside/core';

// Exercise only the installed public contract. In particular, a skipped
// calculation must not return an invalid proposal that the SDK later hides.
export function invoke(plugin: AgentPlugin, question: string, reads: readonly PluginRead[]) {
  const generate = plugin.hooks.beforeGenerate;
  assert.ok(generate);
  const output = generate({
    question,
    step: 1,
    tools: [],
    answerOnly: true,
    getReads: () => reads,
  });
  if (output === undefined) return;
  assert.deepEqual(Object.keys(output), ['notes']);
  assert.ok(output.notes?.length);
  return output.notes.map(({ readIndex, text }) => [readIndex, JSON.parse(text)] as const);
}

export function calculate(
  plugin: AgentPlugin,
  question: string,
  field: string,
  description: string,
  values: readonly string[],
): string[] | undefined {
  const outputSchema = {
    type: 'array',
    items: { type: 'object', properties: { [field]: { type: 'number', description } } },
  } as const;
  const notes = invoke(plugin, question, [
    {
      tool: { name: 'listItems', description: 'List items', inputSchema: { type: 'object' }, outputSchema },
      args: {},
      result: values.map(value => ({ [field]: JSON.parse(value) })),
    },
  ]);
  if (!notes) return;
  const facts = notes[0][1].calculation.facts;
  assert.equal(facts.length, values.length);
  assert.deepEqual(notes, [[0, { calculation: { plugin: plugin.id, field, description, facts } }]]);
  return facts;
}

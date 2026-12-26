// A consumer must be able to publish inferred results without shipping the SDK's internal paths.
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { z } from 'zod';

declare const model: LanguageModelV4;
const storage = memoryStorage();
const book = tool({
  id: 'booking.create',
  description: 'Book a table',
  inputSchema: z.object({}),
  outputSchema: z.string(),
  preview: () => ({ summary: 'Book?', changes: { guests: 4 }, revision: '1' }),
  execute: () => 'Booked',
});
const chat = createAgent({ model });
const agent = createAgent({ model, tools: { book }, version: '1' });

export function ask() {
  return chat.run('Hello');
}
export function structured() {
  return chat.run('Guests?', { output: z.object({ guests: z.number() }) });
}
export function stream() {
  return chat.stream('Hello').result;
}
export function live() {
  return chat.stream('Hello');
}
export function structuredStream() {
  return chat.stream('Guests?', { output: z.object({ guests: z.number() }) });
}
export function restored(threadId: string) {
  return chat.restore(threadId, { storage });
}
export function approve(actionId: string) {
  return agent.run({ actionId, action: 'approve', storage });
}
export function propose() {
  return book({}, { storage });
}
export function restore(threadId: string) {
  return book.restore(threadId, { storage });
}

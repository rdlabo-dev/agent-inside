import { currentFacts } from '../context/page-evidence.js';
import type { Fact } from '../tools/reads.js';
import { contextBytes, prepareConversation, snapshot, pastEvidence } from '../context/conversation.js';
import type { Conversation } from '../context/conversation.js';
import { fitMemory, memoryReserveBytes } from '../context/compaction.js';
import type { Checkpoint } from '../context/compaction.js';
import type { DialogueMessage } from '../types/structured-plan.js';

export function prepareDialogue(state: Conversation | undefined, question: string) {
  const { restored, memory, recentStart: start } = prepareConversation(state);
  const messages = restored?.messages ?? [];
  if (messages.length % 2) throw new TypeError('Expected complete conversation turns');
  const visible = new Set<string>();
  const dialogue: DialogueMessage[] = messages.slice(start).map((content, i) => {
    if (i % 2) visible.add(String(start + i));
    return { role: i % 2 ? 'assistant' : 'user', content };
  });
  const evidence = pastEvidence((restored?.observations ?? []).filter(row => !memory.incomplete || row.turn >= start));
  if (evidence) dialogue.unshift(evidence);
  // The server already holds the compaction source. Only the prompt backlog
  // needs to fit the context window; never discard the next batch here.
  const { batch, ...backlog } = memory;
  const pending = fitMemory(backlog, visible, contextBytes - memoryReserveBytes(memory));
  dialogue.push({ role: 'user', content: question });
  return {
    dialogue,
    memory: batch ? { ...pending, batch } : pending,
    next(message: string, checkpoint: Checkpoint | undefined, tools: Fact[]) {
      const observations = [...(restored?.observations ?? [])];
      if (tools.length) observations.push({ role: 'assistant', turn: messages.length + 1, tools: currentFacts(tools) });
      return snapshot({ observations, messages: [...messages, question, message] }, checkpoint);
    },
  };
}

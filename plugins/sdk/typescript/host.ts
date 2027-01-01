import type { AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput } from '@agent-inside/core';
import * as engine from './engine.js';
import decode from './binary.js';

let loaded = false;

export function calculator(id: string, dimensions?: string[]): AgentPlugin {
  function beforeGenerate({ question, step, getReads }: BeforeGenerateInput): BeforeGenerateOutput | undefined {
    if (!step) return;
    if (!loaded) {
      engine.initSync({ module: decode() });
      loaded = true;
    }
    if (!engine.applicable(question)) return;

    const reads = getReads().map(({ tool, result }) => [tool.name, tool.outputSchema, result]);
    if (!reads.length) return;
    const notes: { readIndex: number; text: string }[] = [];
    engine.annotate(
      question,
      reads,
      {
        add(readIndex, field, description, array, list, facts) {
          const calculation = { array, description, ...(list ? { facts } : { fact: facts[0] }), field, plugin: id };
          notes.push({ readIndex, text: JSON.stringify({ calculation }) });
        },
      },
      dimensions,
    );
    if (notes.length) return { notes };
  }

  return Object.freeze({ id, hooks: Object.freeze({ beforeGenerate }) });
}

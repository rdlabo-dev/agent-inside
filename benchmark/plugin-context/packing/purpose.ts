import type { AgentPlugin } from '@agent-inside/core';
import { confirmedBottles } from './rules.ts';

// The app sells A in full boxes and ships loose bottles in a final partial box.
type Screen = 'stocktake' | 'dispatch' | null;

export function describeBoxes(question: string, bottles: number, screen: Screen) {
  if (question === 'Aの満箱は何箱？') screen = 'stocktake';
  else if (question === 'Aを全量送るには何箱必要？') screen = 'dispatch';
  else if (question !== 'Aは何箱になる？') return;

  if (screen === 'stocktake') return `満箱は${Math.floor(bottles / 12)}箱、残り${bottles % 12}本`;
  if (screen === 'dispatch') return `全量を送るには${Math.ceil(bottles / 12)}箱必要`;
}

export function boxCount(screen: Screen): AgentPlugin {
  return {
    id: 'box-count',
    hooks: {
      beforeGenerate({ question, getReads }) {
        const [read, extra] = getReads();
        if (extra || read?.tool.name !== 'stock' || read.args.sku !== 'A') return;
        const bottles = confirmedBottles(read.result);
        if (bottles === undefined) return;
        const text = describeBoxes(question, bottles, screen);
        if (text) return { notes: [{ readIndex: 0, text }] };
      },
    },
  };
}

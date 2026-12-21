import { lookup } from '../tools/reads.js';
import prompts from '../loop/prompts.js';
import { checkBoundTool } from '../tools/contract.js';
import { lookupQuestion } from '../routing/questions.js';
import { replyKind } from '../tools/replies.js';
import type { StructuredPlan } from '../types/structured-plan.js';

function system(content: string) {
  return { role: 'system' as const, content };
}
function data(value: object) {
  return { role: 'user' as const, content: JSON.stringify(value) };
}

export function preparePlan(plan: StructuredPlan) {
  const { dialogue } = plan;
  const candidates = plan.tools.filter(tool => lookup in tool);
  const byName = new Map(candidates.map(tool => [tool.name, tool]));
  const readOnly = plan.tools.every(t => lookup in t || replyKind(t));
  const readQuestion = lookupQuestion(candidates, readOnly);
  for (const tool of plan.tools) checkBoundTool(tool);
  const alternative = candidates.length
    ? {
        tools: candidates,
        required: undefined,
        input: [
          system(
            [
              plan.instructions,
              'The reviewer rejected the proposed lookup. Reconsider which of the available reads matches the request and verify its arguments.',
            ]
              .filter(Boolean)
              .join(' '),
          ),
          ...dialogue,
        ],
      }
    : undefined;
  let rejectedRead: string | undefined;
  function prepare(attempt: number, selected?: string) {
    if (rejectedRead && alternative)
      return {
        ...alternative,
        input: [...alternative.input, data({ rejectedRead })],
      };
    const read = selected ? byName.get(selected) : undefined;
    const correction = attempt ? prompts.retryStep : '';
    const text = [plan.instructions, correction].filter(Boolean).join(' ');
    return {
      tools: read ? [read] : plan.tools,
      required: read?.name,
      input: [...(text ? [system(text)] : []), ...dialogue],
    };
  }
  return {
    prepare,
    tools: plan.tools,
    currentQuestion: dialogue.at(-1),
    readQuestion,
    canClarifyRead(name: string) {
      return byName.has(name) && plan.tools.some(tool => replyKind(tool) === 'question');
    },
    readCompleted() {
      rejectedRead = undefined;
    },
    reconsiderRead(required?: string) {
      if (required && byName.has(required)) rejectedRead = required;
    },
  };
}

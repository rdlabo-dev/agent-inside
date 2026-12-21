import policy from '../loop/policy.js';
import prompts from '../loop/prompts.js';
import { isNonArrayObject } from '../utils/json.js';
import type { ChoiceQuestion, DecisionProvider, Tier } from '../types/provider.js';

// Recent text reaches the classifier only as bounded follow-up cues: at most
// this many UTF-16 code units per message, on both turn drivers.
const maxClassifierMessageLength = policy.classifierMessageUtf16;

export function classifierMessage(text: string) {
  if (text.length <= maxClassifierMessageLength) return text;
  // Keep a supplementary character intact if it straddles the boundary.
  const last = text.charCodeAt(maxClassifierMessageLength - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? maxClassifierMessageLength - 1 : maxClassifierMessageLength);
}

const difficulty: ChoiceQuestion<Tier> = {
  type: 'choice',
  instructions: prompts.classification.difficulty,
  criteria: {
    routine: prompts.classification.routine,
    reasoning: prompts.classification.reasoning,
    advanced: prompts.classification.advanced,
  },
};

/** Read a validated choice answer from a `DecisionProvider` response; missing or invalid keys fall back. */
export function readChoice<K extends string>(
  answers: unknown,
  key: string,
  definition: { criteria: Partial<Record<K, string>> },
) {
  const answer = isNonArrayObject(answers) ? answers[key] : undefined;
  if (
    !isNonArrayObject(answer) ||
    answer.type !== 'choice' ||
    typeof answer.choice !== 'string' ||
    !Object.hasOwn(definition.criteria, answer.choice)
  )
    return undefined;
  const confidence = answer.confidence;
  if (
    confidence !== undefined &&
    (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1)
  )
    return undefined;
  return { choice: answer.choice as K, confidence };
}

// Parse each answer independently. The decision provider accounts for usage
// even when a malformed answer prevents routing.
export function createClassifier(
  decide: DecisionProvider,
  { read, context }: { read?: { question: ChoiceQuestion; none: string }; context?: object } = {},
) {
  const questions = {
    ...(read && { read: read.question }),
    difficulty: { ...difficulty, criteria: { ...difficulty.criteria } },
  };
  return async (question: string, hasPriorContext: boolean) => {
    const result = await decide({ state: { ...context, question, hasPriorContext }, questions });
    if (!result) return undefined;
    const decision = readChoice(result.answers, 'difficulty', difficulty);
    const answer = read && readChoice(result.answers, 'read', read.question);
    return {
      ...decision,
      read:
        answer?.confidence !== undefined && answer.confidence >= policy.minConfidence && answer.choice !== read?.none
          ? answer.choice
          : undefined,
    };
  };
}

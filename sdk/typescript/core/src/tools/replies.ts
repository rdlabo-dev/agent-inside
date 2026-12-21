import prompts from '../loop/prompts.js';
import { messageInput } from './message-input.js';
import { defineTerminalTool } from './terminal.js';

/** Names of the built-in terminal replies: direct answer, question, blocker explanation. */
export const ReplyTool = Object.freeze({
  Answer: 'answer_question',
  Ask: 'ask_user',
  Blocker: 'explain_blocker',
} as const);
export type ReplyTool = (typeof ReplyTool)[keyof typeof ReplyTool];

export interface TextReply {
  /** The reply text shown to the user. */
  message: string;
}

export const languageInstructions = prompts.language;

// A name alone never grants the privileges of a terminal reply.
const replies = new WeakMap<object, 'answer' | 'question' | 'limitation'>();
export function isBuiltinReply(tool: object) {
  return replies.has(tool);
}

export function replyKind(tool: object) {
  return replies.get(tool);
}

// The output schema validates the decoded JSON. A text limit on its envelope
// would also count keys, punctuation and escape sequences.
export function jsonReplies() {
  return buildReplies(undefined);
}

export function replyTools() {
  return buildReplies(1200);
}

function buildReplies(limit: number | undefined) {
  const text = messageInput(limit);
  function plain<Name extends ReplyTool>(name: Name, description: string) {
    return defineTerminalTool(name, description, text, ({ message }) => ({ message }));
  }
  const answer = plain(
    ReplyTool.Answer,
    'Answer directly using available evidence. For writing requests supply the complete requested drafts or revision. Do not claim actions that have not been taken.',
  );
  const blocker = plain(
    ReplyTool.Blocker,
    'Explain the exact blocker or contradictory premise and ask for the smallest correction. Never offer an unavailable action or claim success.',
  );
  const ask = plain(
    ReplyTool.Ask,
    'Ask one question for missing information. Include any choices directly in the question.',
  );
  replies.set(answer, 'answer');
  replies.set(ask, 'question');
  replies.set(blocker, 'limitation');
  return [answer, blocker, ask];
}

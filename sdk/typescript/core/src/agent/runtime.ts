import { prepareConversation } from '../context/conversation.js';
import { decisions } from '../loop/decisions.js';
import { indexTools } from '../tools/access.js';
import type { DecisionProvider } from '../types/provider.js';
import type { ConversationResult, Runtime, ThreadExecution } from '../types/runtime.js';
import type { Conversation } from '../context/conversation.js';

type Tool = { name: string; title?: string };

export interface ProviderTurn {
  question: string;
  thread: ThreadExecution;
  state?: Conversation;
  history: ReturnType<typeof prepareConversation>;
  driver: ReturnType<typeof decisions>;
}

// The index holds the original operations for approvals. Adapters receive only
// this turn's authorized view.
export function connect<T extends Tool>(
  provider: Pick<Runtime, 'mediaTiers' | 'supportsMaxOutputTokens'> & {
    catalog: readonly Tool[];
    offered: readonly T[];
    decide: DecisionProvider;
    decideMedia?: DecisionProvider;
  },
  generate: (turn: ProviderTurn, tools: readonly T[]) => Promise<ConversationResult>,
): Runtime {
  const { catalog, offered, decide, decideMedia, mediaTiers, supportsMaxOutputTokens } = provider;
  const { tools, availableTools } = indexTools(catalog);
  return {
    tools,
    availableTools,
    mediaTiers,
    supportsMaxOutputTokens,
    async run(question, thread, state) {
      const { signal, observation, limits, output, media } = thread;
      signal.throwIfAborted();
      const allowed = thread.activeNames ?? new Set(availableTools(thread.context));
      const local = offered.filter(tool => allowed.has(tool.name));
      const driver = decisions(
        question,
        {
          decide,
          invocation: limits,
          mediaReview: decideMedia && media ? { decide: decideMedia, parts: media.parts } : undefined,
        },
        observation,
        signal,
        output,
      );
      return generate({ question, thread, state, history: prepareConversation(state), driver }, local);
    },
  };
}

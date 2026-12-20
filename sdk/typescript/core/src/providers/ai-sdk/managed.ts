import { loadSdk } from './sdk.js';
import { mediaRouter, type MediaReviewer, type MediaSupport } from './media.js';
import type { ThreadExecution, Runtime, ModelFacts } from '../../types/runtime.js';

import { inputLimits } from '../../context/live-history.js';
import { stepLimit } from '../../usage/invocation.js';
import { repairs } from '../../loop/repair.js';
import { languageInstructions } from '../../tools/replies.js';
import { isRead, evidenceInstructions } from '../../tools/reads.js';
import { lookupQuestion, readOptions, turnClassifier, initialRead } from '../../routing/questions.js';
import { registerTools, type AssistantTools } from './registry.js';
import type { ConversationResult } from '../../transport/http.js';
import { prepareConversation, snapshot, recentWindow } from '../../context/conversation.js';
import type { Conversation } from '../../context/conversation.js';
export type { Conversation } from '../../context/conversation.js';
import type { LanguageModel } from 'ai';
import { classifierMessage } from '../../routing/classifier.js';
import type { DecisionProvider, Tier } from '../../types/provider.js';
import { decisions } from '../../loop/decisions.js';
import { withUsage } from '../../usage/with-usage.js';

type ConnectedOptions = ModelFacts & {
  tools?: AssistantTools;
  provider: {
    models: Record<Tier, LanguageModel>;
    decide: DecisionProvider;
    media?: MediaSupport;
    reviewMedia?: MediaReviewer;
  };
};

export function managedRuntime(options: ConnectedOptions, automatic = false): Runtime {
  const { provider } = options;
  const { media, reviewMedia: reviewer } = provider;
  const decide = provider.decide.bind(provider);
  const decideMedia = reviewer?.decide.bind(reviewer);
  const { routine, reasoning, advanced } = provider.models;
  const models = { routine, reasoning, advanced };
  const { catalog, hosted, names } = registerTools(options.tools);
  const limits = inputLimits(options.modelInputBytes);
  async function run(question: string, thread: ThreadExecution, state?: Conversation): Promise<ConversationResult> {
    const { signal, observation } = thread;
    signal.throwIfAborted();
    const [sdk, { managedTools }, { sdkInference }, { runModelTurn }] = await Promise.all([
      loadSdk(),
      import('./managed-tools.js'),
      import('./inference.js'),
      import('./model-session.js'),
    ]);
    signal.throwIfAborted();
    const invocation = thread.limits;
    const allowed = thread.activeNames;
    const active = allowed ? catalog.filter(t => allowed.includes(t.name)) : catalog;
    const activeHosted = allowed
      ? Object.fromEntries(Object.entries(hosted).filter(([name]) => allowed.includes(name)))
      : hosted;
    const hasHosted = Object.keys(activeHosted).length > 0;
    const reads = active.filter(isRead);
    const readQuestion = lookupQuestion(reads, !hasHosted && reads.length === active.length);
    const guidance = [languageInstructions, (active.length || hasHosted) && evidenceInstructions, thread.instructions]
      .filter(Boolean)
      .join(' ');
    const maxSteps = stepLimit(invocation?.maxSteps);
    const limitTokens = invocation?.tokenBudget;
    const {
      ledger,
      classify,
      progress,
      review,
      generation: createGeneration,
      checkpoint: advance,
    } = decisions(
      question,
      {
        decide,
        mediaReview: decideMedia && thread.media ? { decide: decideMedia, parts: thread.media.parts } : undefined,
        limitTokens,
      },
      observation,
      signal,
      thread.output,
    );
    if (!maxSteps)
      return {
        reply: 'The assistant could not complete the request.',
        errorCode: 'exhausted' as const,
        maxStepsReached: true,
        state: state ?? snapshot({ messages: [] }),
        usage: ledger.total(),
        trace: observation.trace(),
      };
    const { restored, memory, projectHistory, live, dialogueStart } = prepareConversation(state);
    return withUsage<ConversationResult>(
      ledger,
      async () => {
        signal.throwIfAborted();
        let checkpoint = memory.checkpoint;
        const selection = managedTools(sdk, active, progress, review, invocation?.maxParallelReads);
        const decide = turnClassifier(classify, models, automatic, {
          ...readOptions(readQuestion),
          context: state?.recent.length
            ? {
                recent: state.recent.slice(-recentWindow).map(classifierMessage),
              }
            : undefined,
        });
        let errorCode: ConversationResult['errorCode'];
        function failure(fallback: 'exhausted' | 'unavailable') {
          errorCode = progress.stopped ?? fallback;
          if (ledger.total().budgetStopped) return 'The turn reached its token budget.';
          return errorCode === 'unavailable'
            ? 'The assistant is unavailable.'
            : 'The assistant could not complete the request.';
        }
        const generation = createGeneration({
          steps: maxSteps,
          maxRetries: invocation?.maxRetries,
          live,
          limits,
        });
        const inference = sdkInference(sdk, {
          hasAttachments: !!thread.media,
          generation,
          ledger,
          live,
          limits,
          routine: models.routine,
          maxOutputTokens: invocation?.maxOutputTokens,
          signal,
        });

        const system = [guidance, observation.approvalEvidence, thread.output?.instructions].filter(Boolean).join('\n');
        checkpoint = await advance(memory, signal, inference.summarize);
        const { reply, history } = await runModelTurn(question, restored, {
          progress,
          observation,
          signal,
          media: thread.media,
          start: dialogueStart(checkpoint),
          project: (first, bytes) => projectHistory(first, bytes, checkpoint),
          tools: active,
          hosted: activeHosted,
          context: thread.context,
          maxToolOutputBytes: invocation?.maxToolOutputBytes,
          routing: {
            models,
            eligible: thread.media?.tiers,
            onRoute: ledger.route,

            classify:
              decide &&
              (async (question, prior) => {
                const result = await decide(question, prior);
                if (!thread.media)
                  progress.selectRead(initialRead(observation, result?.metadata.read), readQuestion?.keepReadChoices);
                return result;
              }),
          },
          maxSteps,
          // The SDK sends system guidance separately from the message history.
          review: (proposal, history) =>
            selection.review(proposal, {
              ...history,
              messages: [{ role: 'system', content: system }, ...history.messages],
            }),
          exhausted: () => failure('exhausted'),
          unavailable: () => failure('unavailable'),
          async infer(model, messages, tools) {
            if (signal.aborted) return { status: 'unavailable' as const, tokens: 0 };
            const correction = progress.repair?.reason;
            const offered = selection.offer(tools);
            if (!progress.canGenerate(generation.remaining, offered.hasTool, 'text'))
              return { status: 'unavailable', tokens: 0 };
            const instructions = [system, correction && repairs[correction], progress.readFeedback]
              .filter(Boolean)
              .join(' ');
            return offered.restrict(await inference.generate(model, messages, instructions, offered));
          },
        });
        const usage = ledger.total();
        if (usage.budgetStopped) errorCode = 'budget_exceeded';
        if (signal.aborted) errorCode = 'cancelled';
        const next = errorCode ? (state ?? snapshot({ messages: [] })) : snapshot(history, checkpoint);
        return {
          reply,
          state: next,
          usage,
          trace: observation.trace(),
          ...(errorCode === 'exhausted' && generation.remaining === 0 && { maxStepsReached: true }),
          ...(errorCode && { errorCode }),
        };
      },
      () => ({
        reply: 'The assistant is unavailable.',
        errorCode: 'unavailable',
        state: state ?? snapshot({ messages: [] }),
        usage: ledger.total(),
        trace: observation.trace(),
      }),
    );
  }
  return { catalog, names, run, mediaTiers: mediaRouter(models, media, reviewer) };
}

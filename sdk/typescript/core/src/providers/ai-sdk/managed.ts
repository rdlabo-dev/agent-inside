import { indexTools } from '../../tools/access.js';
import { loadSdk } from './sdk.js';
import { mediaRouter, type MediaReviewer, type MediaSupport } from './media.js';
import type { ConversationResult, ThreadExecution, Runtime, ModelFacts } from '../../types/runtime.js';

import { inputLimits } from '../../context/live-history.js';
import { repairs } from '../../loop/repair.js';
import { languageInstructions } from '../../tools/replies.js';
import { isRead, evidenceInstructions } from '../../tools/reads.js';
import { lookupQuestion, readOptions, initialRead } from '../../routing/questions.js';
import { registerTools, type AssistantTools } from './registry.js';
import { prepareConversation, snapshot, recentWindow } from '../../context/conversation.js';
import type { Conversation } from '../../context/conversation.js';
export type { Conversation } from '../../context/conversation.js';
import type { LanguageModel } from 'ai';
import { classifierMessage } from '../../routing/classifier.js';
import type { DecisionProvider, Tier } from '../../types/provider.js';
import { decisions } from '../../loop/decisions.js';
import { failedTurn, runProviderTurn } from '../../loop/provider-turn.js';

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
  const { models, media, reviewMedia: reviewer } = provider;
  const decide = provider.decide.bind(provider);
  const decideMedia = reviewer?.decide.bind(reviewer);
  const { catalog, hosted } = registerTools(options.tools);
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
    const driver = decisions(
      question,
      {
        decide,
        mediaReview: decideMedia && thread.media ? { decide: decideMedia, parts: thread.media.parts } : undefined,
        invocation,
      },
      observation,
      signal,
      thread.output,
    );
    const { ledger, progress, review } = driver;
    const { restored, memory, projectHistory, live, dialogueStart } = prepareConversation(state);
    const generation = driver.generation({ live, limits });
    const inference = sdkInference(sdk, {
      hasAttachments: !!thread.media,
      generation,
      ledger,
      live,
      limits,
      routine: models.routine,
      invocation,
      signal,
    });

    const system = [guidance, observation.approvalEvidence, thread.output?.instructions].filter(Boolean).join('\n');
    const result = await runProviderTurn(driver, signal, memory, inference.summarize, async (control, checkpoint) => {
      const selection = managedTools(sdk, active, progress, review, invocation?.maxParallelReads);
      return runModelTurn(question, restored, {
        control,
        progress,
        thread,
        start: dialogueStart(checkpoint),
        project: (first, bytes) => projectHistory(first, bytes, checkpoint),
        tools: active,
        hosted: activeHosted,
        async route(hasPriorContext) {
          const { metadata, modelForAttempt } = await driver.route(
            models,
            automatic,
            {
              hasPriorContext,
              options: {
                ...readOptions(readQuestion),
                context: state?.recent.length
                  ? { recent: state.recent.slice(-recentWindow).map(classifierMessage) }
                  : undefined,
              },
            },
            thread.media?.tiers,
          );
          if (!thread.media)
            progress.selectRead(initialRead(observation, metadata?.read), readQuestion?.keepReadChoices);
          return modelForAttempt;
        },
        // The SDK sends system guidance separately from the message history.
        review: (proposal, history) =>
          selection.review(proposal, {
            ...history,
            messages: [{ role: 'system', content: system }, ...history.messages],
          }),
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
    });
    if (result.errorCode) return failedTurn(result, state);
    const { reply, usage, trace, checkpoint } = result;
    return { reply: reply.message, state: snapshot(reply.history, checkpoint), usage, trace };
  }
  return {
    ...indexTools(catalog, hosted),
    run,
    mediaTiers: mediaRouter(models, media, reviewer),
  };
}

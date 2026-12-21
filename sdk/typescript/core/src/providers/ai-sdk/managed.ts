import { connect, type ProviderTurn } from '../../agent/runtime.js';
import type { AssistantTool } from '../../types/ai-sdk.js';
import { loadSdk } from './sdk.js';
import { mediaRouter } from './media.js';
import type { ConversationResult, Runtime } from '../../types/runtime.js';

import { inputLimits } from '../../context/live-history.js';
import { repairs } from '../../loop/repair.js';
import { languageInstructions } from '../../tools/replies.js';
import { isRead, evidenceInstructions } from '../../tools/reads.js';
import { lookupQuestion, initialRead } from '../../routing/questions.js';
import { registerTools, type AssistantTools } from './registry.js';
import { snapshot, recentWindow } from '../../context/conversation.js';
export type { Conversation } from '../../context/conversation.js';
import type { LanguageModel, ToolSet } from 'ai';
import { classifierMessage } from '../../routing/classifier.js';
import type { Tier } from '../../types/provider.js';
import { decision, tiers, type SdkOptions, type SdkSettings } from './agent.js';
import { runProviderTurn } from '../../loop/provider-turn.js';

export function managedRuntime(options: SdkSettings & { tools?: SdkOptions['tools'] | AssistantTools }): Runtime {
  const { model, media, reviewMedia, decide: judge, modelInputBytes, tools } = options;
  const configured = tiers(model);
  const models = configured as Record<Tier, LanguageModel>;
  const automatic = typeof judge !== 'function';
  const decide = decision(judge === undefined ? configured.routine : judge);
  const reviewer =
    reviewMedia === undefined
      ? undefined
      : {
          mediaTypes: reviewMedia.mediaTypes,
          maxBytes: reviewMedia.maxBytes,
          decide: decision(reviewMedia.decide),
        };
  const { catalog, hosted } = registerTools(tools as AssistantTools | undefined);
  const limits = inputLimits(modelInputBytes);
  return connect(
    {
      catalog,
      offered: catalog,
      hosted,
      decide,
      decideMedia: reviewer?.decide,
      mediaTiers: mediaRouter(models, media, reviewer),
    },
    run,
  );

  async function run(
    { question, thread, state, history, driver }: ProviderTurn,
    active: readonly AssistantTool[],
    activeHosted: ToolSet,
  ): Promise<ConversationResult> {
    const { signal, observation } = thread;
    const [sdk, { managedTools }, { sdkInference }, { runModelTurn }] = await Promise.all([
      loadSdk(),
      import('./managed-tools.js'),
      import('./inference.js'),
      import('./model-session.js'),
    ]);
    signal.throwIfAborted();
    const invocation = thread.limits;
    const hasHosted = Object.keys(activeHosted).length > 0;
    const reads = active.filter(isRead);
    const readQuestion = lookupQuestion(reads, !hasHosted && reads.length === active.length);
    const guidance = [languageInstructions, (active.length || hasHosted) && evidenceInstructions, thread.instructions]
      .filter(Boolean)
      .join(' ');
    const { ledger, progress, review } = driver;
    const { restored, memory, projectHistory, live, dialogueStart } = history;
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
        sdk,
        control,
        progress,
        thread,
        start: dialogueStart(checkpoint),
        project: (first, bytes) => projectHistory(first, bytes, checkpoint),
        tools: active,
        hosted: activeHosted,
        async route(hasPriorContext) {
          const { read, modelForAttempt } = await driver.route(
            models,
            automatic,
            {
              hasPriorContext,
              options: {
                read: readQuestion,
                context: state?.recent.length
                  ? { recent: state.recent.slice(-recentWindow).map(classifierMessage) }
                  : undefined,
              },
            },
            thread.media?.tiers,
          );
          if (!thread.media) progress.selectRead(initialRead(observation, read), readQuestion?.keepReadChoices);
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
    if (result.errorCode) return result;
    const { reply, usage, trace, checkpoint } = result;
    return { reply: reply.message, state: snapshot(reply.history, checkpoint), usage, trace };
  }
}

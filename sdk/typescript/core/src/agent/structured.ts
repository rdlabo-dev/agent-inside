import { automaticClassification, modelIds, type Connection } from '../providers/models.js';
import type { ProviderTurn } from './runtime.js';
import { runProviderTurn, type TurnStop } from '../loop/provider-turn.js';
import type { TextReply } from '../tools/replies.js';
import { inputLimits, type ModelInputBytes } from '../context/live-history.js';
import { outputLimit } from '../context/page-evidence.js';
import { structuredTools } from './structured-tools.js';
import { preparePlan } from './structured-plan.js';
import type { StructuredPlan, StructuredStep } from '../types/structured-plan.js';
import { contextBytes } from '../context/conversation.js';
import { resumeMemory, fitPending } from '../context/compaction.js';
import type { Memory } from '../context/compaction.js';
import type { Tier } from '../types/provider.js';
import { runTurn } from '../loop/turn.js';

import { structuredInference } from '../loop/structured-inference.js';
import { turnQuestions } from '../routing/questions.js';
import type { Fact } from '../tools/reads.js';

export type ConnectedPlan = StructuredPlan & {
  facts: Fact[];
  connection: ReturnType<typeof prepareStructured>;
  /** Packed conversation memory carried into each prompt. */
  memory?: Memory;
};

type Transport = Connection & {
  /** The transport enforces query.maxOutputTokens for every generation, including summaries. */
  supportsMaxOutputTokens?: true;
};
/** A provider that also ships default model ids per tier. */
export type Provider = Transport & { models: Record<Tier, string> };

// Bind immutable provider settings once. Each request owns its tools, history and token limit.
export function prepareStructured(settings: {
  provider: Transport;
  models: Record<Tier, string>;
  modelInputBytes?: ModelInputBytes;
}) {
  const limits = inputLimits(settings.modelInputBytes);
  const { provider: connection, models } = settings;
  if (typeof connection?.decide !== 'function' || typeof connection.transport !== 'function')
    throw new TypeError('A structured provider must supply decide and transport');
  // A transport-wide guarantee applies to all configured tiers.
  const limitedModels = connection.limitedModels ?? (connection.supportsMaxOutputTokens === true ? models : undefined);
  return {
    models,
    limitedModels: limitedModels && modelIds(limitedModels),
    limits,
    automatic: automaticClassification in connection && connection[automaticClassification] === true,
    decide: connection.decide.bind(connection),
    transport: connection.transport.bind(connection),
  };
}

export async function runStructuredTurn(config: ConnectedPlan, { thread, driver, history }: ProviderTurn) {
  const { observation, signal, limits: invocation, ephemeral, context: services } = thread;
  const { automatic, limitedModels, limits, transport } = config.connection;
  const models = invocation?.maxOutputTokens && limitedModels ? limitedModels : config.connection.models;
  const outputBytes = outputLimit(invocation?.maxToolOutputBytes);
  const { ledger, progress, review } = driver;
  const plan = preparePlan(config);
  const classification = turnQuestions(plan.readQuestion, config.dialogue);

  const inference = structuredInference(
    transport,
    models.routine,
    ledger,
    limits,
    signal,
    invocation?.maxOutputTokens,
    invocation?.maxParallelReads,
  );
  return runProviderTurn<TextReply>(driver, signal, config.memory, inference.summarize, async (control, checkpoint) => {
    const route = await driver.route(models, automatic, classification);
    const { live } = history;
    const generation = driver.generation({
      live,
      limits,
    });
    const generate = inference.generator(route.modelForAttempt, generation);
    const restored = resumeMemory(config.memory, checkpoint);
    // A rejected oversized batch remains in storage. Bound its prompt fallback too.
    if (config.memory?.batch && checkpoint?.through !== config.memory.batch.through && restored.pending) {
      const fitted = fitPending(restored.pending, contextBytes);
      restored.pending = fitted.pending;
      restored.incomplete ||= fitted.incomplete;
    }
    const context = live.render(restored);
    function withMemory(input: unknown[]) {
      const approval = observation.approvalEvidence;
      const { control } = observation;
      if (!approval && !context && !ephemeral && !control?.instructions.length) return input;
      // Keep the entire system prefix together, including retry and app guidance.
      let start = 0;
      for (const row of input) {
        if (!row || typeof row !== 'object' || !('role' in row) || row.role !== 'system') break;
        start++;
      }
      const messages = input.slice(0, start);
      if (approval) messages.push({ role: 'system', content: approval });
      if (context) messages.push(context);
      if (ephemeral) messages.push(ephemeral);
      return messages.concat(input.slice(start), control?.instructions ?? []);
    }
    const selection = structuredTools({
      observation,
      read: route.read,
      evidence: config.facts,
      plan,
      progress,
      review,
      withMemory,
      outputBytes,
      signal,
    });
    return runTurn<StructuredStep, TextReply | TurnStop, ReturnType<typeof selection.query>>({
      ...control,
      maxParallelReads: invocation?.maxParallelReads,
      query: selection.query,
      async infer(query) {
        if (!progress.canGenerate(generation.remaining, query.tools.length > 0))
          return { status: 'unavailable', tokens: 0 };
        return generate(query, progress.generation());
      },
      review: selection.review,
      context() {
        return { context: services, abortSignal: signal };
      },
      declined(message) {
        observation.receipt = message;
        return { message };
      },
      answer: control.exhausted,
    });
  });
}

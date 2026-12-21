import policy from '../../loop/policy.js';
import { modelUsage } from '../inference.js';
import { unsupported } from './media.js';
import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { aiSdkUsage, fromAiSdkResult } from './messages.js';
import { requestFailed } from '../failure.js';
import type { usageLedger } from '../../usage/accounting.js';
import type { turnGeneration } from '../../loop/generation.js';
import type { liveHistory } from '../../context/live-history.js';

// Meter SDK calls before interpreting the output, including discarded drafts.
export function sdkInference(
  { generateText, ToolChoiceViolationError }: typeof import('ai'),
  options: {
    ledger: ReturnType<typeof usageLedger>;
    generation: ReturnType<typeof turnGeneration>;
    live: ReturnType<typeof liveHistory>;
    limits: ReadonlyMap<string, number>;
    routine: LanguageModel;
    hasAttachments: boolean;
    invocation?: import('../../usage/invocation.js').InvocationLimits;
    signal?: AbortSignal;
  },
) {
  const { ledger, generation, live, limits, signal } = options;
  function failed(stage: 'generate' | 'compact', model: string) {
    return (error: unknown) => {
      const status = signal?.aborted ? 'cancelled' : 'failed';
      const result = requestFailed(error, usage => ledger.add({ stage, model, ...usage }, status));
      ledger.add({ stage, model, failure: result.reason, ...modelUsage(result) }, status);
      return result;
    };
  }
  function record(
    stage: 'generate' | 'compact',
    model: LanguageModel,
    result: Awaited<ReturnType<typeof generateText>>,
  ) {
    const usage = aiSdkUsage(model, result.finalStep);
    ledger.add({ stage, ...usage }, signal?.aborted ? 'cancelled' : undefined);
    return usage.tokens;
  }

  async function generate(
    model: LanguageModel,
    messages: ModelMessage[],
    instructions: string | undefined,
    selection: { tools: ToolSet; required: boolean },
  ) {
    const { tools: advertised, required } = selection;
    const modelId = typeof model === 'string' ? model : model.modelId;
    const replaySafe = Object.values(advertised).every(
      tool => tool.type === undefined || tool.type === 'function' || tool.type === 'dynamic',
    );
    const singleCall =
      typeof model !== 'string' &&
      (model.provider === 'openai.responses' || model.provider === 'openai.chat') &&
      replaySafe &&
      Object.keys(advertised).length > 0 &&
      (options.invocation?.maxParallelReads ?? policy.defaultParallelReads) === 1;
    return generation.run({ model: modelId, messages, system: instructions, replaySafe }, async () => {
      // v7 rejects a missing mandatory call after reporting usage but before finalStep.
      let receipt: ReturnType<typeof aiSdkUsage> | undefined;
      const result = await generateText({
        model,
        onLanguageModelCallEnd({ usage, providerMetadata }) {
          if (required) receipt = aiSdkUsage(model, { usage, providerMetadata });
        },
        instructions,
        messages: messages.slice(),
        tools: advertised,
        ...(singleCall && { providerOptions: { openai: { parallelToolCalls: false } } }),
        ...(required && { toolChoice: 'required' as const }),
        abortSignal: signal,
        maxOutputTokens: options.invocation?.maxOutputTokens,
        maxRetries: 0,
      }).catch((error: unknown) => {
        if (required && receipt && ToolChoiceViolationError.isInstance(error) && error.toolChoice.type === 'required') {
          ledger.add({ stage: 'generate', ...receipt }, 'failed');
          if (error.finishReason === 'stop' && replaySafe && !signal?.aborted)
            return { status: 'calls' as const, calls: [], tokens: receipt.tokens };
          return { status: 'unavailable' as const, tokens: receipt.tokens };
        }
        return failed('generate', modelId)(error);
      });
      if ('status' in result) return result;
      // Warning feature names are provider-defined. A text reviewer cannot
      // establish whether the generator actually saw the attachment.
      if (options.hasAttachments && result.finalStep.warnings?.some(unsupported)) {
        const usage = aiSdkUsage(model, result.finalStep);
        ledger.add({ stage: 'generate', ...usage }, signal?.aborted ? 'cancelled' : 'failed');
        return { status: 'unavailable' as const, tokens: usage.tokens };
      }
      const tokens = record('generate', model, result);
      return { ...fromAiSdkResult(result.finalStep), tokens };
    });
  }
  async function summarize(system: string, prompt: string) {
    const model = options.routine;
    const modelId = typeof model === 'string' ? model : model.modelId;
    if (!live.fit([{ role: 'user', content: prompt }], limits.get(modelId), system)) return;
    const result = await generateText({
      model,
      instructions: system,
      prompt,
      maxOutputTokens: Math.min(1200, options.invocation?.maxOutputTokens ?? Infinity),
      maxRetries: 0,
      abortSignal: signal,
    }).catch(failed('compact', modelId));
    if ('reason' in result) return;
    record('compact', model, result);
    return result.text;
  }
  return { generate, summarize };
}

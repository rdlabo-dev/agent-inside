import { loadTurn } from '#turn';
import { tokenCounts } from './usage.js';
import { modelNumber, jsonSchema, unchanged } from './schema.js';
import type { JSONSchema7 } from 'json-schema';
import type {
  LanguageModelV4Prompt,
  LanguageModelV4,
  LanguageModelV4FinishReason,
  LanguageModelV4GenerateResult,
  LanguageModelV4ToolCall,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import type { Attachment, Entry, Inference, Catalog, ModelOptions, StreamObserver } from './types.js';

function prompt(system: string, question: string, history: Entry[]) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }];
  function addRead({ call, result }: Extract<Entry, { call: unknown }>, toolCallId: string) {
    const ref = { toolCallId, toolName: call.name };
    // Some providers flatten both text and JSON results into one string.
    const output =
      typeof result === 'string'
        ? { type: 'text' as const, value: `'${result}'` }
        : { type: 'json' as const, value: result };
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: call.args }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output }] },
    );
  }
  let prior = 0;
  for (const entry of history) {
    if (!('user' in entry)) break;
    const { user, assistant, previousReads } = entry;
    messages.push({ role: 'user', content: [{ type: 'text', text: user }] });
    previousReads?.forEach(pair => addRead(pair, 'previous' + prior++));
    messages.push({ role: 'assistant', content: [{ type: 'text', text: assistant }] });
  }
  const user: Extract<LanguageModelV4Prompt[number], { role: 'user' }> = {
    role: 'user',
    content: [{ type: 'text', text: question }],
  };
  messages.push(user);
  let index = 0;
  for (const entry of history) {
    if ('call' in entry) addRead(entry, 'read' + index++);
  }
  return { messages, user };
}

function jsonBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function connect(model: ModelOptions['model'], router?: ModelOptions['router']) {
  const single = 'doGenerate' in model;
  const tiers = single ? undefined : model;
  const base = single ? model : model.routine;
  const keys = ['routine', 'reasoning', 'advanced'] as const;
  if (router !== undefined && (single || typeof router?.doGenerate !== 'function'))
    throw new TypeError('A router must be a language model used with routine, reasoning and advanced models');
  if (tiers && keys.some(key => typeof tiers[key]?.doGenerate !== 'function'))
    throw new TypeError('Expected routine, reasoning and advanced models');
  for (const provider of [model, router, ...(tiers ? keys.map(key => tiers[key]) : [])]) {
    if (provider && ('reviewer' in provider || 'decide' in provider))
      throw new TypeError('A model with a reviewer is no longer supported');
  }
  return { tiered: !!tiers, prepare };

  function prepare(
    cmd: Inference,
    question: string,
    visible: Catalog,
    { files, output }: { files: readonly Attachment[]; output?: JSONSchema7 },
  ) {
    if (cmd.screen) question = cmd.screen + question;
    const { messages, user } = prompt(cmd.generate, question, cmd.history);
    const options: Parameters<LanguageModelV4['doGenerate']>[0] = { prompt: messages };
    if (output) options.responseFormat = { type: 'json', name: 'answer', schema: output };
    // Dispatch one call at a time.
    if (visible.size) options.providerOptions = { openai: { parallelToolCalls: false } };
    options.tools = [...visible].map(([name, tool]) => ({
      type: 'function',
      name,
      description: tool.read
        ? loadTurn().describe(tool.description, JSON.stringify(tool.outputSchema()))
        : tool.description,
      inputSchema: jsonSchema(tool.inputSchema, 'input') as JSONSchema7,
    }));
    const provider = cmd.classify && router ? router : cmd.tier && tiers ? tiers[cmd.tier] : base;
    // Measure only the selected provider's payload. The host owns binary upload limits.
    const bytes = jsonBytes(options);
    for (const { mediaType, data, filename } of files) {
      user.content.push({ type: 'file', mediaType, filename, data: { type: 'data', data: data.slice() } });
    }
    return {
      bytes,
      async send(checkAccess: () => void, signal?: AbortSignal, observer?: StreamObserver) {
        if (
          observer &&
          !cmd.compress &&
          !cmd.classify &&
          'doStream' in provider &&
          typeof provider.doStream === 'function'
        ) {
          signal?.throwIfAborted();
          let opened: Awaited<ReturnType<LanguageModelV4['doStream']>> | undefined;
          try {
            opened = await provider.doStream({ ...options, includeRawChunks: visible.size > 0, abortSignal: signal });
          } catch (error) {
            if (!(error instanceof Error) || error.message !== 'Not implemented') throw error;
          }
          if (opened) {
            return consumeStream(opened, cmd, visible, files.length > 0, !!output, observer, signal);
          }
          signal?.throwIfAborted();
          checkAccess();
        }
        signal?.throwIfAborted();
        const result = await provider.doGenerate({ ...options, abortSignal: signal });
        const counts = tokenCounts(result.usage?.inputTokens?.total, result.usage?.outputTokens?.total);
        // Feature labels are free text. An unsupported request cannot prove the files were considered.
        const unsupported = files.length && result.warnings?.some(w => w.type === 'unsupported');
        return { counts, response: unsupported ? undefined : modelResponse(cmd, result, visible) };
      },
    };
  }
}

export function parseModelJson(text: string) {
  if (!loadTurn().valid_model_json(text)) throw new SyntaxError('Invalid model JSON');
  return JSON.parse(text, modelNumber);
}

function inconsistentFinish(
  reason: LanguageModelV4FinishReason['unified'] | undefined,
  calls: LanguageModelV4ToolCall[],
  sawTool = calls.length > 0,
) {
  return (reason === 'tool-calls' && !calls.length) || (reason === 'stop' && sawTool);
}

// Chat adapters can keep just the first choice and the last finish reason.
// Check available wire evidence before a normalized call can cause a write.
function chatChoice(body: unknown) {
  if (!body || typeof body !== 'object' || !('choices' in body) || !Array.isArray(body.choices)) return;
  const [choice] = body.choices;
  if (body.choices.length > 1 || (choice?.index != null && choice.index !== 0)) return null;
  return choice;
}

function chatStream(limit: number) {
  let finished = false;
  let refused = false;
  const ids = new Map<number, string | undefined>();
  function check(raw: unknown) {
    const choice = chatChoice(raw);
    if (choice === undefined) return; // Other formats and usage-only chunks.
    if (choice === null || finished) throw new Error('Incomplete model stream');
    finished = choice.finish_reason != null;
    if (choice.delta?.refusal) refused = true;
    const parts = choice.delta?.tool_calls;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        const index = part?.index ?? 0;
        const prior = ids.get(index);
        if (!Number.isSafeInteger(index) || index < 0 || (prior && part?.id && prior !== part.id)) {
          throw new Error('Incomplete model stream');
        }
        if (!ids.has(index)) limit--;
        if (!prior && part?.id) limit -= part.id.length;
        if (limit < 0) throw new Error('Incomplete model stream');
        ids.set(index, prior || part?.id);
      }
    }
    if (refused && ids.size) throw new Error('Incomplete model stream');
  }
  // Some adapters join fragments at distinct indices into the only unfinished call.
  return { check, indices: ids };
}

function matchingInput(raw: string, complete: string) {
  if (raw === complete) return true;
  try {
    // The provider can reformat JSON while assembling the final call.
    return unchanged(parseModelJson(raw), parseModelJson(complete));
  } catch {
    return false;
  }
}

async function consumeStream(
  opened: Awaited<ReturnType<LanguageModelV4['doStream']>>,
  cmd: Inference,
  visible: Catalog,
  hasFiles: boolean,
  structured: boolean,
  observer: StreamObserver,
  signal?: AbortSignal,
) {
  const { stream } = opened;
  const onText = cmd.stream && observer.onText;
  const textLimit = loadTurn().text_limit();
  const chat = chatStream(textLimit);
  let inputBytes = 0;
  const overflow = { textOverflow: true, text: undefined, calls: undefined };
  const reader = stream.getReader();
  const encoder = new TextEncoder();
  let unsupported = false;
  const calls: LanguageModelV4ToolCall[] = [];
  const inputs = new Map<string, { name: string; text: boolean; raw?: string; ended: boolean }>();
  // OpenAI Responses may first label a message at text-end. Discard known
  // commentary (null) and hold unclassified items until their phase is known.
  const deferred = new Map<string, string | null>();
  let text = '';
  let textBytes = 0;
  let sawTool = false;
  let finishReason: LanguageModelV4FinishReason | undefined;
  let usageReport: LanguageModelV4Usage | undefined;
  const markTool = (toolName?: string) => {
    if (sawTool) return;
    sawTool = true;
    observer.onReset?.();
    observer.onTool?.(toolName);
  };
  let cancellation: Promise<void> | undefined;
  const cancelReader = (reason?: unknown) => (cancellation ??= reader.cancel(reason).catch(() => {}));
  const onAbort = () => {
    void cancelReader(signal?.reason);
  };
  if (signal) {
    if (signal.aborted) {
      await cancelReader(signal.reason);
      reader.releaseLock();
      throw signal.reason;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    for (;;) {
      const { done, value: part } = await reader.read();
      if (done) break;
      if (part.type === 'raw') {
        chat.check(part.rawValue);
        continue;
      }
      if (part.type === 'ping' || part.type === 'response-metadata') continue;
      if (finishReason) throw new Error('Incomplete model stream');
      // Bound outstanding identifiers and fragments even if the provider never finishes.
      if (part.type === 'tool-input-start' || part.type === 'tool-input-delta') {
        const chunk = part.type === 'tool-input-start' ? part.id + part.toolName : part.delta;
        inputBytes += chunk.length > textLimit ? chunk.length : encoder.encode(chunk).length;
        if (inputBytes > textLimit) {
          observer.onReset?.();
          await cancelReader();
          return { counts: undefined, response: unsupported ? undefined : overflow };
        }
      }
      switch (part.type) {
        case 'stream-start':
          unsupported = hasFiles && !!part.warnings?.some(w => w.type === 'unsupported');
          break;
        case 'text-start': {
          const metadata = part.providerMetadata?.openai;
          if (metadata?.phase === 'commentary') deferred.set(part.id, null);
          else if (metadata?.itemId && metadata.phase == null) deferred.set(part.id, '');
          break;
        }
        case 'text-end':
        case 'text-delta': {
          const pending = deferred.get(part.id);
          if (part.type === 'text-end') {
            deferred.delete(part.id);
            if (part.providerMetadata?.openai?.phase === 'commentary') break;
          } else if (pending !== undefined) {
            if (pending !== null && (structured || pending.length <= textLimit))
              deferred.set(part.id, pending + part.delta);
            break;
          }
          const delta = part.type === 'text-end' ? pending : part.delta;
          if (!delta || sawTool || textBytes > textLimit) break;
          text += delta;
          if (structured) break;
          textBytes += encoder.encode(delta).length;
          // A surrogate pair split across deltas costs four bytes together, six separately.
          if (textBytes > textLimit && text.length <= textLimit) textBytes = encoder.encode(text).length;
          if (textBytes > textLimit) {
            text = '';
            // Hidden text can still turn out to be a discarded tool preamble.
            if (!onText && visible.size) break;
            observer.onReset?.();
            await cancelReader();
            return { counts: undefined, response: unsupported ? undefined : overflow };
          }
          if (onText) onText(delta);
          break;
        }
        case 'tool-input-start':
          if (inputs.has(part.id)) throw new Error('Incomplete model stream');
          inputs.set(part.id, { name: part.toolName, text: part.inputEncoding === 'text', ended: false });
          markTool(part.toolName);
          break;
        case 'tool-input-delta':
        case 'tool-input-end': {
          const input = inputs.get(part.id);
          if (!input || input.ended) throw new Error('Incomplete model stream');
          if (part.type === 'tool-input-end') input.ended = true;
          else input.raw = (input.raw ?? '') + part.delta;
          break;
        }
        case 'tool-call': {
          // A provider can send a complete call without streaming its input.
          const input = inputs.get(part.toolCallId);
          if (input && input.name !== part.toolName) throw new Error('Incomplete model stream');
          if (input?.raw !== undefined) {
            const raw = input.text ? JSON.stringify(input.raw) : input.raw;
            if (!input.ended || !matchingInput(raw, part.input)) throw new Error('Incomplete model stream');
          }
          inputs.delete(part.toolCallId);
          markTool(part.toolName);
          calls.push(part);
          break;
        }
        case 'finish': {
          const reason = part.finishReason?.unified;
          if (
            !reason ||
            deferred.size ||
            inputs.size ||
            chat.indices.size > calls.length ||
            reason === 'interrupted' ||
            inconsistentFinish(reason, calls, sawTool)
          ) {
            throw new Error('Incomplete model stream');
          }
          finishReason = part.finishReason;
          usageReport = part.usage;
          break;
        }
        case 'error':
          throw part.error instanceof Error ? part.error : new Error('Model stream failed');
      }
    }
    signal?.throwIfAborted();
    if (!finishReason) throw new Error('Incomplete model stream');
  } catch (error) {
    observer.onReset?.();
    await cancelReader();
    throw error;
  } finally {
    if (cancellation) await cancellation;
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
  const counts = tokenCounts(usageReport?.inputTokens?.total, usageReport?.outputTokens?.total);
  if (unsupported) return { counts, response: undefined };
  if (textBytes > textLimit && finishReason.unified === 'stop') return { counts, response: overflow };
  const content = [...calls, ...(text ? [{ type: 'text' as const, text }] : [])];
  const response = modelResponse(cmd, { content, finishReason }, visible);
  if (onText && !sawTool && !response?.text?.trim()) observer.onReset?.();
  return { counts, response };
}

function modelResponse(
  cmd: Inference,
  result: Pick<LanguageModelV4GenerateResult, 'content' | 'finishReason' | 'response'>,
  visible: Catalog,
) {
  const reason = result.finishReason?.unified;
  if (reason && reason !== 'stop' && reason !== 'tool-calls') return null;
  const { content } = result;
  const calls = content.filter(part => part.type === 'tool-call');
  const choice = chatChoice(result.response?.body);
  if (choice === null || (calls.length && choice?.message?.refusal) || inconsistentFinish(reason, calls)) {
    if (cmd.compress || cmd.classify) return null;
    throw new Error('Incomplete model response');
  }
  if (!calls.length)
    return {
      text: content
        .filter(part => part.type === 'text')
        .filter(part => part.providerMetadata?.openai?.phase !== 'commentary')
        .map(part => part.text)
        .join(''),
    };
  if (cmd.answerOnly || calls.length !== 1 || calls[0].providerExecuted) return null;
  const { toolName: name, input: raw } = calls[0];
  let args: unknown;
  try {
    args = parseModelJson(raw);
  } catch {
    return null;
  }
  return visible.has(name) ? { calls: [{ name, args }] } : null;
}

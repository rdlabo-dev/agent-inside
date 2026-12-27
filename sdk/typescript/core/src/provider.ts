import { loadTurn } from '#turn';
import { tokenCounts } from './usage.js';
import { prepareDecision } from './decisions.js';
import { finiteNumber, jsonSchema } from './schema.js';
import type { JSONSchema7 } from 'json-schema';
import type {
  LanguageModelV4Prompt,
  LanguageModelV4,
  LanguageModelV4FinishReason,
  LanguageModelV4ToolCall,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import type { ModelTool, Attachment, Entry, Inference, Catalog, ModelOptions, StreamObserver } from './types.js';

function prompt(system: string, question: string, history: Entry[]) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }];
  function addRead({ call, result }: Extract<Entry, { call: unknown }>, toolCallId: string) {
    const ref = { toolCallId, toolName: call.name };
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: call.args }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: result } }] },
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

function inputSchema(tool: ModelTool) {
  return jsonSchema(tool.inputSchema, 'input') as JSONSchema7;
}

function reviewDescription(
  visible: Catalog,
  name: string,
  { fields, sources }: Extract<Inference, { review: string }>,
) {
  const tool = visible.get(name)!;
  const reads = tool.read ? [...visible].filter(([, entry]) => entry.read) : [];
  const input = inputSchema(tool);
  const facts = {
    fields,
    input,
    reads:
      reads.length > 1
        ? reads.map(([id, entry]) => [
            id,
            id === name ? input : inputSchema(entry),
            entry.outputSchema(),
            sources ? entry.description : undefined,
          ])
        : [],
  };
  return tool.description + loadTurn().review_context(JSON.stringify(facts));
}

export function connect(model: ModelOptions['model'], override?: ModelOptions['reviewer']) {
  const single = 'doGenerate' in model;
  const tiers = single ? undefined : model;
  const base = single ? model : model.routine;
  const keys = ['routine', 'reasoning', 'advanced'] as const;
  if (tiers && keys.some(key => key in tiers) && keys.some(key => typeof tiers[key]?.doGenerate !== 'function'))
    throw new TypeError('Expected routine, reasoning and advanced models');
  if (tiers && keys.some(key => tiers[key] && 'decide' in tiers[key]))
    throw new TypeError('Use reviewer instead of decide');
  const reviewer = override === false ? base : (override ?? base?.reviewer ?? base);
  return { tiered: !!tiers, prepare };

  function prepare(
    cmd: Inference,
    question: string,
    visible: Catalog,
    { files, output }: { files: readonly Attachment[]; output?: JSONSchema7 },
  ) {
    if (files.length && !loadTurn().accepts_files(!('doGenerate' in reviewer), visible.size > 0, 'review' in cmd))
      return null;
    if (cmd.screen) question = cmd.screen + question;
    // Review the transcript as evidence, without continuing the agent's conversation.
    const { messages, user } =
      'review' in cmd
        ? prompt(
            cmd.review,
            JSON.stringify({
              agentBrief: cmd.agentBrief,
              question,
              history: cmd.history,
              proposal: cmd.proposal,
              description:
                'name' in cmd.proposal ? reviewDescription(visible, cmd.proposal.name, cmd) : 'Proposed answer',
            }) + (cmd.verdictRequest && 'doGenerate' in reviewer ? `\n${cmd.verdictRequest}` : ''),
            [],
          )
        : prompt(cmd.generate, question, cmd.history);
    const options: Parameters<LanguageModelV4['doGenerate']>[0] = { prompt: messages };
    if ('generate' in cmd) {
      if (output) options.responseFormat = { type: 'json', name: 'answer', schema: output };
      // The turn reviews one proposal at a time. Ask OpenAI to emit at most one.
      if (visible.size) options.providerOptions = { openai: { parallelToolCalls: false } };
      options.tools = [...visible].map(([name, tool]) => ({
        type: 'function',
        name,
        description: tool.read
          ? loadTurn().describe(tool.description, JSON.stringify(tool.outputSchema()))
          : tool.description,
        inputSchema: inputSchema(tool),
      }));
    }
    // Measure only the selected provider's payload. The host owns binary upload limits.
    const provider = 'review' in cmd ? reviewer : cmd.tier && tiers ? tiers[cmd.tier] : base;
    if (!provider) return null;
    if (!('doGenerate' in provider)) {
      if (!('review' in cmd)) return null;
      const request = prepareDecision(provider, {
        instructions: cmd.review,
        messages: messages.slice(1),
        criteria: cmd.criteria,
      });
      if (!request) return null;
      return {
        bytes: jsonBytes(request.input),
        async send(signal?: AbortSignal) {
          const result = await request.send(signal);
          return { counts: result, response: result?.choice ?? null };
        },
      };
    }
    const bytes = jsonBytes(options);
    for (const { mediaType, data, filename } of files) {
      user.content.push({ type: 'file', mediaType, filename, data: { type: 'data', data: data.slice() } });
    }
    return {
      bytes,
      async send(signal?: AbortSignal, observer?: StreamObserver) {
        if (
          observer &&
          'generate' in cmd &&
          !cmd.compress &&
          !cmd.classify &&
          'doStream' in provider &&
          typeof provider.doStream === 'function'
        ) {
          signal?.throwIfAborted();
          let opened: Awaited<ReturnType<LanguageModelV4['doStream']>> | undefined;
          try {
            opened = await provider.doStream({ ...options, abortSignal: signal });
          } catch (error) {
            if (!(error instanceof Error) || error.message !== 'Not implemented') throw error;
          }
          if (opened) {
            return consumeStream(opened, cmd, visible, files.length > 0, !!output, observer, signal);
          }
        }
        const result = await provider.doGenerate({ ...options, abortSignal: signal });
        const counts = tokenCounts(result.usage?.inputTokens?.total, result.usage?.outputTokens?.total);
        // Feature labels are free text. An unsupported request cannot prove the files were considered.
        const unsupported = files.length && result.warnings?.some(w => w.type === 'unsupported');
        return { counts, response: unsupported ? undefined : modelResponse(cmd, result, visible) };
      },
    };
  }
}

async function consumeStream(
  opened: Awaited<ReturnType<LanguageModelV4['doStream']>>,
  cmd: Extract<Inference, { generate: string }>,
  visible: Catalog,
  hasFiles: boolean,
  structured: boolean,
  observer: StreamObserver,
  signal?: AbortSignal,
) {
  const { stream } = opened;
  const allowText = cmd.stream && observer.onText && !hasFiles && !structured;
  const textLimit = loadTurn().text_limit();
  const overflow = { textOverflow: true, text: undefined, calls: undefined };
  const reader = stream.getReader();
  const encoder = new TextEncoder();
  let unsupported = false;
  const calls: LanguageModelV4ToolCall[] = [];
  const commentary = new Set<string>();
  let text = '';
  let textBytes = 0;
  let emitted = false;
  let sawTool = false;
  let finishReason: LanguageModelV4FinishReason | undefined;
  let usageReport: LanguageModelV4Usage | undefined;
  const reset = () => {
    if (!emitted) return;
    emitted = false;
    observer.onReset?.();
  };
  const markTool = (toolName?: string) => {
    if (sawTool) return;
    sawTool = true;
    reset();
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
      switch (part.type) {
        case 'stream-start':
          unsupported = hasFiles && !!part.warnings?.some(w => w.type === 'unsupported');
          break;
        case 'text-start':
          if (part.providerMetadata?.openai?.phase === 'commentary') commentary.add(part.id);
          break;
        case 'text-end':
          commentary.delete(part.id);
          break;
        case 'text-delta':
          if (commentary.has(part.id) || !part.delta || sawTool || textBytes > textLimit) break;
          text += part.delta;
          if (structured) break;
          textBytes += encoder.encode(part.delta).length;
          // A surrogate pair split across deltas costs four bytes together, six separately.
          if (textBytes > textLimit && text.length <= textLimit) textBytes = encoder.encode(text).length;
          if (textBytes > textLimit) {
            text = '';
            // Hidden text can still turn out to be a discarded tool preamble.
            if (!allowText && visible.size) break;
            reset();
            await cancelReader();
            return { counts: undefined, response: unsupported ? undefined : overflow };
          }
          if (allowText) {
            observer.onText?.(part.delta);
            emitted = true;
          }
          break;
        case 'tool-input-start':
          markTool(part.toolName);
          break;
        case 'tool-call':
          markTool(part.toolName);
          calls.push(part);
          break;
        case 'finish':
          finishReason = part.finishReason;
          usageReport = part.usage;
          break;
        case 'error':
          reset();
          throw part.error instanceof Error ? part.error : new Error('Model stream failed');
      }
    }
    signal?.throwIfAborted();
    const reason = finishReason?.unified;
    if (
      !reason ||
      reason === 'interrupted' ||
      (reason === 'tool-calls' && !calls.length) ||
      (reason === 'stop' && sawTool)
    ) {
      throw new Error('Incomplete model stream');
    }
  } catch (error) {
    reset();
    await cancelReader();
    throw error;
  } finally {
    if (cancellation) await cancellation;
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
  const counts = tokenCounts(usageReport?.inputTokens?.total, usageReport?.outputTokens?.total);
  if (unsupported) return { counts, response: undefined };
  if (textBytes > textLimit && finishReason?.unified === 'stop') return { counts, response: overflow };
  const content = [...calls, ...(text ? [{ type: 'text' as const, text }] : [])];
  const response = modelResponse(
    cmd,
    { content, finishReason } as Awaited<ReturnType<LanguageModelV4['doGenerate']>>,
    visible,
  );
  if (
    emitted &&
    (!response ||
      typeof response !== 'object' ||
      !('text' in response) ||
      typeof response.text !== 'string' ||
      !response.text.trim())
  ) {
    reset();
  }
  return { counts, response };
}

function modelResponse(cmd: Inference, result: Awaited<ReturnType<LanguageModelV4['doGenerate']>>, visible: Catalog) {
  const reason = result.finishReason?.unified;
  if (reason && reason !== 'stop' && !('generate' in cmd && reason === 'tool-calls')) return null;
  const { content } = result;
  if ('review' in cmd) {
    const parts = content.filter(part => part.type !== 'reasoning');
    const final = parts.pop();
    if (final?.type !== 'text') return null;
    const phase = final.providerMetadata?.openai?.phase;
    // Responses can report an incomplete message even when the adapter emits a stop.
    const body = result.response?.body;
    if (final.providerMetadata?.openai && body && typeof body === 'object') {
      if ('status' in body && body.status !== 'completed') return null;
      if (
        'output' in body &&
        Array.isArray(body.output) &&
        body.output.some(item => item?.type === 'message' && item.status != null && item.status !== 'completed')
      )
        return null;
    }
    if (phase == null) return parts.length ? null : final.text.trim();
    // OpenAI Responses can emit commentary before a verdict. Never choose between verdicts.
    if (phase !== 'final_answer' || reason !== 'stop') return null;
    for (const part of parts) {
      if (
        part.type !== 'text' ||
        part.providerMetadata?.openai?.phase !== 'commentary' ||
        Object.hasOwn(cmd.criteria, part.text.trim())
      )
        return null;
    }
    return final.text.trim();
  }
  const calls = content.filter(part => part.type === 'tool-call');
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
    args = JSON.parse(raw, finiteNumber);
  } catch {
    return null;
  }
  return visible.has(name) ? { calls: [{ name, args }] } : null;
}

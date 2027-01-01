import { loadTurn } from '#turn';
import { usage } from './usage.js';
import { modelNumber, jsonSchema, unchanged } from './schema.js';
import type { JSONSchema7 } from 'json-schema';
import type {
  LanguageModelV4Prompt,
  LanguageModelV4,
  LanguageModelV4FinishReason,
  LanguageModelV4GenerateResult,
  LanguageModelV4ToolCall,
  LanguageModelV4Usage,
  SharedV4ProviderMetadata,
} from '@ai-sdk/provider';
import type {
  Attachment,
  Entry,
  Inference,
  Catalog,
  ModelTool,
  ModelOptions,
  PluginChanges,
  ReadPair,
  StreamObserver,
} from './types.js';

function prompt(system: string, question: string, history: Entry[], changes?: PluginChanges) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }];
  function addRead({ call, result }: ReadPair, toolCallId: string, note?: string) {
    const ref = { toolCallId, toolName: call.name };
    // Some providers flatten both text and JSON results into one string.
    const output =
      note !== undefined
        ? { type: 'text' as const, value: JSON.stringify(result) + '\n' + note }
        : typeof result === 'string'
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
    if ('call' in entry) {
      const read = index++;
      const note = changes?.notes?.[read];
      const views = changes?.replacements;
      const shown = views && Object.hasOwn(views, read) ? { ...entry, result: structuredClone(views[read]!) } : entry;
      addRead(shown, 'read' + read, note);
    }
  }
  return { messages, user };
}

function jsonBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function tokenCounts(report?: LanguageModelV4Usage) {
  let invalid = false;
  function count(value: unknown) {
    if (value == null) return undefined;
    const tokens = usage(0, value);
    if (tokens === undefined) invalid = true;
    return tokens;
  }
  const inputTokens = count(report?.inputTokens?.total);
  const outputTokens = count(report?.outputTokens?.total);
  const total = count(report?.raw?.total_tokens ?? report?.raw?.totalTokenCount);
  const totalTokens = invalid ? undefined : loadTurn().reported_tokens(inputTokens, outputTokens, total);
  return { inputTokens, outputTokens, totalTokens, invalid };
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
    visible: Map<string, ModelTool>,
    { files, output, compact }: { files: readonly Attachment[]; output?: string; compact?: boolean },
  ) {
    if (cmd.screen) question = cmd.screen + question;
    const system = compact ? cmd.generate : (cmd.hintedGenerate ?? cmd.generate);
    let view = prompt(system, question, cmd.history);
    const outputs = new Map<string, string>();
    const options: Parameters<LanguageModelV4['doGenerate']>[0] = { prompt: view.messages };
    if (output) options.responseFormat = { type: 'json', name: 'answer', schema: JSON.parse(output) };
    const tools = [...visible].map(([name, tool]) => {
      let description = tool.description;
      if (tool.read && !compact) {
        const schema = JSON.stringify(tool.outputSchema());
        outputs.set(name, schema);
        description = loadTurn().describe(description, schema);
      }
      return {
        type: 'function' as const,
        name,
        description,
        inputSchema: jsonSchema(tool.inputSchema, 'input') as JSONSchema7,
      };
    });
    // Give providers a mutable copy of the same JSON used to diagnose a
    // rejected call. A custom schema can project different fields in toJSON.
    const offered = JSON.stringify(tools);
    options.tools = JSON.parse(offered);
    const provider = cmd.classify && router ? router : cmd.tier && tiers ? tiers[cmd.tier] : base;
    // Measure only the selected provider's payload. The host owns binary upload limits.
    const bytes = jsonBytes(options);
    let projection: { view: typeof view; size: number } | undefined;
    return {
      bytes,
      offered,
      outputs,
      select(changes: PluginChanges) {
        // The same catalog governs request, response decoding, dispatch and validation.
        if (changes.activeTools) {
          const selected = new Set(changes.activeTools);
          for (const name of visible.keys()) if (!selected.has(name)) visible.delete(name);
          options.tools = options.tools!.filter(tool => visible.has(tool.name));
          this.bytes = jsonBytes(options);
        }
        // Only a shorter view can help admission. Optional additions are checked later.
        if (changes.replacements) {
          const projected = prompt(system, question, cmd.history, { replacements: changes.replacements });
          const size = jsonBytes({ ...options, prompt: projected.messages });
          if (size < this.bytes) {
            view = projected;
            options.prompt = view.messages;
            this.bytes = size;
          } else projection = { view: projected, size };
        }
      },
      apply(changes: PluginChanges, fits: (bytes: number) => boolean) {
        const { context, notes } = changes;
        // Keep a fitting model view even if the optional hints are too large.
        if (projection && fits(projection.size)) {
          view = projection.view;
          options.prompt = view.messages;
          this.bytes = projection.size;
        }
        if (!context && !notes) return;
        const text = context ? 'Context:\n' + context + '\n\n' + question : question;
        const annotated = prompt(system, text, cmd.history, changes);
        const size = jsonBytes({ ...options, prompt: annotated.messages });
        if (fits(size)) {
          view = annotated;
          options.prompt = view.messages;
          this.bytes = size;
        }
      },
      inputSchema(name: string) {
        if (!visible.has(name)) return;
        const definitions: typeof tools = JSON.parse(offered);
        return definitions.find(tool => tool.name === name)?.inputSchema;
      },
      async send(signal?: AbortSignal, observer?: StreamObserver) {
        signal?.throwIfAborted();
        for (const { mediaType, data, filename } of files) {
          view.user.content.push({ type: 'file', mediaType, filename, data: { type: 'data', data: data.slice() } });
        }
        if (
          observer &&
          !cmd.compress &&
          !cmd.classify &&
          'doStream' in provider &&
          typeof provider.doStream === 'function'
        ) {
          const opened = await provider.doStream({
            ...options,
            // A text-only reply may also have an incomplete or conflicting final event.
            includeRawChunks: true,
            abortSignal: signal,
          });
          return consumeStream(opened, cmd, visible, files.length > 0, !!output, observer, signal);
        }
        const result = await provider.doGenerate({ ...options, abortSignal: signal });
        const counts = tokenCounts(result.usage);
        // Feature labels are free text. An unsupported request cannot prove the files were considered.
        const unsupported = files.length && result.warnings?.some(w => w.type === 'unsupported');
        return { counts, response: unsupported ? undefined : modelResponse(cmd, result, visible) };
      },
    };
  }
}

export function parseModelJson(text: string, valid = loadTurn().valid_model_json) {
  if (!valid(text)) throw new SyntaxError('Invalid model JSON');
  return JSON.parse(text, modelNumber);
}

function inconsistentFinish(
  reason: LanguageModelV4FinishReason['unified'] | undefined,
  calls: LanguageModelV4ToolCall[],
) {
  return (reason === 'tool-calls' && !calls.length) || (reason === 'stop' && calls.length > 0);
}

// V4 adapters can keep just the first candidate and the last finish reason.
// Check the evidence they expose without requiring provider-specific metadata.
function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function candidate(body: Record<string, unknown>, fragment?: (call: Record<string, unknown>) => boolean) {
  const block = fields(body.promptFeedback).blockReason;
  if (block && block !== 'BLOCK_REASON_UNSPECIFIED' && block !== 'BLOCKED_REASON_UNSPECIFIED') return null;
  const choices = body.choices ?? body.candidates;
  if (!Array.isArray(choices)) return;
  const [choice] = choices;
  if (choices.length > 1 || (choice?.index != null && choice.index !== 0)) return null;
  // Chat can drop a legacy call and leave a text answer or map its finish to tool-calls.
  if (
    choice?.finish_reason === 'function_call' ||
    choice?.message?.function_call != null ||
    choice?.delta?.function_call != null
  )
    return null;
  const parts = choice?.content?.parts;
  // Only the streaming adapter assembles partial arguments. It ignores simultaneous full arguments.
  if (Array.isArray(parts)) {
    for (const part of parts) {
      const call = part?.functionCall;
      if (!call) continue;
      if (part.thought) return null;
      if (call.name == null || call.willContinue || call.partialArgs != null) {
        if (call.args != null || !fragment?.(call)) return null;
      }
    }
  }
  return choice;
}

function refusal(item: unknown) {
  const { content } = fields(item);
  return Array.isArray(content) && content.some(part => part?.type === 'refusal');
}

// The Responses adapter uses the deployment's namespace for both messages and calls.
function responsesMetadata(metadata?: SharedV4ProviderMetadata) {
  return metadata?.openai ?? metadata?.azure;
}

// Compare only the visible answer, using the same text that will enter history.
function matchesText(items: unknown[], text: string | undefined) {
  if (text === undefined) return true;
  let offset = 0;
  for (const item of items) {
    const { type, phase, content } = fields(item);
    if (type !== 'message' || phase === 'commentary') continue;
    if (!Array.isArray(content)) return false;
    for (const part of content) {
      if (part?.type !== 'output_text' || typeof part.text !== 'string' || !text.startsWith(part.text, offset))
        return false;
      offset += part.text.length;
    }
  }
  return offset === text.length;
}

// Responses can repeat a different function call or omit it from the final output.
function matchesOutput(
  body: Record<string, unknown>,
  calls: LanguageModelV4ToolCall[],
  reason?: LanguageModelV4FinishReason['unified'],
) {
  // Preserve the turn's correction path when both reports agree on the output limit.
  const limited =
    reason === 'length' &&
    body.status === 'incomplete' &&
    fields(body.incomplete_details).reason === 'max_output_tokens';
  if (body.error != null) return false;
  if (!limited && (body.incomplete_details != null || (body.status != null && body.status !== 'completed')))
    return false;
  if (!Array.isArray(body.output)) return true;
  for (const item of body.output) {
    if (item?.type !== 'message' && item?.type !== 'function_call') continue;
    if (item.status != null && item.status !== 'completed' && !(limited && item.status === 'incomplete')) return false;
    if (calls.length && refusal(item)) return false;
  }
  const items = body.output.filter(item => item?.type === 'function_call');
  return (
    items.length === calls.length &&
    items.every((item, i) => {
      const call = calls[i];
      const itemId = responsesMetadata(call.providerMetadata)?.itemId;
      return (
        item.name === call.toolName &&
        item.call_id === call.toolCallId &&
        (item.id == null || itemId == null || item.id === itemId) &&
        typeof item.arguments === 'string' &&
        matchingInput(item.arguments, call.input)
      );
    })
  );
}

function streamEvidence(
  limit: number,
  inputs: Map<string, { raw?: string }>,
  streamedText: (id?: string) => string | undefined,
) {
  let finished = false;
  let conflictsWithCall = false;
  let messageStarted = false;
  let partStart = 0;
  let partDone = false;
  let responseId: string | undefined;
  const ids = new Map<number, string | undefined>();
  const messageIds = new Map<number, string>();
  const blocks = new Map<number, boolean>();
  const items = new Map<
    number,
    {
      id?: string;
      name?: string;
      callId?: string;
      args?: string;
      initial?: string;
      snapshot?: string;
      started?: boolean;
    }
  >();
  let googleCall: { id?: string; openString?: string } | undefined;
  const argumentPaths = new Map<string, 'value' | 'marker'>();
  function stable(previous: string | undefined, next: unknown) {
    if (next == null || previous === next) return previous;
    if (previous != null || typeof next !== 'string') throw new Error('Incomplete model stream');
    limit -= next.length;
    if (limit < 0) throw new Error('Incomplete model stream');
    return next;
  }

  // Gemini continuations belong to the open named call, even when their ID is omitted.
  function fragment(call: Record<string, unknown>) {
    if (call.name != null) {
      if (googleCall) return false;
      googleCall = {};
    }
    if (!googleCall) return false;
    googleCall.id = stable(googleCall.id, call.id);
    let more = !!call.willContinue;
    for (const arg of Array.isArray(call.partialArgs) ? call.partialArgs : []) {
      // A fragment carries one value or just marks a container boundary.
      if (!arg || typeof arg.jsonPath !== 'string') return false;
      // The adapter accepts both dotted and bracketed array indexes, even across string fragments.
      const path = arg.jsonPath.replace(/\[(\d+)\]/g, '.$1');
      const values =
        [arg.stringValue, arg.numberValue, arg.boolValue].filter(value => value != null).length +
        Number('nullValue' in arg);
      if (values > 1) return false;
      // A string can also end with a value-less fragment for the same path.
      if (googleCall.openString != null) {
        if (path !== googleCall.openString || (values && arg.stringValue == null)) return false;
        if (!arg.willContinue) googleCall.openString = undefined;
      } else if (values || !arg.willContinue) {
        limit -= path.length + 1;
        if (limit < 0 || (values && argumentPaths.has(path))) return false;
        if (!argumentPaths.has(path)) argumentPaths.set(path, values ? 'value' : 'marker');
        if (arg.stringValue != null && arg.willContinue) googleCall.openString = path;
      }
      more ||= !!arg.willContinue;
    }
    if (!more) {
      if (googleCall.openString != null) return false;
      googleCall = undefined;
    }
    return true;
  }

  function failed(status: unknown) {
    return status === 'failed' || status === 'incomplete' || status === 'cancelled';
  }

  // The Responses adapter keeps using the opening ID when later wire IDs change.
  function messageText(index: unknown, id: string) {
    return streamedText(typeof index === 'number' ? (messageIds.get(index) ?? id) : id);
  }

  function checkItem(index: unknown, item: Record<string, unknown>, event?: Record<string, unknown>) {
    if (item.type === 'message') {
      conflictsWithCall ||= refusal(item);
      if (event?.type === 'response.output_item.added' && typeof index === 'number' && typeof item.id === 'string') {
        if (messageIds.has(index) || messageIds.size >= limit) throw new Error('Incomplete model stream');
        messageIds.set(index, item.id);
      }
      if (event?.type === 'response.output_item.done') {
        if (item.status != null && item.status !== 'completed') throw new Error('Incomplete model stream');
        if (
          item.phase !== 'commentary' &&
          item.content != null &&
          typeof item.id === 'string' &&
          !matchesText([item], messageText(index, item.id))
        )
          throw new Error('Incomplete model stream');
        if (typeof index === 'number') messageIds.delete(index);
      }
    }
    if (item.type != null && item.type !== 'function_call') return;
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)
      throw new Error('Incomplete model stream');
    const pending = items.get(index) ?? {};
    // Starting an item here would discard any earlier fragments for that index.
    if ((event?.type === 'response.output_item.added' && pending.started) || failed(item.status))
      throw new Error('Incomplete model stream');
    pending.id = stable(pending.id, item.id ?? event?.item_id);
    pending.name = stable(pending.name, item.name ?? event?.name);
    pending.callId = stable(pending.callId, item.call_id);
    if (event?.type === 'response.output_item.done') {
      const complete = item.arguments;
      if (
        (item.status != null && item.status !== 'completed') ||
        typeof complete !== 'string' ||
        (pending.snapshot != null && !matchingInput(pending.snapshot, complete)) ||
        (pending.args != null && !matchingInput(pending.args, complete))
      )
        throw new Error('Incomplete model stream');
      // The Responses adapter streams only deltas. An initial value can prefix or repeat the final input.
      if (pending.initial) {
        const input = typeof item.call_id === 'string' ? inputs.get(item.call_id) : undefined;
        if (input?.raw != null && !matchingInput(input.raw, complete)) input.raw = pending.initial + input.raw;
        else if (!complete.startsWith(pending.initial) && !matchingInput(pending.initial, complete))
          throw new Error('Incomplete model stream');
      }
      items.delete(index);
      return;
    }
    if (event) {
      if (pending.args != null) throw new Error('Incomplete model stream');
      pending.started = true;
      pending.initial = stable(pending.initial, item.arguments);
      pending.args = stable(undefined, event.arguments);
    } else if (item.arguments) pending.snapshot = stable(pending.snapshot, item.arguments);
    items.set(index, pending);
    if (items.size > limit) throw new Error('Incomplete model stream');
  }

  function check(raw: unknown, calls: LanguageModelV4ToolCall[]) {
    const body = fields(raw);
    if (typeof body.type === 'string' && body.type.startsWith('response.')) {
      if (finished) throw new Error('Incomplete model stream');
      const response = fields(body.response);
      responseId = stable(responseId, response.id);
      if (
        body.type === 'response.completed' ||
        body.type === 'response.incomplete' ||
        body.type === 'response.failed'
      ) {
        finished = true;
        if (
          body.type !== 'response.completed' ||
          !matchesOutput(response, calls) ||
          (Array.isArray(response.output) && !matchesText(response.output, streamedText()))
        )
          throw new Error('Incomplete model stream');
        return;
      }
      if (failed(response.status)) throw new Error('Incomplete model stream');
      if (Array.isArray(response.output)) response.output.forEach((item, index) => checkItem(index, fields(item)));
      if (body.type.startsWith('response.refusal.') || fields(body.part).type === 'refusal') conflictsWithCall = true;
      if (body.type === 'response.output_item.added') {
        partStart = 0;
        partDone = false;
      }
      if (typeof body.item_id === 'string') {
        // Both done events describe the same part. The next delta can start a part without an added event.
        if (body.type === 'response.content_part.added' || (partDone && body.type === 'response.output_text.delta')) {
          partStart = messageText(body.output_index, body.item_id)?.length ?? 0;
          partDone = false;
        }
        if (body.type === 'response.output_text.done' || body.type === 'response.content_part.done') {
          partDone = true;
          const part = body.type === 'response.output_text.done' ? body : fields(body.part);
          const text = messageText(body.output_index, body.item_id);
          if (text !== undefined && part.text != null && text.slice(partStart) !== part.text)
            throw new Error('Incomplete model stream');
        }
      }
      if (body.type.startsWith('response.output_item.') || body.type.startsWith('response.function_call_arguments.')) {
        checkItem(body.output_index, fields(body.item), body);
      }
      return;
    }
    // Anthropic ignores a repeated start with the same ID, even when the content differs.
    if (body.type === 'message_start') {
      if (finished || messageStarted) throw new Error('Incomplete model stream');
      messageStarted = true;
    }
    // Anthropic drops argument fragments outside their open content block.
    if (
      body.type === 'content_block_start' ||
      body.type === 'content_block_delta' ||
      body.type === 'content_block_stop'
    ) {
      const index = body.index;
      if (finished || typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)
        throw new Error('Incomplete model stream');
      if (body.type === 'content_block_start') {
        if (blocks.has(index) || blocks.size >= limit) throw new Error('Incomplete model stream');
        const type = fields(body.content_block).type;
        blocks.set(index, type === 'tool_use' || type === 'server_tool_use' || type === 'mcp_tool_use');
      } else if (!blocks.has(index)) throw new Error('Incomplete model stream');
      else if (body.type === 'content_block_stop') blocks.delete(index);
      else if (fields(body.delta).type === 'input_json_delta' && !blocks.get(index))
        throw new Error('Incomplete model stream');
      return;
    }
    // A resumed message may already contain the complete call and its stop reason.
    if (
      body.type === 'message_stop' ||
      (body.type === 'message_start' && fields(body.message).stop_reason != null) ||
      (body.type === 'message_delta' && fields(body.delta).stop_reason != null)
    ) {
      if (blocks.size || (finished && body.type !== 'message_stop')) throw new Error('Incomplete model stream');
      finished = true;
      return;
    }
    const choice = candidate(body, fragment);
    if (choice === undefined) return; // Other formats and usage-only chunks.
    if (choice === null || finished) throw new Error('Incomplete model stream');
    responseId = stable(responseId, body.id ?? body.responseId);
    // The Google SDK can resume a response in a new request after CONTINUATION.
    if (choice.finishReason === 'CONTINUATION') responseId = undefined;
    else finished = (choice.finish_reason ?? choice.finishReason) != null;
    if (choice.delta?.refusal) conflictsWithCall = true;
    const parts = choice.delta?.tool_calls;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        const index = part?.index ?? 0;
        if (!Number.isSafeInteger(index) || index < 0) throw new Error('Incomplete model stream');
        ids.set(index, stable(ids.get(index), part?.id));
        if (ids.size > limit) throw new Error('Incomplete model stream');
      }
    }
  }

  // The Gemini adapter may drop sparse entries. Check even a container with no scalar leaves.
  function assembled(value: unknown, path: string): boolean {
    if (value === null || typeof value !== 'object') return argumentPaths.delete(path);
    // A bare path can close a container or create an empty object.
    if (argumentPaths.get(path) === 'marker') argumentPaths.delete(path);
    argumentPaths.delete(path + (Array.isArray(value) ? '[]' : '{}'));
    return Object.entries(value).every(([key, child]) => assembled(child, path + '.' + key));
  }

  function complete(calls: LanguageModelV4ToolCall[]) {
    // The V4 finish also closes raw output. Usage-only chunks remain valid.
    finished = true;
    if (conflictsWithCall && calls.length) return false;
    // Some adapters join fragments at distinct indices into the only unfinished call.
    if (googleCall || items.size || blocks.size || ids.size > calls.length) return false;
    if (!argumentPaths.size) return true;
    // Argument paths do not identify their call, so parallel fragments cannot be checked.
    if (calls.length !== 1) return false;
    try {
      return assembled(JSON.parse(calls[0].input), '$') && !argumentPaths.size;
    } catch {
      return false;
    }
  }
  return { check, complete };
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
  const sawTool = () => inputs.size > 0 || calls.length > 0;
  let textStart = 0;
  const evidence = streamEvidence(textLimit, inputs, id => {
    if (sawTool() || textBytes > textLimit) return;
    if (id === undefined) return text;
    const pending = deferred.get(id);
    return pending === null ? undefined : (pending ?? text.slice(textStart));
  });
  function bytes(value: string) {
    return value.length > textLimit ? value.length : encoder.encode(value).length;
  }

  let finishReason: LanguageModelV4FinishReason | undefined;
  let usageReport: LanguageModelV4Usage | undefined;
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
        evidence.check(part.rawValue, calls);
        continue;
      }
      if (part.type === 'ping' || part.type === 'response-metadata') continue;
      if (finishReason) throw new Error('Incomplete model stream');
      // Charge each call once, whether it arrives whole or in fragments.
      if (part.type === 'tool-input-start') inputBytes += Math.max(1, bytes(part.id) + bytes(part.toolName));
      if (part.type === 'tool-input-delta') inputBytes += bytes(part.delta);
      if (part.type === 'tool-call') {
        const input = inputs.get(part.toolCallId);
        if (!input) inputBytes += Math.max(1, bytes(part.toolCallId) + bytes(part.toolName));
        if (part.input !== input?.raw) inputBytes += Math.max(0, bytes(part.input) - bytes(input?.raw ?? ''));
      }
      if (inputBytes > textLimit) {
        observer.onReset?.();
        await cancelReader();
        return { counts: undefined, response: unsupported ? undefined : overflow };
      }
      if ((part.type === 'tool-input-start' || part.type === 'tool-call') && !sawTool()) {
        observer.onReset?.();
        observer.onTool?.(visible.has(part.toolName) ? part.toolName : undefined);
      }
      switch (part.type) {
        case 'stream-start':
          unsupported ||= hasFiles && !!part.warnings?.some(w => w.type === 'unsupported');
          break;
        case 'text-start': {
          textStart = text.length;
          const metadata = responsesMetadata(part.providerMetadata);
          if (metadata?.phase === 'commentary') deferred.set(part.id, null);
          else if (metadata?.itemId && metadata.phase == null) deferred.set(part.id, '');
          break;
        }
        case 'text-end':
        case 'text-delta': {
          const pending = deferred.get(part.id);
          if (part.type === 'text-end') {
            deferred.delete(part.id);
            if (responsesMetadata(part.providerMetadata)?.phase === 'commentary') break;
          } else if (pending !== undefined) {
            if (pending !== null && (structured || pending.length <= textLimit))
              deferred.set(part.id, pending + part.delta);
            break;
          }
          const delta = part.type === 'text-end' ? pending : part.delta;
          if (!delta || sawTool() || textBytes > textLimit) break;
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
          calls.push(part);
          break;
        }
        case 'finish': {
          usageReport = part.usage;
          const reason = part.finishReason?.unified;
          if (
            !reason ||
            deferred.size ||
            inputs.size ||
            !evidence.complete(calls) ||
            reason === 'interrupted' ||
            inconsistentFinish(reason, calls)
          ) {
            throw new Error('Incomplete model stream');
          }
          finishReason = part.finishReason;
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
    if (usageReport && error instanceof Error) return { counts: tokenCounts(usageReport), response: error };
    throw error;
  } finally {
    if (cancellation) await cancellation;
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
  const counts = tokenCounts(usageReport);
  if (unsupported) return { counts, response: undefined };
  if (textBytes > textLimit && finishReason.unified === 'stop') return { counts, response: overflow };
  const content = [...calls, ...(text ? [{ type: 'text' as const, text }] : [])];
  return { counts, response: modelResponse(cmd, { content, finishReason }, visible) };
}

function modelResponse(
  cmd: Inference,
  result: Pick<LanguageModelV4GenerateResult, 'content' | 'finishReason' | 'response'>,
  visible: Catalog,
) {
  const reason = result.finishReason?.unified;
  if (reason === 'error' || reason === 'interrupted') return undefined;
  const { content } = result;
  const calls = content.filter(part => part.type === 'tool-call');
  const body = fields(result.response?.body);
  const choice = candidate(body);
  if (
    choice === null ||
    choice?.finish_reason === null ||
    (Array.isArray(body.output) && !matchesOutput(body, calls, reason)) ||
    (calls.length && choice?.message?.refusal) ||
    inconsistentFinish(reason, calls)
  ) {
    if (cmd.compress || cmd.classify) return null;
    return new Error('Incomplete model response');
  }
  if (reason && reason !== 'stop' && reason !== 'tool-calls') return null;
  if (!calls.length)
    return {
      text: content
        .filter(part => part.type === 'text')
        .filter(part => responsesMetadata(part.providerMetadata)?.phase !== 'commentary')
        .map(part => part.text)
        .join(''),
    };
  if (cmd.answerOnly || calls.some(call => call.providerExecuted || !visible.has(call.toolName))) return null;
  try {
    return { calls: calls.map(({ toolName: name, input }) => ({ name, args: parseModelJson(input) })) };
  } catch {
    return null;
  }
}

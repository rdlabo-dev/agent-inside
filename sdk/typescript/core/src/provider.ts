import { loadTurn } from '#turn';
import { usage } from './usage.js';
import { prepareDecision } from './decisions.js';
import type { z } from 'zod';
import type { JSONSchema7 } from 'json-schema';
import type { LanguageModelV4Prompt, LanguageModelV4 } from '@ai-sdk/provider';
import type { ModelTool, Attachment, Entry, Inference, Catalog, Model, Reviewer } from './types.js';

function prompt(system: string, question: string, history: Entry[]) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }];
  for (const entry of history) {
    if (!('user' in entry)) break;
    const { user, assistant } = entry;
    messages.push(
      { role: 'user', content: [{ type: 'text', text: user }] },
      { role: 'assistant', content: [{ type: 'text', text: assistant }] },
    );
  }
  const user: Extract<LanguageModelV4Prompt[number], { role: 'user' }> = {
    role: 'user',
    content: [{ type: 'text', text: question }],
  };
  messages.push(user);
  let index = 0;
  for (const entry of history) {
    if (!('call' in entry)) continue;
    const { call, result } = entry;
    const ref = { toolCallId: 'read' + index++, toolName: call.name };
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: call.args }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: result } }] },
    );
  }
  return { messages, user };
}

function jsonBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function inputSchema(tool: ModelTool) {
  return tool.inputSchema.toJSONSchema({ target: 'draft-7', io: 'input' }) as JSONSchema7;
}

function reviewDescription(visible: Catalog, name: string, fields?: string[]) {
  const tool = visible.get(name)!;
  const reads = tool.read ? [...visible].filter(([, entry]) => entry.read) : [];
  const facts = {
    fields,
    input: inputSchema(tool),
    reads: reads.length > 1 ? reads.map(([id, entry]) => [id, inputSchema(entry), entry.outputSchema()]) : [],
  };
  return tool.description + loadTurn().review_context(JSON.stringify(facts));
}

export function connect(model: Model, reviewer: Reviewer = model.reviewer ?? model) {
  return function prepare(
    cmd: Inference,
    question: string,
    visible: Catalog,
    { files, output }: { files: readonly Attachment[]; output?: z.ZodObject },
  ) {
    if (files.length && !loadTurn().accepts_files(!('doGenerate' in reviewer), visible.size > 0, 'review' in cmd))
      return null;
    if (cmd.screen) question = cmd.screen + question;
    const { messages, user } = prompt('review' in cmd ? cmd.review : cmd.generate, question, cmd.history);
    const options: Parameters<LanguageModelV4['doGenerate']>[0] = { prompt: messages };
    if ('review' in cmd) {
      const proposal =
        'name' in cmd.proposal
          ? { proposal: cmd.proposal, description: reviewDescription(visible, cmd.proposal.name, cmd.fields) }
          : cmd.proposal;
      messages.push({ role: 'user', content: [{ type: 'text', text: JSON.stringify(proposal) }] });
    } else {
      if (output) {
        options.responseFormat = {
          type: 'json',
          name: 'answer',
          schema: output.toJSONSchema({ target: 'draft-7', io: 'input' }) as JSONSchema7,
        };
      }
      options.tools = cmd.answerOnly
        ? []
        : [...visible].map(([name, tool]) => ({
            type: 'function',
            name,
            description: loadTurn().describe(tool.description, JSON.stringify(tool.outputSchema())),
            inputSchema: inputSchema(tool),
          }));
    }
    // Measure only the selected provider's payload. The host owns binary upload limits.
    const provider = 'review' in cmd ? reviewer : model;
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
          return { response: result?.choice ?? null, tokens: result?.tokens };
        },
      };
    }
    const bytes = jsonBytes(options);
    for (const { mediaType, data, filename } of files) {
      user.content.push({ type: 'file', mediaType, filename, data: { type: 'data', data: data.slice() } });
    }
    return {
      bytes,
      async send(signal?: AbortSignal) {
        const result = await provider.doGenerate({ ...options, abortSignal: signal });
        const tokens = usage(result.usage?.inputTokens?.total, result.usage?.outputTokens?.total);
        // Feature labels are free text. An unsupported request cannot prove the files were considered.
        const unsupported = files.length && result.warnings?.some(w => w.type === 'unsupported');
        return { tokens, response: unsupported ? undefined : modelResponse(cmd, result, visible) };
      },
    };
  };
}

// Zod clones composite inputs. Compare their JSON structure without serializing transformed values.
function unchanged(raw: unknown, parsed: unknown): boolean {
  if (Object.is(raw, parsed)) return true;
  if (!raw || !parsed || typeof raw !== 'object' || typeof parsed !== 'object') return false;
  if (Array.isArray(raw) !== Array.isArray(parsed) || Object.getPrototypeOf(raw) !== Object.getPrototypeOf(parsed))
    return false;
  return (
    Object.keys(raw).length === Object.keys(parsed).length &&
    Object.entries(raw).every(
      ([key, value]) => Object.hasOwn(parsed, key) && unchanged(value, (parsed as Record<string, unknown>)[key]),
    )
  );
}

function modelResponse(cmd: Inference, result: Awaited<ReturnType<LanguageModelV4['doGenerate']>>, visible: Catalog) {
  const reason = result.finishReason?.unified;
  if (reason && reason !== 'stop' && !('generate' in cmd && reason === 'tool-calls')) return null;
  const { content } = result;
  if ('review' in cmd) {
    const verdict = content.filter(part => part.type !== 'reasoning');
    return verdict.length === 1 && verdict[0].type === 'text' ? verdict[0].text.trim() : null;
  }
  const calls = content.filter(part => part.type === 'tool-call');
  if (!calls.length)
    return {
      text: content
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join(''),
    };
  if (cmd.answerOnly || calls.length !== 1 || calls[0].providerExecuted) return null;
  const { toolName: name, input: raw } = calls[0];
  let args: unknown;
  try {
    args = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = visible.get(name)?.inputSchema.safeParse(args);
  if (!parsed?.success) return null;
  const fields = Object.entries(args as Record<string, unknown>)
    .filter(([key, value]) => unchanged(value, parsed.data[key]))
    .map(([key]) => key);
  return { calls: [{ name, args }], fields };
}

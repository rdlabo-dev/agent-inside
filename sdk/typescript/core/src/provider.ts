import type { z } from 'zod';
import type { JSONSchema7 } from 'json-schema';
import type { LanguageModelV4, LanguageModelV4Prompt, JSONValue } from '@ai-sdk/provider';
import { handlers, type Read, type Action } from './tool.js';

export type Call = { name: string; args: Record<string, JSONValue> };
export type Image = { mediaType: string; data: Uint8Array };
type Entry = { call: Call; result: JSONValue };
export type Inference = (
  | { generate: string; history: Entry[] }
  | { review: string; history: Entry[]; call: Call }
  | { review: string; history: Entry[]; answer: string }
) & { screen?: string; prior?: [string, string][] };
type Catalog<C extends object> = ReadonlyMap<string, Read<C> | Action<C>>;

function prompt(system: string, question: string, history: Entry[], prior: [string, string][] = []) {
  const messages: LanguageModelV4Prompt = [{ role: 'system', content: system }];
  for (const [user, assistant] of prior) {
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
  for (const [index, { call, result }] of history.entries()) {
    const ref = { toolCallId: 'read' + index, toolName: call.name };
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: call.args }] },
      { role: 'tool', content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: result } }] },
    );
  }
  return { messages, user };
}

export function modelRequest<C extends object>(
  cmd: Inference,
  question: string,
  visible: Catalog<C>,
  actions: ReadonlyMap<string, Action<C>>,
  images: readonly Image[],
  output?: z.ZodObject,
) {
  const describe = (name: string, tool: Read<C> | Action<C>) => {
    if (handlers in tool)
      return actions.has(name)
        ? 'Request a change requiring approval: ' + tool.description
        : 'Estimate only, without changing anything: ' +
            tool.description +
            '; returns summary, changes and optional warnings';
    return tool.description;
  };

  if (cmd.screen) question = cmd.screen + '\nUser request: ' + question;
  const { messages, user } = prompt('review' in cmd ? cmd.review : cmd.generate, question, cmd.history, cmd.prior);
  const options: Parameters<LanguageModelV4['doGenerate']>[0] = { prompt: messages };
  if ('review' in cmd) {
    const proposal =
      'call' in cmd
        ? { proposal: cmd.call, description: describe(cmd.call.name, visible.get(cmd.call.name)!) }
        : { answer: cmd.answer };
    messages.push({ role: 'user', content: [{ type: 'text', text: JSON.stringify(proposal) }] });
  } else {
    if (output) {
      options.responseFormat = {
        type: 'json',
        name: 'answer',
        schema: output.toJSONSchema({ target: 'draft-7', io: 'input' }) as JSONSchema7,
      };
    }
    options.tools = [...visible].map(([name, tool]) => ({
      type: 'function',
      name,
      description:
        describe(name, tool) +
        (handlers in tool && !actions.has(name) ? '' : '\nOutput: ' + JSON.stringify(tool.outputSchema.toJSONSchema())),
      inputSchema: tool.inputSchema.toJSONSchema({ target: 'draft-7', io: 'input' }) as JSONSchema7,
    }));
  }
  // Rust budgets binary attachments separately from the serialized text request.
  const bytes = new TextEncoder().encode(JSON.stringify(options)).length;
  for (const { mediaType, data } of images) {
    user.content.push({ type: 'file', mediaType, data: { type: 'data', data: data.slice() } });
  }
  return { options, bytes };
}

export function modelResponse<C extends object>(
  cmd: Inference,
  result: Awaited<ReturnType<LanguageModelV4['doGenerate']>>,
  visible: Catalog<C>,
) {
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
  if (calls.length !== 1 || calls[0].providerExecuted) return null;
  const { toolName: name, input: raw } = calls[0];
  let args: unknown;
  try {
    args = JSON.parse(raw);
  } catch {
    return null;
  }
  return visible.get(name)?.inputSchema.safeParse(args).success ? { calls: [{ name, args }] } : null;
}

// Test adapter at the real SDK's custom-model boundary. Each fixture has a
// fresh, read-only turn with no screen, attachments, or prior dialogue.
import { isDeepStrictEqual as same } from 'node:util';
import { install } from '@agent-inside/plugins';

function schema(tool) {
  const marker = '\nOutput: ';
  const start = tool?.description.lastIndexOf(marker) ?? -1;
  if (start < 0) return;
  const definition = JSON.parse(tool.description.slice(start + marker.length));
  if (definition.type === 'object') return definition;
}

export function attach(request, proposals, calculate) {
  if (!proposals.length) return request;
  try {
    const { prompt, tools } = request;
    const [system, user] = prompt;
    if (
      system.role !== 'system' ||
      user.role !== 'user' ||
      user.content.length !== 1 ||
      user.content[0].type !== 'text' ||
      prompt.length !== 2 + 2 * proposals.length
    )
      return request;
    const reads = [];
    for (const [i, { name, args, offered }] of proposals.entries()) {
      const previous = prompt[2 + i * 2];
      const result = prompt[3 + i * 2];
      const [call] = previous.content;
      const [reply] = result.content;
      if (
        previous.role !== 'assistant' ||
        result.role !== 'tool' ||
        previous.content.length !== 1 ||
        result.content.length !== 1 ||
        call.type !== 'tool-call' ||
        reply.type !== 'tool-result' ||
        call.toolCallId !== 'read' + i ||
        call.toolCallId !== reply.toolCallId ||
        name !== call.toolName ||
        name !== reply.toolName ||
        !same(args, call.input) ||
        reply.output.type !== 'json'
      )
        return request;
      const definition = schema(offered);
      const visible = tools.filter(t => t.name === name);
      if (!definition || visible.length !== 1 || !same(definition, schema(visible[0]))) return request;
      reads.push({ name, properties: definition.properties, value: reply.output.value });
    }
    const notes = calculate({ question: user.content[0].text, reads });
    if (!notes || notes.length !== reads.length) return request;
    const view = { ...request, prompt: structuredClone(prompt) };
    for (const [i, calculation] of notes.entries()) {
      const reply = view.prompt[3 + i * 2].content[0];
      reply.output = {
        type: 'text',
        value: JSON.stringify(reply.output.value) + '\n' + JSON.stringify({ calculation }),
      };
    }
    return Buffer.byteLength(JSON.stringify(view)) <= 65536 ? view : request;
  } catch {
    return request;
  }
}

// One instance per fresh, read-only turn. A proposal cannot supply any
// measured values. It must be matched to the SDK's subsequent tool result.
export function forTurn(model, ids) {
  const calculate = install(ids);
  if (!ids.length) return model;
  const proposed = [];
  let disabled = false;
  return {
    async doGenerate(request) {
      if (disabled) return model.doGenerate(request);
      const tools = structuredClone(request.tools ?? []);
      const response = await model.doGenerate(attach(request, proposed, calculate));
      try {
        for (const call of response.content) {
          if (call.type !== 'tool-call') continue;
          const offered = tools.filter(t => t.name === call.toolName);
          if (offered.length !== 1 || !schema(offered[0])) {
            disabled = true;
            break;
          }
          proposed.push({ name: call.toolName, args: JSON.parse(call.input), offered: offered[0] });
        }
      } catch {
        disabled = true;
      }
      return response;
    },
  };
}

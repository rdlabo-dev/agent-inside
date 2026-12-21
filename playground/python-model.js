import { limits } from './run.js';

export async function infer(model, input) {
  const { question, system, history, tools, proposal, description } = JSON.parse(input);
  const prompt = [{ role: 'system', content: system }];
  const say = (role, text) => prompt.push({ role, content: [{ type: 'text', text }] });
  for (const row of history)
    if (row.user !== undefined) {
      say('user', row.user);
      say('assistant', row.assistant);
    }
  say('user', question);
  for (const [i, row] of history.entries())
    if (row.call) {
      const ref = { toolCallId: 'read' + i, toolName: row.call.name };
      prompt.push(
        { role: 'assistant', content: [{ type: 'tool-call', ...ref, input: row.call.args }] },
        {
          role: 'tool',
          content: [{ type: 'tool-result', ...ref, output: { type: 'json', value: row.result } }],
        },
      );
    }
  if (proposal) say('user', JSON.stringify({ proposal, description }));
  const result = await model.doGenerate({
    prompt,
    abortSignal: AbortSignal.timeout(limits.timeoutMs),
    maxOutputTokens: limits.maxOutputTokens,
    tools: tools?.map(({ name, inputSchema, description, outputSchema }) => ({
      type: 'function',
      name,
      inputSchema,
      description: description + '\nOutput: ' + JSON.stringify(outputSchema),
    })),
  });
  const parts = result.content.filter(p => p.type !== 'reasoning');
  const calls = parts
    .filter(p => p.type === 'tool-call')
    .map(p => ({ name: p.toolName, args: JSON.parse(p.input) }));
  const text = parts
    .filter(p => p.type === 'text')
    .map(p => p.text)
    .join('');
  const value = proposal
    ? parts.length === 1 && !calls.length
      ? text.trim()
      : null
    : calls.length
      ? { calls }
      : { text };
  return JSON.stringify({ value, tokens: result.usage.inputTokens.total + result.usage.outputTokens.total });
}

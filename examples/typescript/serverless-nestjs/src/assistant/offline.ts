import type { LanguageModelV4, LanguageModelV4Prompt } from '@ai-sdk/provider';
import { z } from 'zod';

export const stock = z.object({ sku: z.string(), count: z.int().nonnegative() });

// Resolve "again" from user messages and always look up fresh stock.
function requestedSku(prompt: LanguageModelV4Prompt) {
  for (const message of prompt.toReversed()) {
    if (message.role !== 'user') continue;
    const { text } = z.object({ text: z.string() }).parse(message.content[0]);
    if (text !== 'again') return text;
  }
}

export const model: Pick<LanguageModelV4, 'doGenerate'> = {
  async doGenerate({ prompt, tools }) {
    const last = prompt.at(-1);
    const part = last?.content[0];
    let content;
    if (!tools) {
      // Scripted review of the demo's only operation, a read-only lookup.
      content = { type: 'text' as const, text: 'accept' };
    } else if (last?.role === 'tool') {
      const { sku, count } = z.object({ output: z.object({ value: stock }) }).parse(part).output.value;
      content = { type: 'text' as const, text: sku + ': ' + count + ' bottles' };
    } else {
      const sku = requestedSku(prompt);
      content = sku
        ? {
            type: 'tool-call' as const,
            toolCallId: crypto.randomUUID(),
            toolName: 'stock',
            input: JSON.stringify({ sku }),
          }
        : { type: 'text' as const, text: 'Which SKU?' };
    }
    return {
      content: [content],
      finishReason: { unified: content.type === 'text' ? 'stop' : 'tool-calls', raw: undefined },
      usage: {
        inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: undefined, text: undefined, reasoning: undefined },
      },
      warnings: [],
    };
  },
};

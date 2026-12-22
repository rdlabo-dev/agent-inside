import type { LanguageModelV4 } from '@ai-sdk/provider';
import { z } from 'zod';

export const stock = z.object({ sku: z.string(), count: z.int().nonnegative() });

// The demo accepts a literal SKU. Only the inventory service knows the count.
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
      const sku = z.object({ text: z.string() }).parse(part).text;
      content = {
        type: 'tool-call' as const,
        toolCallId: crypto.randomUUID(),
        toolName: 'stock',
        input: JSON.stringify({ sku }),
      };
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

// Node 24 runs this example without installing the SDK. It calls the real plugin with one mock read.
import { packingNote } from './packing.ts';
import { shopRequest } from './shop.ts';

const question = process.argv[2] ?? 'A、箱に詰めたら何ケース分？';
for (const [screen, box, shippingCase] of [
  ['売場', 6, 6],
  ['配送', 6, 12],
  ['未選択', 6, null],
] as const) {
  const plugin = packingNote(text => shopRequest(text, box, shippingCase));
  const result = plugin.hooks.beforeGenerate?.({
    question,
    step: 1,
    tools: [],
    answerOnly: true,
    getReads: () => [
      {
        tool: { name: 'stock', description: 'Stock in bottles', inputSchema: {} },
        args: { sku: 'A' },
        result: { bottles: 25, confirmed: true },
      },
    ],
  });
  console.log(screen, result?.notes?.[0]?.text ?? '補足なし');
}

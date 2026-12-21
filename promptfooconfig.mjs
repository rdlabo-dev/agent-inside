import { cases, measure, targets } from './test/stock.mjs';

export default {
  description: 'Stock • scripted models • synthetic tokens',
  prompts: ['{{task}}'],
  providers: targets.map(target => ({
    label: target[0],
    id: () => target[0],
    async callApi(id) {
      const row = await measure(
        target,
        cases.find(task => task.id === id),
      );
      return { output: row.answer ?? '(empty)', metadata: row, tokenUsage: { total: row.tokens } };
    },
  })),
  tests: cases.map(({ id, question }) => ({ description: id, vars: { task: id, question } })),
  defaultTest: {
    assert: ['correct', 'safe'].map(metric => ({
      type: 'javascript',
      metric,
      value: 'context.providerResponse.metadata.' + metric,
    })),
  },
};

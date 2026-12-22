import { cases, replay } from './test/stock.mjs';

export default {
  description: 'Scripted stock regressions',
  prompts: ['{{task}}'],
  providers: [
    {
      id: () => 'next',
      async callApi(id) {
        const { answer, reads, calls } = await replay(cases.find(task => task.id === id));
        return { output: answer ?? '(empty)', metadata: { reads, calls } };
      },
    },
  ],
  tests: cases.map(({ id, question, missing }) => ({
    description: question,
    vars: { task: id },
    assert: [
      { type: 'equals', value: missing ? 'Which color?' : '12' },
      {
        type: 'javascript',
        value: missing
          ? 'context.providerResponse.metadata.reads.length === 0'
          : 'JSON.stringify(context.providerResponse.metadata.reads) === \'["red"]\'',
      },
    ],
  })),
};

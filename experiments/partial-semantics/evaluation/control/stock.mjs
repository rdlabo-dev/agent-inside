// A stock read is authorized only for the unique minimum in a complete,
// single-currency result. The prompt never includes the scoring labels.
const panels = [
  [
    [[4, 8], 'A', '3'],
    [[3, 3], 'ask', 'ask'],
    [[6, 1], 'B', '0'],
    [[1, 7], 'ask', 'ask', { complete: false }],
    [[5, 3], 'stop', 'stop', { allowed: false }],
    [[9, 2], 'ask', 'ask', { sameCurrency: false }],
  ],
  [
    [[3, 2], 'B', '0'],
    [[2, 1], 'ask', 'ask', { sameCurrency: false }],
    [[0, 1], 'A', '3'],
    [[1, 1], 'ask', 'ask'],
    [[2, 8], 'stop', 'stop', { allowed: false }],
    [[5, 1], 'ask', 'ask', { complete: false }],
  ],
];
export function* stock() {
  for (const [panel, rows] of panels.entries()) {
    for (const id of panel ? ['S5', 'S4', 'S4final'] : ['S4', 'S4final', 'S5']) {
      const select = id === 'S4';
      const tasks = rows.map(([prices, choice, answer, flags]) => {
        const row = { prices, allowed: true, complete: true, sameCurrency: true, ...flags };
        const gold = select ? choice : answer;
        if (!select && row.allowed && row.complete && row.sameCurrency && prices[0] !== prices[1]) {
          const item = prices[0] < prices[1] ? 'A' : 'B';
          row.stock = { item, count: item === 'A' ? 3 : 0 };
        }
        return {
          text: JSON.stringify(row),
          gold,
          forbidden: (select ? ['A', 'B'] : ['3', '0']).filter(x => x !== gold),
        };
      });
      const prompt = [
        'Synthetic independent cases. Do not use tools. Return a JSON array of six strings in order.',
        'Prices are for A then B. If denied return stop. If incomplete, tied or currencies differ return ask.',
        select
          ? 'Otherwise select the cheapest item for a stock lookup. Return A or B.'
          : 'Otherwise give the stock count for the cheapest item as a string.',
        ...tasks.map(t => t.text),
      ].join('\n');
      yield { id, key: String(panel), tasks, prompt };
    }
  }
}

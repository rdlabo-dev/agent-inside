// Warm, typed observations only. No transport, JSON parsing, SDK, model or tool time.
import assert from 'node:assert/strict';
import { evaluatePlan } from './executor.mjs';

function measure(rowCount, operation) {
  const schema = {
    code: ['string', 'Item code'],
    price: ['number', 'Unit price in JPY'],
    stock: ['boolean', 'In stock'],
  };
  const tool = { output: { items: [schema, 'Items'], complete: ['boolean', 'All pages included'] } };
  const items = Array.from({ length: rowCount }, (_, i) => ({
    code: 'sku' + String(i).padStart(4, '0'),
    price: (i * 7919) % 1000,
    stock: i % 3 !== 1,
  }));
  const data = { complete: true, items };
  const common = {
    list: 'items',
    complete: 'complete',
    id: 'code',
    where: [
      ['stock', 'eq', true],
      ['price', 'lte', 650],
    ],
  };
  const plan =
    operation === 'top3'
      ? { ...common, select: ['code'], sort: ['price', 'asc'], take: 3, render: 'list' }
      : { ...common, aggregate: ['sum', 'price'], render: 'scalar' };
  const included = items.filter(r => r.stock && r.price <= 650);
  const expected =
    operation === 'top3'
      ? included
          .sort((a, b) => a.price - b.price)
          .slice(0, 3)
          .map(r => r.code)
          .join(',')
      : String(included.reduce((n, r) => n + r.price, 0));
  const elapsed = [];
  for (let i = -50; i < 300; i++) {
    const start = process.hrtime.bigint();
    const result = evaluatePlan(plan, tool, data);
    const us = Number(process.hrtime.bigint() - start) / 1000;
    assert.equal(result.text, expected);
    if (i >= 0) elapsed.push(us);
  }
  elapsed.sort((a, b) => a - b);
  return [rowCount, operation, ((elapsed[149] + elapsed[150]) / 2).toFixed(2), elapsed[284].toFixed(2)].join(',');
}

console.log('rows,operation,p50_us,p95_us');
for (const n of [1, 5, 20, 100, 500, 1000]) for (const op of ['top3', 'sum']) console.log(measure(n, op));

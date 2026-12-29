import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelResult } from '../evaluation/labels.mjs';

test('only the verified result and its own disclosed labels travel together', () => {
  const data = Object.freeze({ length: 120, measured: false });
  const properties = {
    length: { description: 'Length in mm' },
    measured: { description: 'Measured on site' },
    price: { description: 'Price in JPY' },
  };
  const result = labelResult(properties, data);
  assert.deepEqual(result.fields, { length: 'Length in mm', measured: 'Measured on site' });
  assert.equal(result.data, data);
  const other = { ...properties, length: { description: 'Length in cm' } };
  assert.equal(labelResult(other, data).fields.length, 'Length in cm');
  assert.equal(labelResult(properties, { ...data, extra: 0 }), undefined);
  assert.equal(labelResult(properties, { length: { value: 120 } }), undefined);
});

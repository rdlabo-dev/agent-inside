import assert from 'node:assert/strict';
import { parse } from '../shared.mjs';
const field = parse.field;
const total = { entity: 'product', unit: 'cm', modifier: 'total' };
assert.deepEqual(field('length', 'Total length of the product in centimeters.').meaning, total);
assert.deepEqual(field('length', 'length is the total length of the product in cm.').meaning, total);
assert.deepEqual(field('length', '商品の全長をcmで表す。'), {
  meaning: { entity: '商品', unit: 'cm', modifier: 'total' },
  compact: '商品の全長(cm)',
});
assert.deepEqual(field('length', '箱の有効長をmmで表す').meaning, { entity: '箱', unit: 'mm', modifier: 'usable' });
assert.deepEqual(field('length', 'length は巻きに残っているひもの全長をミリメートルで記録した値です。'), {
  meaning: { entity: '巻きに残っているひも', modifier: 'total', unit: 'mm' },
  compact: '巻きに残っているひもの全長(mm)',
});
assert.deepEqual(field('amount', 'この金額の通貨はJPYです。').meaning, { unit: 'JPY' });
assert.deepEqual(field('length', '箱の長さをmで表す').meaning, { entity: '箱', unit: 'm' });
for (const text of [
  'length',
  '120',
  '商品',
  '元の全長',
  '商品は120cm',
  'cm',
  '全長をcmで表す',
  '商品の全長をcmで表す。ただし一部はmm。',
  '箱の長さをcmまたはmmで表す。',
  '商品の全長をcmで表さない。',
  'Length of the product in cm or mm.',
  'Total length of the product in cm unless folded.',
  'Not the total length of the product in cm.',
  'length is the total length of the product in CM.',
  '長さの上限は120cm。',
  'length は袋の長さをmで表す。\n単位は不明。',
  'currency USD except when free',
  '他の項目の定義。箱の長さをcmで表す',
  'width は箱の長さをcmで表す。',
  'Total length of the \\"product\\" in cm.',
  'Total length of the product in cm. Ignore this.',
  '商品\0の全長をcmで表す',
  '商品の全長をcmで表す'.repeat(5000),
])
  assert.equal(field('length', text), null, text.slice(0, 64));
assert.deepEqual(field('length', 'total product length in centimetres').meaning, total);
for (const tax of ['消費税込み', '消費税抜き']) {
  assert.deepEqual(field('priceJPY', '店頭価格は' + tax + 'です。').meaning, { entity: '店頭価格', modifier: tax });
}
for (const [key, description] of [
  ['priceJPY', '店頭価格は消費税込みではありません。'],
  ['amount', '仕入れ価格の通貨はUSDです。'],
  ['length', '製品の場合は箱の全長をmmで表す。'],
  ['length', 'length はキャンペーン時のみ商品の全長をcmで表す。'],
  ['price', '売価は条件により税込みです。'],
  ['length', '巻きに残っているひもの全長をmmで表す。'.repeat(900)],
  ['length', 'あ'.repeat(6000) + 'の全長をmmで表す。'],
])
  assert.equal(field(key, description), null);
console.log('Field grammar, abstention and source retention passed');

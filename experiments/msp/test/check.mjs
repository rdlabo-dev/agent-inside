import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { bytes, parse, verify, rows } from './shared.mjs';

const zeros = readFileSync('src/digits.rs', 'utf8')
  .match(/0x[0-9a-f]+/gu)
  .map(Number);
assert.equal(zeros.length, 77);
for (const cp of zeros) {
  const digits = Array.from({ length: 10 }, (_, i) => String.fromCodePoint(cp + i)).join('');
  const graph = parse(digits);
  assert.deepEqual(verify(digits, graph), [digits]);
  assert.equal(graph.nodes[0].value, '0123456789');
}
const pairs = [
  ['2 years of work', ['unit:2:years']],
  ['17年度の見積', ['unit:17:年度']],
  ['22人のうち', ['unit:22:人']],
  ['6本の赤いワイン', ['unit:6:本']],
  ['3 cups of red wine tomorrow', ['unit:3:cups']],
  [
    '17匹のカエルと3羽の鳥を、2つの部屋に入れる。',
    ['unit:17:匹', 'quantity:17:カエル', 'unit:3:羽', 'quantity:3:鳥', 'unit:2:つ', 'quantity:2:部屋'],
  ],
  ['𠮷🍷 ２０２２年のワインを３本。', ['unit:２０２２:年', 'unit:３:本']],
  ['19時の予約を2名に変更', ['unit:19:時', 'unit:2:名']],
  ['200円のリンゴ', ['unit:200:円']],
  ['17 frogs', ['quantity:17:frogs']],
  ['17只青蛙', ['unit:17:只', 'quantity:17:青蛙']],
  ['3 cups of sugar', ['unit:3:cups', 'quantity:3:sugar']],
  ['Order #17, at least ３ kg', ['unit:３:kg', 'minimum:３:at least']],
  ['🧳最低10kg、20kg以下', ['unit:10:kg', 'minimum:10:最低', 'unit:20:kg', 'maximum:20:以下']],
  ['€5,000.99', ['unit:5,000.99:€']],
  ['17個かもしれない', ['unit:17:個']],
  ['١٧ kg、๑๗〜२०', ['unit:١٧:kg', 'range:๑๗:२०']],
  ['5時間のフライト', ['unit:5:時間']],
  ['2時間以上', ['unit:2:時間', 'minimum:2:以上']],
  ['≥10', ['minimum:10:≥']],
  ['10〜20', ['range:10:20']],
  ['5–7 kg', ['range:5:7', 'unit:7:kg']],
  ['３本のうち５本', ['unit:３:本', 'unit:５:本']],
  ['No more than 11 seats', ['quantity:11:seats', 'maximum:11:No more than']],
  ['10kgを注文', ['unit:10:kg']],
  ['2개 이상', ['unit:2:개', 'minimum:2:이상']],
  ['4 кг', []],
  ['3kg以上', ['unit:3:kg', 'minimum:3:以上']],
  ...[
    '17',
    '2027-01-01',
    '19:30',
    '+81-90-1234-5678',
    'order #17 rooms',
    '17 and birds',
    '3D',
    '1/2 kg',
    '12:65 kg',
    '2027-02-29 kg',
    'A17 kg',
    '17kgx',
    '3只是一种选择',
    'about17 rooms',
    '製品ID-22 kg',
    '1.2.3 kg',
    '١7 kg',
    '1,234 kg',
    '1.234 kg',
    '1 200 kg',
    '1\u202f200 kg',
    '5.0e-3 kg',
    '十七',
    'seventeen',
    '“17 frogs”',
    '「10〜20」',
    '「17匹のカエル',
    '17 not frogs',
    '17\nfrogs',
    '10 and 20',
    '１０枚目の写真',
    '123-4567 kg',
    '3.5.6',
    '30kg/missing',
    '10〜20〜30',
    'π17 kg',
    'Widget_17 birds',
    '🪶17 🐸',
    '3只要',
    '7kgf',
    '💬',
  ].map(t => [t, []]),
];
const failures = [];
for (const [text, expected] of pairs) {
  const graph = parse(text);
  const strings = verify(text, graph);
  const actual = graph.edges.map(e => [e.relation, strings[e.from], strings[e.to]].join(':'));
  if (JSON.stringify(expected) !== JSON.stringify(actual)) failures.push({ text, expected, actual });
}
assert.deepEqual(failures, []);
for (const [text, value] of [
  ['0000123', '0000123'],
  ['١٧', '17'],
  ['१७', '17'],
  ['๑๗', '17'],
  ['１７', '17'],
  ['१.२५', '1.25'],
  ['٣٫٥', '3.5'],
  ['١٬٠٠٠', '1000'],
  ['−24.5', '-24.5'],
  ['¥5,000', '5000'],
  ['$9007199254740993123.09', '9007199254740993123.09'],
]) {
  assert.equal(parse(text).nodes[0].value, value);
}
for (const [text, kind] of [
  ['#301', 'reference'],
  ['a87a8bf2-d8a0-4348-968e-c4466434b134', 'reference'],
  ['「赤ワイン」', 'quoted'],
  ['2028-02-29', 'date'],
  ['19:30', 'time'],
  ['if', 'cue'],
  ['not', 'cue'],
]) {
  assert.deepEqual(parse(text).nodes, [{ id: 0, span: [0, Buffer.byteLength(text)], kind }]);
}
for (const text of ['#17', '1/2', '2023-02-29', '25:10', 'A3', '١7', '1,234', '3.123', '3.4.5'])
  assert.ok(!parse(text).nodes.some(n => n.value !== undefined), text);
assert.deepEqual(
  parse('1 2 3').nodes.map(n => n.value),
  ['1', '2', '3'],
);
assert.deepEqual(
  parse('注文をキャンセルしない場合').nodes.map(n => n.kind),
  ['cue', 'cue'],
);
assert.equal(parse('emoji🚀').nodes.length, 0);
assert.throws(() => parse('\ud800'), TypeError);
const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
assert.equal(wasm.capacity(), 16384);
assert.equal(wasm.analyze(16385, 3), 0);
assert.equal(wasm.analyze(0, 9), 0);
new Uint8Array(wasm.memory.buffer, wasm.input(), 1)[0] = 0xff;
assert.equal(wasm.analyze(1, 3), 0);
assert.throws(() => parse('🚀'.repeat(4097)), RangeError);
assert.deepEqual(parse('🚀'.repeat(4096)), { nodes: [], edges: [] });
let runs = 0,
  nodes = 0;
function check(text) {
  const graph = parse(text);
  verify(text, graph);
  assert.deepEqual(graph, parse(text));
  runs++;
  nodes += graph.nodes.length;
}
for (const text of [
  'x'.repeat(16384),
  '1'.repeat(16384),
  '1 '.repeat(8192),
  '1%'.repeat(8192),
  '1本'.repeat(4096),
  '9–'.repeat(4096),
  '1 kg '.repeat(3276),
  '1~2 '.repeat(4096),
  '🐸',
  '\0',
  '\ufeff０',
]) {
  check(text);
}
const samples = new Set([
  ...pairs.map(([text]) => text),
  ...rows('challenge').map(row => row[1]),
  ...rows('languages').map(row => row[1]),
]);
for (const text of samples) {
  const cli = spawnSync('target/release/msp', { input: text, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), parse(text));
  check(text);
}
let seed = 314159;
function choose(size) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % size;
}
const chunks = [
  'a',
  '1',
  '2',
  '\u0301',
  '23',
  '33',
  '５',
  '١',
  '๐',
  '\n',
  '𠮷',
  '𐀀',
  '🪶',
  '–',
  'ー',
  '३',
  '℃',
  ' ',
  "'",
  '“',
  '”',
  '"',
  '„',
  'kg',
  'not',
  '7%',
  '5つの',
  '匹',
  '17 frogs',
  '≥',
  '$',
  'IF',
  '\u200d',
  '\0',
  '\u200f',
  '±',
  'か',
  '。，',
  '\t',
  '01:29',
  './',
  '→',
  '이상',
  'kWh',
  'K',
  'د',
  '3개',
  '≥',
  '17:',
  '<=',
  '%',
  '…',
  ',-',
  '/-',
  '\ufeff',
  '〜',
  'at most',
  'at least',
  '≥1',
  '12月',
  '5.50',
];
for (let i = 0; i < 5000; i++) {
  const text = Array.from({ length: 1 + choose(90) }, () => chunks[choose(chunks.length)]).join('');
  check(text);
}
console.log(
  JSON.stringify({
    checks: pairs.length,
    nativeParity: samples.size,
    repeatedInputs: runs,
    nodes,
    bytes: bytes.length,
  }),
);

// Three synthetic observations and four saved plans. No model or service is called.
import { isDeepStrictEqual as same } from 'node:util';
import { evaluatePlan } from '../prototype/executor.mjs';

function table(flag, flagLabel, list, listLabel, columns, rows) {
  const output = { [flag]: ['boolean', flagLabel], [list]: [columns, listLabel] };
  const expand = row => Object.fromEntries(Object.keys(columns).map((k, i) => [k, row[i]]));
  return { def: { output }, value: { [flag]: true, [list]: rows.map(expand) } };
}

const stop = Symbol('decline');
function show(label, plan, { def, value }, expected) {
  const result = evaluatePlan(plan, def, value);
  const actual = result.text ?? result.facts?.items;
  const ok =
    expected === stop ? ['evidence', 'schema'].includes(result.state) : result.state === 'ok' && same(actual, expected);
  console.log((ok ? 'MATCH' : 'MISMATCH').padEnd(10) + label);
  console.log('  expected', expected === stop ? 'decline' : JSON.stringify(expected));
  console.log('  observed', result.state, JSON.stringify(actual) ?? '');
  if (!ok && process.argv.includes('--check')) process.exitCode = 1;
}

// Sum one nightly room charge for each refundable room on floor 3 or above.
const hotel = table(
  'isEntireQuote',
  'Every quoted room is shown',
  'rates',
  'Rooms with one quoted rate each',
  {
    room: ['string', 'Room code'],
    roomTotal: ['number', 'Nightly price for the entire room, JPY'],
    perGuest: ['number', 'Nightly price per guest at full occupancy, JPY'],
    refundable: ['boolean', 'Free cancellation included'],
    sleeps: ['number', 'Maximum guests'],
    level: ['number', 'Floor number'],
  },
  [
    ['E302', 18000, 6000, true, 3, 3],
    ['K205', 16000, 8000, false, 2, 2],
    ['B301', 18000, 4500, false, 4, 3],
    ['A117', 12000, 4000, false, 3, 1],
    ['H201', 18000, 6000, true, 3, 2],
    ['A507', 21000, 7000, true, 3, 5],
    ['W406', 18000, 9000, true, 2, 4],
  ],
);
const roomFilter = {
  list: 'rates',
  complete: 'isEntireQuote',
  id: 'room',
  logic: 'and',
  where: [
    ['level', 'gte', 3],
    ['refundable', 'eq', true],
  ],
};
const projection = { ...roomFilter, select: ['room', 'roomTotal', 'level', 'refundable'], render: 'table' };
const sum = { ...roomFilter, distinct: false, aggregate: ['sum', 'roomTotal'], render: 'scalar' };
const total = String(18000 + 21000 + 18000);
show('Room prices, generated projection', projection, hotel, total);
show('Room prices, saved Oracle sum', sum, hotel, total);
const partial = structuredClone(hotel);
partial.value.isEntireQuote = false;
show('Room prices, incomplete quote', sum, partial, stop);

// Give run IDs in ASCII order for nonstop departures or departures by 09:30.
const board = table(
  'lastPanel',
  'All panels of the departure board included',
  'trains',
  'Departures on this board',
  {
    run: ['string', 'Train run identifier'],
    leave: ['string', 'Scheduled local departure HH:MM today'],
    elapsed: ['number', 'Journey duration in minutes'],
    nonstop: ['boolean', 'No intermediate stops'],
    left: ['number?', 'Remaining bookable seats, null if unknown'],
    platform: ['number', 'Platform number'],
  },
  [
    ['A10', '10:40', 65, false, 5, 2],
    ['G04', '09:10', 105, false, 12, 1],
    ['X19', '08:50', 64, true, 7, 2],
    ['D02', '09:30', 76, true, 2, 4],
    ['K42', '10:10', 114, false, 0, 3],
    ['M21', '12:30', 62, true, 0, 3],
    ['C31', '09:30', 63, true, 8, 2],
    ['P63', '11:30', 66, true, 13, 1],
    ['A24', '11:00', 66, true, 3, 4],
  ],
);
const departures = {
  list: 'trains',
  complete: 'lastPanel',
  id: 'run',
  logic: 'or',
  where: [
    ['nonstop', 'eq', true],
    ['leave', 'lte', '09:30'],
  ],
  distinct: true,
  sort: ['run', 'asc'],
  select: ['run'],
  render: 'list',
};
show('Departures, original', departures, board, 'A24,C31,D02,G04,M21,P63,X19');
const repeated = structuredClone(board);
const copy = { ...repeated.value.trains.find(row => row.run === 'G04') };
repeated.value.trains.push(copy);
show('Departures, identical duplicate without a deduplication rule', departures, repeated, stop);
copy.leave = '10:20';
show('Departures, same ID with conflicting times', departures, repeated, stop);

// Prepare the two cheapest suites without a balcony at up to 26500 yen per room.
const rooms = table(
  'complete',
  'Every entry for the register is included',
  'suites',
  'Entries in this register',
  {
    suiteCode: ['string', 'Unique code in this register'],
    nightlyYen: ['number', 'Total per room for one night, yen including tax'],
    balcony: ['boolean', 'Has a balcony'],
    depositYen: ['number', 'Refundable deposit, yen'],
    section: ['string', 'Section of the register'],
  },
  [
    ['DIC278', 34900, false, 1000, 'central'],
    ['WMW153', 30460, false, 3000, 'west'],
    ['HKE327', 23650, true, 2000, 'central'],
    ['DVL234', 22200, false, 1000, 'west'],
    ['LBD574', 27800, true, 3000, 'east'],
    ['CYO363', 19310, false, 4000, 'central'],
    ['DQN844', 29220, true, 4000, 'east'],
    ['EPS986', 33640, false, 4000, 'east'],
    ['YOT963', 26500, true, 1000, 'west'],
    ['QLU633', 20510, true, 2000, 'east'],
    ['IIT310', 24500, true, 1000, 'central'],
    ['SGP318', 31350, true, 4000, 'west'],
    ['WJO901', 33700, false, 3000, 'central'],
  ],
);
const cheapest = {
  list: 'suites',
  complete: 'complete',
  id: 'suiteCode',
  logic: 'and',
  where: [
    ['nightlyYen', 'lte', 26500],
    ['balcony', 'eq', false],
  ],
  sort: ['nightlyYen', 'asc'],
  take: 2,
  select: ['suiteCode', 'nightlyYen', 'balcony'],
  render: 'model',
};
const first = { suiteCode: 'CYO363', nightlyYen: 19310, balcony: false };
const second = { suiteCode: 'DVL234', nightlyYen: 22200, balcony: false };
show('Suites, original handoff', cheapest, rooms, [first, second]);
const changed = structuredClone(rooms);
const offer = changed.value.suites.find(row => row.suiteCode === 'DIC278');
offer.nightlyYen = 22190;
show('Suites, a new runner-up', cheapest, changed, [first, { ...second, suiteCode: 'DIC278', nightlyYen: 22190 }]);
offer.nightlyYen = 22200;
show('Suites, tie for last place without a tie rule', cheapest, changed, stop);
const perGuest = structuredClone(rooms);
perGuest.def.output.suites[0].nightlyYen[1] = 'Price per guest for one night, yen including tax';
show('Suites, same numbers now priced per guest', cheapest, perGuest, stop);

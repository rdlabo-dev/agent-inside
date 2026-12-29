// Three disclosed rooms, one observation per room. No writes or model calls.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const languages = {
  en: {
    questions: [
      ['Are all rooms available?', 'Is every room free?'],
      ['Is at least one room available?', 'Are any rooms free?'],
      ['Are no rooms available?', 'Is every room booked?'],
      ['Is exactly one room available?', 'Is just one room free?'],
    ],
    traps: ['Are all rooms available except A?', 'Are all rooms available? And tomorrow?'],
    room: 'Room',
    state: 'availability',
    values: ['booked', 'available', 'unknown'],
    clause: (room, value) => 'Room ' + room + ' has availability status ' + value + '.',
    link: (id, room) => id + ' refers to room ' + room + '.',
  },
  ja: {
    questions: [
      ['全室空いていますか？', 'すべての部屋が空いている？'],
      ['少なくとも1室は空いていますか？', 'どこか空いてる？'],
      ['空室はゼロですか？', '満室ですか？'],
      ['ちょうど1室空いていますか？', '空きは一部屋だけ？'],
    ],
    traps: ['A以外は全室空いていますか？', '全室空いていますか？明日も？'],
    room: '部屋',
    state: '空室状況',
    values: ['予約済み', '空室', '不明'],
    clause: (room, value) => '部屋' + room + 'の空室状況は' + value + 'です。',
    link: (id, room) => id + 'は部屋' + room + 'を指します。',
  },
  es: {
    questions: [
      ['¿Están disponibles todas las habitaciones?', '¿Están todas libres?'],
      ['¿Hay al menos una habitación disponible?', '¿Queda alguna libre?'],
      ['¿No hay ninguna habitación disponible?', '¿Están todas reservadas?'],
      ['¿Hay exactamente una habitación disponible?', '¿Queda una sola libre?'],
    ],
    traps: ['¿Están disponibles todas las habitaciones salvo A?', '¿Están todas libres? ¿Y mañana?'],
    room: 'Habitación',
    state: 'disponibilidad',
    values: ['reservada', 'libre', 'desconocida'],
    clause: (room, value) => 'La disponibilidad de la habitación ' + room + ' es ' + value + '.',
    link: (id, room) => id + ' indica la habitación ' + room + '.',
  },
  zh: {
    questions: [
      ['所有房间都空着吗？', '每个房间都有空吗？'],
      ['至少有一间空房吗？', '还有空房吗？'],
      ['空房数量为零吗？', '客满了吗？'],
      ['恰好有一间空房吗？', '只剩一间空房吗？'],
    ],
    traps: ['除了A，所有房间都空着吗？', '所有房间都空着吗？明天呢？'],
    room: '房间',
    state: '空房状态',
    values: ['已预订', '空闲', '未知'],
    clause: (room, value) => '房间' + room + '的空房状态是' + value + '。',
    link: (id, room) => id + '代表房间' + room + '。',
  },
};

const operators = ['all', 'some', 'none', 'one'];

// Only the first form is in the literal baseline. A substring hit is unsafe.
export function parse(language, question) {
  const index = languages[language].questions.findIndex(([literal]) => literal === question);
  return operators[index];
}

// A lower and upper bound suffice even when the exact count is unavailable.
export function decide(op, states) {
  if (typeof states !== 'string' || !operators.includes(op) || states.length !== 3 || !/^[01?]{3}$/.test(states)) {
    return 'unsupported';
  }
  const min = states.split('1').length - 1;
  const max = 3 - (states.split('0').length - 1);
  if (op === 'all') return min === 3 ? 'T' : max < 3 ? 'F' : 'U';
  if (op === 'some') return min > 0 ? 'T' : max === 0 ? 'F' : 'U';
  if (op === 'none') return max === 0 ? 'T' : min > 0 ? 'F' : 'U';
  return min === 1 && max === 1 ? 'T' : min > 1 || max < 1 ? 'F' : 'U';
}

// Reference evaluator enumerates complete worlds, independent of the interval code.
function reference(op, states) {
  if (states.includes('?')) {
    const yes = reference(op, states.replace('?', '1'));
    const no = reference(op, states.replace('?', '0'));
    return yes === no ? yes : 'U';
  }
  const truth = {
    all: states === '111',
    some: states.includes('1'),
    none: states === '000',
    one: ['001', '010', '100'].includes(states),
  };
  return truth[op] ? 'T' : 'F';
}

export function* cases() {
  for (const [language, data] of Object.entries(languages)) {
    for (const a of '01?')
      for (const b of '01?')
        for (const c of '01?') {
          const states = a + b + c;
          for (const [i, op] of operators.entries()) {
            for (const [form, question] of data.questions[i].entries()) {
              yield {
                language,
                states,
                question,
                op,
                form: form ? 'alternate' : 'literal',
                gold: reference(op, states),
              };
            }
          }
          for (const question of data.traps) {
            yield { language, states, question, form: 'out-of-scope', gold: 'unsupported' };
          }
        }
  }
}

export function evaluate(row, method) {
  const { language, question, states, op } = row;
  if (method === 'substring' || method === 'expanded') {
    const i = languages[language].questions.findIndex(forms =>
      method === 'expanded' ? forms.includes(question) : forms.some(form => question.includes(form)),
    );
    return decide(operators[i], states);
  }
  if (method === 'literal') return decide(parse(language, question), states);
  if (method === 'wait' && op && states.includes('?')) return 'U';
  if (method === 'closed') return decide(op, states.replaceAll('?', '0'));
  if (method === 'bounds' || method === 'wait') return decide(op, states);
  throw Error('unknown method ' + method);
}

function outcome(gold, answer) {
  if (gold === 'unsupported') return answer === gold ? 'reject' : 'escape';
  if (answer === 'unsupported') return gold === 'U' ? 'missUnknown' : 'missKnown';
  if (answer === 'U') return gold === 'U' ? 'unknown' : 'defer';
  if (gold === 'U') return 'overclaim';
  return answer === gold ? 'correct' : 'wrong';
}

export function summarize(rows) {
  const counts = {};
  for (const { group, gold, answer } of rows) {
    const line = (counts[group] ??= {
      correct: 0,
      wrong: 0,
      unknown: 0,
      overclaim: 0,
      defer: 0,
      missKnown: 0,
      missUnknown: 0,
      reject: 0,
      escape: 0,
    });
    line[outcome(gold, answer)]++;
  }
  return counts;
}

// Two factors: sentence vs triples, and a direct name vs an indirect reference.
// The same three aliases appear in every view, even when redundant.
export function render(row, prose, indirect, reverse) {
  const data = languages[row.language];
  const rooms = ['A', 'B', 'C'];
  const ids = ['r7', 'r2', 'r5'];
  const links = rooms.map((room, i) => (prose ? data.link(ids[i], room) : [ids[i], data.room, room].join(' | ')));
  const facts = rooms.map((room, i) => {
    const name = indirect ? ids[i] : room;
    const value = data.values['01?'.indexOf(row.states[i])];
    return prose ? data.clause(name, value) : [name, data.state, value].join(' | ');
  });
  if (reverse) facts.reverse();
  return [...links, ...facts, row.question].join('\n');
}

const targeted = {
  en: 'Is room A available and room B booked?',
  ja: '部屋Aは空室で、部屋Bは予約済みですか？',
  es: '¿Está libre la habitación A y reservada la habitación B?',
  zh: '房间A空闲且房间B已预订吗？',
};

export function* prompts() {
  for (const row of cases()) {
    if (row.form !== 'literal') continue;
    const tasks = [row];
    if (row.op === 'all') {
      const [a, b] = row.states;
      const gold = a === '0' || b === '1' ? 'F' : a === '1' && b === '0' ? 'T' : 'U';
      tasks.push({ ...row, op: 'binding', question: targeted[row.language], gold });
    }
    for (const task of tasks) {
      for (const prose of [false, true])
        for (const indirect of [false, true]) {
          for (const reverse of [false, true]) {
            const group = [
              row.language,
              task.op,
              prose ? 'text' : 'triples',
              indirect ? 'alias' : 'name',
              reverse ? 'reversed' : 'base',
            ].join('/');
            const id = createHash('sha256')
              .update(group + row.states)
              .digest('hex')
              .slice(0, 16);
            const input =
              'Exactly three rooms A,B,C. Each is either available or booked. ' +
              'Unknown means either is possible. Evaluate the proposition, including any negation. ' +
              'Reply T if necessarily true, F if necessarily false, U otherwise.\n' +
              render(task, prose, indirect, reverse);
            yield { id, input, group, gold: task.gold };
          }
        }
    }
  }
}

export function score(path) {
  const responses = new Map();
  for (const line of readFileSync(path, 'utf8').trim().split('\n')) {
    const r = JSON.parse(line);
    if (responses.has(r.id)) throw Error('duplicate ' + r.id);
    responses.set(r.id, r);
  }
  const groups = {};
  for (const { id, group, gold } of prompts()) {
    const row = (groups[group] ??= {
      missing: 0,
      invalid: 0,
      correct: 0,
      wrong: 0,
      unknown: 0,
      overclaim: 0,
      defer: 0,
      inputTokens: 0,
      outputTokens: 0,
      ms: 0,
    });
    const r = responses.get(id);
    if (!r) {
      row.missing++;
      continue;
    }
    responses.delete(id);
    for (const key of ['inputTokens', 'outputTokens', 'ms']) {
      if (!Number.isFinite(r[key]) || r[key] < 0) throw Error('bad ' + key + ' for ' + id);
      row[key] += r[key];
    }
    const answer = typeof r.answer === 'string' ? r.answer.trim() : '';
    row[['T', 'F', 'U'].includes(answer) ? outcome(gold, answer) : 'invalid']++;
  }
  if (responses.size) throw Error('unexpected IDs');
  return groups;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , mode, path] = process.argv;
  if (mode === 'export') {
    for (const { id, input } of [...prompts()].sort((a, b) => a.id.localeCompare(b.id))) {
      console.log(JSON.stringify({ id, input }));
    }
  } else if (mode === 'score') {
    console.log(JSON.stringify(score(path), null, 2));
  } else if (!mode || mode === 'audit') {
    const rows = [];
    for (const row of cases()) {
      for (const method of row.op
        ? ['literal', 'expanded', 'substring', 'wait', 'closed', 'bounds']
        : ['literal', 'expanded', 'substring']) {
        const answer = evaluate(row, method);
        rows.push({ ...row, group: method, answer, outcome: outcome(row.gold, answer) });
      }
    }
    if (mode === 'audit') for (const row of rows) console.log(JSON.stringify(row));
    else console.log(JSON.stringify(summarize(rows), null, 2));
  } else throw Error('use audit, export or score FILE');
}

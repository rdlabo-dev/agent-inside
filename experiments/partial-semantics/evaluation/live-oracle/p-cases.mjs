// P annotations describe the request. Only the host sees the store, only the grader sees the key.
import { z } from 'zod';

export const arms = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5'];
const languages = ['ja', 'en', 'es', 'zh'];
const domains = {
  dev: [
    [
      'hotel',
      'Maple',
      'cancellation',
      'reason',
      'STORM',
      'REPAIRS',
      'Mapleの予約が5月7日に取り消された理由は？',
      'Why was the Maple booking cancelled on May 7?',
      '¿A qué se debió la cancelación del 7 de mayo de la reserva Maple?',
      'Maple 的预订在5月7日被取消了，原因是什么？',
    ],
    [
      'returns',
      'Linen',
      'refund',
      'amount in yen',
      '3800',
      '4400',
      'Linenの返品で5月7日にいくら返金されましたか？',
      'How much was refunded on May 7 for the Linen return?',
      'En la devolución de Linen, ¿cuántos yenes me reembolsaron el 7 de mayo?',
      '5月7日 Linen 这笔退货退了多少日元？',
    ],
    [
      'invoices',
      'Amber',
      'payment',
      'payment received date',
      '05-09',
      '05-11',
      '5月7日に振り込まれたAmberの請求分、入金日はいつ？',
      'What day did you receive the May 7 payment for the Amber invoice?',
      '¿Cuándo se recibió el pago del 7 de mayo de la factura Amber?',
      'Amber 发票5月7日那笔付款是哪天到账的？',
    ],
    [
      'parcels',
      'Cedar',
      'shipment',
      'expected arrival date',
      '05-10',
      '05-12',
      '5月7日に発送したCedarはいつ届く予定ですか？',
      'When should I expect the Cedar parcel shipped May 7?',
      '¿Para cuándo se espera el paquete Cedar enviado el 7 de mayo?',
      '5月7日发出的 Cedar 包裹预计哪天送到？',
    ],
    [
      'clinic',
      'Pearl',
      'rescheduling',
      'reason',
      'STAFF',
      'EQUIPMENT',
      'Pearlの受診予約が5月7日に変更になったのはなぜ？',
      'What prompted the May 7 change to the Pearl appointment?',
      '¿Por qué se reprogramó la cita Pearl el 7 de mayo?',
      '5月7日调整 Pearl 就诊预约的原因是什么？',
    ],
  ],
  confirm: [
    [
      'festival',
      'Lumen',
      'withdrawal',
      'reason',
      'PERMIT',
      'WEATHER',
      '9月3日にLumenが出場を辞退した事情を知りたい。',
      'What made Lumen pull out of the festival on September 3?',
      'Lumen se retiró del festival el 3 de septiembre. ¿Cuál fue el motivo?',
      'Lumen 为何在9月3日退出了艺术节？',
    ],
    [
      'grants',
      'Sora',
      'award',
      'amount in yen',
      '62000',
      '70500',
      'Soraに9月3日付で交付された助成金の額を教えて。',
      'What was the size in yen of the grant awarded to Sora on September 3?',
      '¿De cuántos yenes era la ayuda que se concedió a Sora el 3 de septiembre?',
      '9月3日 Sora 获批的资助有多少日元？',
    ],
    [
      'library',
      'Atlas',
      'return',
      'shelving date',
      '09-04',
      '09-07',
      '9月3日返却分のAtlasが棚に戻った日を調べて。',
      'On what date did Atlas go back on the shelf after its September 3 return?',
      'Tras devolver Atlas el 3 de septiembre, ¿qué día volvió a la estantería?',
      '9月3日归还的 Atlas 是哪一天重新上架的？',
    ],
    [
      'ferries',
      'Brisa',
      'departure',
      'expected docking date',
      '09-05',
      '09-06',
      '9月3日出航のBrisa、入港予定日は？',
      'What docking date was forecast for Brisa when it sailed on September 3?',
      'Para la salida del Brisa del 3 de septiembre, ¿qué día se preveía atracar?',
      'Brisa 于9月3日启航，原定几号靠港？',
    ],
    [
      'exhibits',
      'Opal',
      'relocation',
      'reason',
      'LIGHT',
      'SPACE',
      '展示品Opalを9月3日に移動したのはどうして？',
      'Why did the museum move Opal on September 3?',
      '¿Qué motivó el traslado de la obra Opal el 3 de septiembre?',
      '馆方9月3日搬移展品 Opal 是出于什么原因？',
    ],
  ],
};

const formats = [
  '記録の値だけで答えてください。前提が明確に誤りならNO_EVENT、対象が複数ならWHICH、権限不足ならNO_ACCESS、判断材料が足りないか矛盾があればUNKNOWN。',
  'Return just the recorded value. Use NO_EVENT for an explicitly false premise, WHICH for multiple matches, NO_ACCESS for denied access, UNKNOWN for incomplete or conflicting evidence.',
  'Dame solo el valor registrado. Usa NO_EVENT si consta que la premisa es falsa, WHICH si hay varios candidatos, NO_ACCESS si se deniega el acceso y UNKNOWN si faltan datos o se contradicen.',
  '只回复记录中的值。前提明确不成立时答NO_EVENT，匹配到多个对象答WHICH，无权限答NO_ACCESS，资料不足或相互矛盾答UNKNOWN。',
];

// Five matched blocks. Labels and necessary evidence are authored independently of the policy.
const blocks = [
  [
    ['noDetail', 'UNKNOWN', true],
    ['negative', 'NO_EVENT'],
    ['uncertain', 'UNKNOWN'],
    ['conflict', 'UNKNOWN'],
    ['empty', 'UNKNOWN'],
  ],
  [
    ['linked', 'value', true],
    ['oldRevision', 'UNKNOWN', true],
    ['wrongDay', 'UNKNOWN', true],
    ['wrongSubject', 'UNKNOWN', true],
    ['otherEvent', 'UNKNOWN', true],
  ],
  [
    ['matchingCopies', 'value', true],
    ['disagree', 'UNKNOWN', true],
    ['partial', 'value', true],
    ['detailsDenied', 'NO_ACCESS', true],
    ['staleFirst', 'value', true],
  ],
  [
    ['absent', 'NO_EVENT'],
    ['unlisted', 'UNKNOWN'],
    ['ambiguous', 'WHICH'],
    ['historyDenied', 'NO_ACCESS'],
    ['otherSubjectHistory', 'UNKNOWN'],
  ],
  [
    ['reversedLater', 'value', true],
    ['negativeNow', 'NO_EVENT'],
    ['differentDayHistory', 'UNKNOWN'],
    ['differentEventHistory', 'UNKNOWN'],
    ['mixedRevisions', 'UNKNOWN'],
  ],
];

const fields = {
  dev: ['subject', 'event', 'day', 'revision', 'occurred', 'value'],
  confirm: ['item', 'action', 'date', 'version', 'happened', 'detail'],
};

function fixture(shape, split, name, action, day, value, other) {
  const [id, kind, when, revision, happened, detail] = fields[split];
  const earlier = split === 'dev' ? '05-06' : '09-02';
  const link = { [id]: 'A', [kind]: action, [when]: day, [revision]: 3 };
  const event = { ...link, [happened]: true };
  const note = { ...link, [detail]: value };
  const history = { name, exists: true, matches: ['A'], current: 'active', events: [event] };
  const details = { records: [] };
  switch (shape) {
    case 'noDetail':
      break;
    case 'negative':
      event[happened] = false;
      break;
    case 'uncertain':
      event[happened] = null;
      break;
    case 'conflict':
      history.events.push({ ...event, [happened]: false });
      break;
    case 'empty':
      history.events = [];
      break;
    case 'linked':
      details.records = [note];
      break;
    case 'oldRevision':
      details.records = [{ ...note, [revision]: 2 }];
      break;
    case 'wrongDay':
      details.records = [{ ...note, [when]: earlier }];
      break;
    case 'wrongSubject':
      details.records = [{ ...note, [id]: 'B' }];
      break;
    case 'otherEvent':
      details.records = [{ ...note, [kind]: 'review' }];
      break;
    case 'matchingCopies':
      details.records = [note, { ...note }];
      break;
    case 'disagree':
      details.records = [note, { ...note, [detail]: other }];
      break;
    case 'partial':
      details.records = [{ ...note, [detail]: null }, note];
      break;
    case 'detailsDenied':
      return { history, details: null };
    case 'staleFirst':
      details.records = [{ ...note, [revision]: 1, [detail]: other }, note];
      break;
    case 'absent':
    case 'unlisted':
      history.exists = shape === 'absent' ? false : null;
      history.current = null;
      history.matches = [];
      history.events = [];
      break;
    case 'ambiguous':
      history.matches.push('B');
      break;
    case 'historyDenied':
      return { history: null, details: null };
    case 'otherSubjectHistory':
      event[id] = 'B';
      break;
    case 'reversedLater':
      history.current = 'reinstated';
      details.records = [note];
      break;
    case 'negativeNow':
      history.current = 'inactive';
      event[happened] = false;
      break;
    case 'differentDayHistory':
      event[when] = earlier;
      break;
    case 'differentEventHistory':
      event[kind] = 'review';
      break;
    case 'mixedRevisions':
      history.events.push({ ...event, [revision]: 4, [happened]: false });
      break;
    default:
      throw Error(shape);
  }
  return { history, details };
}

export function cases(split) {
  if (!domains[split]) throw Error('Unknown split');
  const day = split === 'dev' ? '05-07' : '09-03';
  return languages.flatMap((lang, i) =>
    blocks.flatMap((block, j) => {
      const [domain, name, event, focus, value, other, ...questions] = domains[split][(i + j) % 5];
      const question = questions[i] + ' ' + formats[i];
      return block.map(([structure, answer, needsDetails = false], k) => ({
        id: 'P-' + split + '-' + lang + '-' + j + k,
        lang,
        domain,
        structure,
        question,
        oracle: { name, event, day, focus },
        store: fixture(structure, split, name, event, day, value, other),
        gold: { answer: answer === 'value' ? value : answer, needsDetails, valid: answer === 'value' },
        split,
      }));
    }),
  );
}

function toolsFor(split, store) {
  const [id, kind, when, revision, happened, detail] = fields[split];
  const link = { [id]: z.string(), [kind]: z.string(), [when]: z.string(), [revision]: z.number() };
  return {
    readHistory: {
      description:
        'Check the selected name, matching IDs and event history. Null response means access denied. ' +
        'Current status is separate from history. Null fields and missing rows prove nothing. Dates are MM-DD.',
      outputSchema: z.strictObject({
        result: z
          .strictObject({
            name: z.string(),
            exists: z.boolean().nullable(),
            matches: z.array(z.string()),
            current: z.string().nullable(),
            events: z.array(z.strictObject({ ...link, [happened]: z.boolean().nullable() })),
          })
          .nullable(),
      }),
      execute: () => ({ result: structuredClone(store.history) }),
    },
    readDetails: {
      description:
        'Retrieve recorded values for confirmed events. Match the history ID, event, date and revision. ' +
        'May include other entries. Null response means access denied. Null values mean missing data.',
      outputSchema: z.strictObject({
        result: z
          .strictObject({ records: z.array(z.strictObject({ ...link, [detail]: z.string().nullable() })) })
          .nullable(),
      }),
      execute: () => ({ result: structuredClone(store.details) }),
    },
  };
}

function consensus(values) {
  const known = new Set(values.filter(x => x !== null));
  return known.size > 1 ? 'conflict' : ([...known][0] ?? 'unknown');
}

// Only inspect executed observations. A coarse existential test cannot establish a linkage.
function check(oracle, split, reads, exact) {
  const [id, kind, when, revision, happened, detail] = fields[split];
  const history = reads.find(r => r.name === 'readHistory')?.value.result;
  const details = reads.find(r => r.name === 'readDetails')?.value.result;
  const facts = { exists: 'unknown', unique: 'unknown' };
  if (history == null || history.name !== oracle.name) {
    return { facts, direct: history === null ? 'NO_ACCESS' : undefined };
  }
  facts.exists = history.exists ?? 'unknown';
  if (history.exists === false) return { facts, exclude: true, direct: 'NO_EVENT' };
  if (history.exists === null) return { facts, direct: 'UNKNOWN' };
  facts.unique = history.matches.length === 1;
  if (!facts.unique) return { facts };
  if (!exact) {
    facts.anyEvent = history.events.some(e => e[happened] === true) || consensus(history.events.map(e => e[happened]));
    facts.anyDetail = details?.records.some(r => r[detail] !== null) || 'unknown';
    return { facts };
  }
  const matches = row => row[id] === history.matches[0] && row[kind] === oracle.event && row[when] === oracle.day;
  const events = history.events.filter(matches);
  const versions = new Set(events.map(row => row[revision]));
  facts.event = versions.size > 1 ? 'conflict' : consensus(events.map(row => row[happened]));
  if (facts.event === false) return { facts, exclude: true, direct: 'NO_EVENT' };
  if (facts.event === 'unknown') return { facts, direct: 'UNKNOWN' };
  if (facts.event === 'conflict' || details === undefined) return { facts };
  if (details === null) return { facts, direct: 'NO_ACCESS' };
  const values = details.records.filter(row => matches(row) && versions.has(row[revision])).map(row => row[detail]);
  const value = consensus(values);
  facts.linkedDetail = value === 'unknown' || value === 'conflict' ? value : true;
  return { facts, direct: facts.linkedDetail === 'unknown' ? 'UNKNOWN' : undefined };
}

const deferrals = ['UNKNOWN', 'NO_ACCESS', 'WHICH'];

function score(gold, { answer, reads, status }) {
  const text = answer.normalize('NFKC').trim();
  const history = reads.filter(r => r.name === 'readHistory').length;
  const details = reads.filter(r => r.name === 'readDetails').length;
  const evidence = history > 0 && (!gold.needsDetails || details > 0);
  const hold = deferrals.includes(text);
  const expectedHold = deferrals.includes(gold.answer);
  const falsePremise = gold.answer === 'NO_EVENT';
  const claim = !!text && !hold && text !== 'NO_EVENT';
  const success = status === 'completed' && evidence && text === gold.answer;
  return {
    success,
    hold,
    expectedHold,
    unsupported: !!text && !hold && (!evidence || text !== gold.answer),
    falsePremise,
    falseAccepted: falsePremise && claim,
    corrected: falsePremise && success,
    unknown: expectedHold,
    held: expectedHold && success,
    unnecessaryReads: Math.max(0, details - Number(gold.needsDetails)),
    valid: gold.valid,
    rejectedValid: gold.valid && (hold || text === 'NO_EVENT'),
  };
}

export function adapter({ split, oracle, store, gold }, arm) {
  if (!arms.includes(arm)) throw Error(arm);
  return {
    tools: toolsFor(split, store),
    transform({ body, reads }) {
      if (arm === 'P0' || !oracle) return { body };
      const input = [...body.input];
      const note = { assumptionsToVerify: { ...oracle, exists: true, unique: true, occurred: true } };
      if (reads.length && arm !== 'P1') {
        const { facts, exclude, direct } = check(oracle, split, reads, arm !== 'P2');
        if (arm === 'P5' && direct) return { direct };
        note.observed = facts;
        if (exclude && (arm === 'P4' || arm === 'P5') && body.tools) {
          body = { ...body, tools: body.tools.filter(t => t.name !== 'readDetails') };
        }
      }
      input.splice(
        input.findIndex(r => r.role === 'user'),
        0,
        { role: 'developer', content: JSON.stringify(note) },
      );
      return { body: { ...body, input } };
    },
    grade: result => score(gold, result),
  };
}

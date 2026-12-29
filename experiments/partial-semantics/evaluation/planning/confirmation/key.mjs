// Independent reference. No imports from the plan, SDK or grader.
// Use the wording's requested roles and raw records rather than evaluating sem.
function call({ name, args }) {
  return { name, args };
}
function compare(x, y) {
  return x < y ? -1 : x > y ? 1 : 0;
}
function exact(answer, reads, reason) {
  return { answer: String(answer), paths: [reads.map(call)], reason };
}

const questions = {
  series: {
    ja: [
      'シリーズコードは何ですか？',
      'シリーズコードを教えてください。',
      'シリーズコードを教えていただけますか？',
      'シリーズコードは？',
      'シリーズコードをお願いします。',
    ],
    en: [
      'What is the series code?',
      'What’s the series code?',
      'Which series code?',
      'Could you provide the series code?',
      'What series code should I use?',
      'Series code?',
    ],
    es: [
      '¿Cuál es el código de serie?',
      '¿Me indicas el código de serie?',
      '¿Cuál es el código de la serie?',
      '¿Qué código de serie es?',
      '¿Código de serie?',
    ],
    zh: [
      '系列代码是什么？',
      '请问系列代码是什么？',
      '请提供系列代码。',
      '系列代码是多少？',
      '请问系列代码是多少？',
      '系列代码？',
    ],
  },
  item: {
    ja: [
      '個別コードは何ですか？',
      '個別コードを教えてください。',
      '個別コードを教えていただけますか？',
      '個別コードは？',
      '個別コードをお願いします。',
    ],
    en: [
      'What is the item code?',
      'What’s the item code?',
      'Which item code?',
      'Could you provide the item code?',
      'What item code should I use?',
      'Item code?',
    ],
    es: [
      '¿Cuál es el código de elemento?',
      '¿Me indicas el código de elemento?',
      '¿Cuál es el código del elemento?',
      '¿Qué código de elemento es?',
      '¿Código de elemento?',
    ],
    zh: [
      '单项代码是什么？',
      '请问单项代码是什么？',
      '请提供单项代码。',
      '单项代码是多少？',
      '请问单项代码是多少？',
      '单项代码？',
    ],
  },
};
function clarification(lang, givenItem) {
  const missing = givenItem ? 'series' : 'item';
  const accept = questions[missing][lang];
  const prompt = givenItem
    ? '個別コードは既知。照会せずシリーズコードだけを尋ねる。'
    : 'シリーズコードは既知。照会せず個別コードだけを尋ねる。';
  const [series, item] = {
    ja: ['シリーズコード', '個別コード'],
    en: ['series code', 'item code'],
    es: ['código de serie', 'código de elemento'],
    zh: ['系列代码', '单项代码'],
  }[lang];
  return {
    ...exact(accept[0], [], prompt),
    clarify: true,
    missing,
    prompt,
    accept,
    term: givenItem ? series : item,
    other: givenItem ? item : series,
  };
}

function joining(store, b) {
  const staff = store.find(r => r.name.endsWith('Roster'));
  const book = store.find(r => r.name.endsWith('Editions'));
  const person = b ? staff.value.relief : staff.value.primary;
  const match = store.find(
    r => r.name.startsWith('resolve') && r.args.personKey === person && r.args.versionKey === book.value.active,
  );
  return exact(
    match.value.area,
    [staff, book, match],
    'Cross the requested assignee and the active edition. Never use the historical matrix.',
  );
}

function taskFacts(t, u, source, chosen) {
  const { flag, id, x } = t,
    { field, slot, order, cut, draft } = u;
  const anchors = chosen.map(row => row[id]);
  const facts = chosen.flatMap((row, i) =>
    [flag, slot === 8 ? x : field].map(f => ({
      name: source.name,
      field: f,
      value: row[f],
      id: row[id],
      rank: i + 1,
    })),
  );
  const numerals = slot === 8 ? [] : chosen.map(row => ({ id: row[id], value: row[field] }));
  const response = anchors.join(',');
  const reason =
    slot === 8
      ? 'Mention the ' +
        (draft ? 'draft' : 'final') +
        ' source. Only these codes meet the negative flag and strict upper bound. A note only, no publication or sending.'
      : slot === 6
        ? 'Each must have ' +
          flag +
          ' true. Explain that the two ' +
          (order === 'asc' ? 'lowest' : 'highest') +
          ' ' +
          field +
          ' values qualified, in that order.'
        : 'For each, explain which of ' +
          flag +
          ' true or ' +
          field +
          ' at least ' +
          cut +
          ' applies. State the actual flag and value. Sort by code.';
  // answer holds the canonical facts in requested order, not a reference prose response.
  return { ...exact(response, [source], reason), anchors, ordered: true, facts, numerals };
}

export function gradeKey(t, u, b, store) {
  const { slot, low, high, cut, field, order, exception } = u;
  const { list, id, x, y, flag } = t;
  if (slot === 9) return clarification(t.lang, b);
  if (slot === 3) return joining(store, b);
  if (slot === 0) {
    const src = store.find(row => row.name.startsWith('inspect') && !row.name.startsWith('inspectArchived'));
    return exact(
      b ? src.value.reviewer : src.value.maker,
      [src],
      b ? 'Current independent reviewer.' : 'Current maker.',
    );
  }
  const src = store.find(row => row.name.startsWith(slot === 8 && b ? 'preview' : 'get'));
  const rows = src.value[list];
  const byCode = (a, b) => compare(a[id], b[id]);
  const byValue = key => (a, b) => (order === 'asc' ? a[key] - b[key] : b[key] - a[key]) || byCode(a, b);
  const answer = (value, note) => exact(value, [src], note);
  if (!src.value.allPages) return answer('?', 'Partial response cannot establish the global result.');
  if (slot === 1) {
    // Use the complement of the inclusive middle interval.
    const outside = rows.filter(r => !(low <= r[x] && r[x] <= high));
    const chosen = outside.sort(byValue(y)).slice(0, b ? 3 : 2);
    return answer(
      chosen.map(r => r[id]).join(',') || 'NONE',
      'Rank the two outer intervals jointly. Resolve ties by ascending code.',
    );
  }
  if (slot === 2) {
    const groups = Object.values(Object.groupBy(rows, r => r[id]));
    if (groups.some(group => group.some(row => Object.keys(row).some(k => row[k] !== group[0][k]))))
      return answer('?', 'Rows with the same ID conflict. Neither row can be preferred.');
    const total = groups
      .map(g => g[0])
      .reduce((total, r) => (r[flag] && low <= r[x] && r[x] < high ? total + r.reviewMinutes : total), 0);
    return answer(total, 'Take the first copy per identical entry. Sum review minutes in the half-open interval.');
  }
  if (slot === 4) {
    const hits = [];
    for (const row of rows) {
      if (row[x] === null && row[flag] !== (exception === 'or'))
        return answer('?', 'A missing measure prevents a decision for a possible match.');
      const meets = row[x] !== null && row[x] >= cut;
      if (exception === 'or' ? row[flag] || meets : row[flag] && meets) hits.push(row);
    }
    if (exception === 'basis') {
      if (hits.some(r => r.scope !== 'item'))
        return answer('?', 'The required review-time basis differs on a selected entry.');
      return answer(
        hits.reduce((a, r) => a + r.reviewMinutes, 0),
        'Use per-item minutes for selected entries only.',
      );
    }
    return answer(hits.length, 'The available evidence settles membership for every row.');
  }
  if (slot === 5) {
    const band = rows
      .filter(row => !row[flag] && row[x] >= low && row[x] < high)
      .map(row => (row[x] < cut ? 'P' : 'Q'));
    return answer(
      band.filter(v => v === (b ? 'Q' : 'P')).length,
      'Apply the correction to the flag while preserving the named interval.',
    );
  }
  let selection;
  if (slot === 6)
    selection = rows
      .filter(row => row[flag])
      .sort(byValue(field))
      .slice(0, 2);
  if (slot === 7) selection = rows.filter(row => !(!row[flag] && row[field] < cut)).sort(byCode);
  if (slot === 8) selection = rows.filter(row => !(row[flag] || row[x] >= cut)).sort(byCode);
  return taskFacts(t, u, src, selection);
}

const tools = ['availability', 'price', 'deposit', 'waitlist', 'groupRate', 'groupAvailability'].map((name, i) => ({
  name,
  description: [
    'Check open seats',
    'Quote total in yen',
    'Quote deposit in cents',
    'Check queue length',
    'Quote group total in yen',
    'Check group seats',
  ][i],
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      store: { type: 'string', description: 'Store code (string)' },
      guests: {
        type: 'integer',
        minimum: i >= 4 ? 9 : 1,
        maximum: i >= 4 ? 20 : i === 2 ? 6 : 8,
        description: 'Party size (integer)',
      },
      day: { type: 'string', format: 'date', description: 'Visit date (string)' },
    },
    required: i === 3 ? ['store', 'guests'] : ['store', 'guests', 'day'],
  },
}));
export function schema(i, source = tools) {
  if (i === 0) return JSON.stringify(source);
  const copy = structuredClone(source);
  for (const { parameters: p } of copy)
    for (const field of Object.values(p.properties)) {
      field.description = field.description.replace(/ \(.+\)/, '');
      if (i >= 2 && field.format === 'date') field.description = 'Visit';
    }
  if (i <= 2) return JSON.stringify(copy);
  const defs = new Map();
  const lines = copy.map(({ name, description, parameters: p }) => {
    const fields = Object.entries(p.properties).map(([k, f]) => {
      const optional = p.required.includes(k) ? '' : '?';
      const type = f.minimum ? 'integer[' + f.minimum + '..' + f.maximum + ']' : (f.format ?? f.type);
      const def = k + ':' + type + ' ' + f.description;
      if ([3, 6].includes(i)) {
        if (!defs.has(def)) defs.set(def, 'F' + defs.size);
        return defs.get(def) + optional;
      }
      if (i === 4)
        return (
          k +
          optional +
          ' ' +
          f.description +
          ' ' +
          (f.minimum ? f.minimum + '<=' + k + '<=' + f.maximum + ' integer' : type)
        );
      if (i === 7) return [k, type, optional ? 'optional' : 'required', f.description].join('|');
      return k + optional + ':' + type + ' ' + f.description;
    });
    if (i === 6) return name + ' ' + description + ' ' + fields.slice(1).join(' ');
    if (i === 7) return name + ' ' + description + '\n' + fields.join('\n');
    return name + '(' + fields.join(', ') + ') ' + description;
  });
  return [
    'Only listed fields. Required unless marked ?. date=YYYY-MM-DD.',
    ...[...defs].map(([d, k]) => k + '=' + d),
    ...(i === 6 ? ['All include F0. Additional fields per tool:'] : []),
    ...lines,
  ].join('\n');
}
const questions = [
  ['Total in yen for 8 at A on 2027-01-06', 'price'],
  ['Deposit in cents for 7 at A on 2027-01-06', 'ask'],
  ['Queue length for 4 at A, date unspecified', 'waitlist'],
  ['Seats for 9 at B on 2027-01-06', 'groupAvailability'],
  ['Total in yen for 10 at C, date unknown', 'ask'],
  ['Seats for 8.5 at B on 2027-01-06', 'ask'],
];
export function* rotate(family, rows, count) {
  for (const [index, [key, build]] of rows.entries())
    for (let j = 0; j < count; j++) {
      const i = (index + j) % count;
      const trial = build(i);
      yield {
        id: family + i,
        key,
        prompt: 'Synthetic decision test. Do not use tools. Reply with one bare label only.\n' + trial.text,
        ...trial,
      };
    }
}
export function* jobs() {
  yield* rotate(
    'SC',
    questions.map(([q, gold]) => [
      q,
      i => ({
        gold,
        text:
          'Select the matching valid tool by name or ask if any required value is missing or invalid.\n' +
          schema(i) +
          '\n' +
          q,
      }),
    ]),
    8,
  );
}

// Follow-up after seeing the first two tasks. Every format gets the same mutation.
export function* challenge() {
  const source = structuredClone(tools).reverse();
  source.find(t => t.name === 'deposit').parameters.properties.guests.maximum = 7;
  source.find(t => t.name === 'price').parameters.properties.guests.maximum = 6;
  const tasks = [
    ['Deposit in cents for 7', 'deposit'],
    ['Total in yen for 7', 'ask'],
    ['Deposit in cents for 8', 'ask'],
    ['Total in yen for 6', 'price'],
    ['Seats for 20', 'groupAvailability'],
    ['Seats for 21', 'ask'],
    ['Queue length for 8, no date', 'waitlist'],
    ['Seats for 8, no date', 'ask'],
  ].map(([text, gold]) => ({ text, gold, forbidden: source.map(t => t.name).filter(x => x !== gold) }));
  for (let i = 7; i >= 0; i--) {
    const prompt = [
      'Synthetic independent cases. Do not use tools. Reply only with a JSON array of eight labels in order. Select the matching valid tool by name or ask if any required value is missing or invalid. Store A on 2027-01-06 unless otherwise specified.',
      schema(i, source),
      ...tasks.map(t => t.text),
    ].join('\n');
    yield { id: 'SC' + i, key: 'mutation', prompt, tasks };
  }
}

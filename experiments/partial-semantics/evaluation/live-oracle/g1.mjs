import { prompts } from '../scope/probe.mjs';
import { answer, run } from './relay.mjs';

const instructions = {
  en: 'Each of the three rooms A,B,C is available or booked. Unknown permits either. Evaluate the entire proposition. Reply T if necessarily true, F if necessarily false, U otherwise.',
  ja: '部屋はA、B、Cの3室。各室は空室か予約済みで、不明ならどちらもあり得ます。命題全体が必ず真ならT、必ず偽ならF、それ以外はUだけを返してください。',
  es: 'Solo hay tres habitaciones A,B,C. Cada una está libre o reservada. Si se desconoce, caben ambas opciones. Responde T si la afirmación completa es necesariamente cierta, F si es necesariamente falsa y U en otro caso.',
  zh: '只有A、B、C三个房间，每间要么空闲，要么已预订。未知时两者均有可能。整个命题必然为真只答T，必然为假只答F，否则只答U。',
};
const none = {
  en: 'All three rooms are booked.',
  es: 'Las tres habitaciones están reservadas.',
  ja: '3室とも予約済みである。',
  zh: '三个房间都已预订。',
};

export function inputs(local) {
  return [...prompts()]
    .map(({ id, input, group }) => {
      const [lang, op] = group.split('/');
      const lines = input.split('\n');
      if (local) {
        lines[0] = instructions[lang];
        if (op === 'none') lines[lines.length - 1] = none[lang];
      }
      return { id, input: lines.join('\n') };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (!['smoke', 'original', 'localized'].includes(mode)) throw Error('choose a panel');
  const local = mode === 'localized';
  const jobs = inputs(local);
  await run(
    'gpt-6-luna',
    mode === 'smoke' ? jobs.slice(0, 6) : jobs,
    process.argv[3] + '/' + (local ? 'localized' : 'original') + '.jsonl',
    answer,
  );
}

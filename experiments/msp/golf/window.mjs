// Independent follow-up. Evaluate the same explicit roles at any position,
// with no dynamic vocabulary, training or language selection.
export default function windowParser(text) {
  const result = [];
  const offsets = new Uint32Array(text.length + 1);
  let i = 0,
    z = 0;
  for (const ch of text) {
    const n = ch.codePointAt(0);
    z += 1 + (n > 127) + (n > 2047) + (n > 65535);
    offsets[(i += ch.length)] = z;
  }
  const bytes = p => offsets[p];
  const matches = text.matchAll(
    /(?<![a-zA-Z\p{Nd}.,:/_#-])(?:(≥|>=|≤|<=|at least |at most |mindestens |höchstens |au moins |au plus |al menos |como máximo |至少|至多|最低|最大))?(\p{Nd}+(?:\.\p{Nd}+)?)(?:\s?((?:kg|km|cm|mm|mg|mL|ml|ms|USD|JPY|EUR|kWh|℃|%|％)(?![\p{L}\p{M}\p{N}/])|[年月日枚匹本個羽名人台冊杯泊元년월일명개](?!\p{sc=Han})))?(?:の([\p{sc=Han}\p{sc=Katakana}ー]+)(?=[がをとはにで、。]|$))?(以上|以下|이상|이하)?(?!\p{Nd}|[.,]\p{Nd})/dgu,
  );
  for (const m of matches) {
    const [, lead, n, u, x, tail] = m.indices;
    const emit = (kind, s) => result.push([kind, n.map(bytes), s.map(bytes)]);
    if (u) emit('unit', u);
    if (u && x) emit('quantity', x);
    if (lead || tail) {
      const k = lead || tail;
      if (text[k[1] - 1] === ' ') k[1]--;
      emit(/[≥>少低上상]|least|mindestens|moins|menos/.test(m[1] || m[5]) ? 'minimum' : 'maximum', k);
    }
  }
  return result;
}

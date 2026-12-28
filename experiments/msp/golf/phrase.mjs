// One complete expression. Native Unicode tables and TextEncoder belong
// to the JS host. Build and count the whole module, including its data.
export default function phrase(text) {
  const edges = [];
  const bytes = i => new TextEncoder().encode(text.slice(0, i)).length;
  const emit = (kind, from, to) => edges.push([kind, from.map(bytes), to.map(bytes)]);
  const match =
    /^(?:([\p{L}\p{M}]+)(?:\s*([×:：]))?\s*)?(\p{Nd}+(?:\.\p{Nd}+)?)\s*((?:kg|mm|cm|km|m|%|개|장|ตัว|ใบ|คัน)$|[匹個羽枚頭本冊人名つ台]|[个只头把张])?(の)?([\p{L}\p{M}]+?)?(?:がいる)?$/du.exec(
      text,
    );
  if (match) {
    const [, left, op, num, unit, of, right] = match.indices;
    if (left && !op && /[a-z]$/i.test(match[1]) && left[1] === num[0]) return [];
    const han = /^[\p{sc=Han}]{1,3}$/u.test(match[6]);
    if (unit && /[个只头把张]/.test(match[4]) && right && !han) return [];
    if (unit) emit('unit', num, unit);
    if (left && !right && (unit || op)) emit('quantity', num, left);
    if (right && !left && (unit ? of || han : /\s/u.test(text[num[1]]))) emit('quantity', num, right);
  } else {
    const m = /^(?:([≥≤])\s*(\p{Nd}+)|(\p{Nd}+)〜(\p{Nd}+))$/du.exec(text);
    if (m) {
      const [, cmp, n, l, r] = m.indices;
      if (cmp) emit(m[1] === '≥' ? 'minimum' : 'maximum', n, cmp);
      else emit('range', l, r);
    }
  }
  return edges;
}

// Independent size floor for the three slots only. No data from a product,
// question or observation. Abstain on unrecognized whole definitions.
export default function property(key, text) {
  if (!key || text.length > 512 || /\p{Cc}/u.test(text)) return;
  if (text.startsWith(key)) text = text.slice(key.length).match(/^(?: *は| is )(.+)$/)?.[1] || text;
  let m = /^この金額の通貨は([A-Z]{3})です。?$/u.exec(text);
  if (m) return { unit: m[1] };
  m = /^([一-鿿]+)は([一-鿿]+(?:込み|抜き))です。?$/u.exec(text);
  if (m) return { entity: m[1], modifier: m[2] };
  m = /^(\p{L}+)の(全長|有効長|長さ)を(\p{L}+)で(?:表す|表します|記録した値です|表した値です)。?$/u.exec(text);
  if (m && /[はがを]|のみ/u.test(m[1])) return;
  let [, e, k, u] = m || [];
  if (m) k = { 全長: 'total', 有効長: 'usable' }[k];
  else {
    m = /^(?:the )?(?:(total|usable) )?(?:length of (?:the )?([a-z]+)|([a-z]+) length) in ([a-z]+)\.?$/i.exec(text);
    if (!m || (!m[1] && m[3])) return;
    [, k, e, , u] = m;
    e ||= m[3];
    k = k?.toLowerCase();
  }
  const unit = ['mm', 'cm', 'm', 'km'].find((s, i) =>
    [s, ['milli', 'centi', '', 'kilo'][i] + 'meters', ['ミリ', 'センチ', '', 'キロ'][i] + 'メートル'].includes(
      u.replace('metres', 'meters'),
    ),
  );
  return unit && { entity: e, unit, modifier: k };
}

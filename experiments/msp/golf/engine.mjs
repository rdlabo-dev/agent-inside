// A rule maps capture slots to roles. Every emitted relation starts at n.
// Compile once, execute all templates over the original scalar sequence.
export function compile(source) {
  const rules = source.split('\n').map(row => {
    const [roles, ...parts] = row.split(' ');
    const pattern = parts
      .join(' ')
      .replaceAll('@', String.raw`(\d+(?:\.\d+)?)`)
      .replaceAll('&', String.raw`([\p{L}\p{M}]+)`)
      .replaceAll('~', String.raw`(?<![\da-zA-Z#._,/・·+\-])`)
      .replaceAll('§', String.raw`(?=$|[\s、。.,;!?，؛।])`);
    return [roles, new RegExp(pattern, 'gdu')];
  });

  return text => {
    const clean = text
      .replace(/「[^「」]*」|“[^“”]*”|"[^"]*"|«[^«»]*»/gu, m => '#'.repeat(m.length))
      .replace(/\p{Nd}/gu, m => '0'.repeat(m.length));
    const result = new Map(),
      pos = new Uint32Array(text.length + 1);
    let j = 0,
      k = 0;
    for (const c of text) {
      const n = c.codePointAt(0);
      k += 1 + (n > 127) + (n > 2047) + (n > 65535);
      pos[(j += c.length)] = k;
    }
    const span = ([a, b]) => [pos[a], pos[b]];
    for (const [roles, re] of rules) {
      for (const m of clean.matchAll(re)) {
        const from = m.indices[roles.indexOf('n') + 1];
        for (let i = 0; i < roles.length; i++) {
          const to = m.indices[i + 1];
          const r = { q: 'quantity', u: 'unit', l: 'minimum', h: 'maximum', r: 'range' }[roles[i]];
          if (r && to) result.set(r + from[0] + '/' + to[0], [r, span(from), span(to)]);
        }
      }
    }
    return [...result.values()];
  };
}

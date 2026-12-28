// Both modes below the graph level are experimental ablations.
export function createParser(bytes) {
  const module = new WebAssembly.Module(bytes);
  const { memory, input, output, analyze, capacity } = new WebAssembly.Instance(module).exports;
  const encode = new TextEncoder();
  const decode = new TextDecoder('utf-8', { fatal: true });
  const limit = capacity();
  function run(text, mode) {
    if (typeof text !== 'string' || !text.isWellFormed()) throw new TypeError('Expected a Unicode string');
    const { read, written } = encode.encodeInto(text, new Uint8Array(memory.buffer, input(), limit));
    if (read !== text.length && mode >= 4) return null;
    if (read !== text.length) throw new RangeError('Input exceeds ' + limit + ' UTF-8 bytes');
    const size = analyze(written, mode);
    if (!size) throw new Error('Invalid parser input');
    return JSON.parse(decode.decode(new Uint8Array(memory.buffer, output(), size)));
  }
  function parse(text, mode = 3) {
    if (![1, 2, 3].includes(mode)) throw new RangeError('Expected mode 1, 2 or 3');
    return run(text, mode);
  }
  function fields(mode, args) {
    if (args.some(s => typeof s !== 'string' || s.includes('\0') || !s.isWellFormed())) return null;
    if (args.reduce((n, s) => n + 1 + s.length, -1) > limit) return null;
    return run(args.join('\0'), mode);
  }
  parse.field = (key, label) => fields(4, [key, label]);
  parse.compareDecimal = (value, unit, condition) => fields(5, [value, unit, condition]);
  if (WebAssembly.Module.exports(module).some(x => x.name === 'equations'))
    parse.equation = (question, unit) => fields(6, [question, unit]);
  return parse;
}

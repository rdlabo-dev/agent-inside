// Both modes below the graph level are experimental ablations.
export function createParser(bytes) {
  const module = new WebAssembly.Module(bytes);
  const { memory, input, output, analyze, capacity } = new WebAssembly.Instance(module).exports;
  const encode = new TextEncoder();
  const decode = new TextDecoder('utf-8', { fatal: true });
  const limit = capacity();
  return function parse(text, mode = 3) {
    if (typeof text !== 'string' || !text.isWellFormed()) throw new TypeError('Expected a Unicode string');
    if (![1, 2, 3].includes(mode)) throw new RangeError('Expected mode 1, 2 or 3');
    const { read, written } = encode.encodeInto(text, new Uint8Array(memory.buffer, input(), limit));
    if (read !== text.length) throw new RangeError('Input exceeds ' + limit + ' UTF-8 bytes');
    const size = analyze(written, mode);
    if (!size) throw new Error('Invalid parser input');
    return JSON.parse(decode.decode(new Uint8Array(memory.buffer, output(), size)));
  };
}

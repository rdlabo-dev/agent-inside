// Compact, model-free ABI. Expose half-open UTF-8 spans without tokenizing
// or interpreting the text in the binding.
export function open(bytes) {
  const module = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(module).length) throw new Error('Unexpected import');
  const { IO, memory, analyze } = new WebAssembly.Instance(module).exports;
  const labels = ['', 'unit', 'quantity', 'minimum', 'maximum', 'range'];
  const input = new Uint8Array(memory.buffer, IO.value, 16384);
  const encoder = new TextEncoder();
  return text => {
    if (!text.isWellFormed()) throw new TypeError('Invalid Unicode');
    const { read, written } = encoder.encodeInto(text, input);
    if (read !== text.length) throw new RangeError('Too many bytes');
    const count = analyze(written);
    const table = new Uint16Array(memory.buffer, IO.value + 16400, count * 5);
    const rows = [];
    for (let i = 0; i < table.length; i += 5) {
      rows.push([labels[table[i]], [table[i + 1], table[i + 2]], [table[i + 3], table[i + 4]]]);
    }
    return rows;
  };
}

// Prototype only. 'visible' is a per-turn map of already disclosed read
// schemas. Never reconstruct it from a tool registry, a question or history.
export function descriptions(visible, receipts) {
  const byTool = new Map();
  for (const { name, value } of receipts) {
    const properties = visible.get(name)?.properties;
    if (!properties || value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(properties, key)) continue;
      const text = properties[key]?.description;
      if (typeof text !== 'string' || !text.trim()) continue;
      if (!byTool.has(name)) byTool.set(name, Object.create(null));
      byTool.get(name)[key] = text;
    }
  }
  return Object.fromEntries([...byTool].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function render(notes, project, style) {
  const fields = Object.entries(notes);
  if (!fields.length) return '';
  const entries = fields.flatMap(([name, properties]) =>
    Object.entries(properties).map(([key, description]) => [name, key, description]),
  );
  const flat =
    style.startsWith('flat') &&
    entries.every(([name, key]) => [name, key].every(part => /^[A-Za-z_][A-Za-z_0-9-]*$/u.test(part)));
  const result = Object.create(null);
  for (const [name, key, description] of entries) {
    const parsed = style.endsWith('Original') ? null : project(key, description);
    const value = style.endsWith('Object') ? parsed?.meaning : parsed?.compact;
    if (flat) result[name + '.' + key] = value ?? description;
    else (result[name] ??= Object.create(null))[key] = value ?? description;
  }
  return JSON.stringify(flat ? result : { lookupDescriptions: result }) + '\n';
}

// A host can track this eligibility directly. In the pinned replay we
// recognize the final lookup-limit call and pass that fact to this helper.
export function finalReads(request, atLimit) {
  if (!atLimit || request.tools?.length || request.responseFormat) return [];
  const i = request.prompt.findLastIndex(m => m.role === 'user');
  if (i < 0 || request.prompt[i].content[0]?.type !== 'text') return [];
  const reads = [];
  for (const msg of request.prompt.slice(i + 1)) {
    if (msg.role !== 'tool') continue;
    for (const { toolName, output } of msg.content) {
      if (output?.type === 'json') reads.push({ name: toolName, value: output.value });
    }
  }
  return reads;
}

export function finalNotes(request, visible, atLimit) {
  return descriptions(visible, finalReads(request, atLimit));
}

export function insert(request, line, maxBytes = 65536) {
  if (!line) return request;
  const prompt = request.prompt.slice();
  const i = prompt.findLastIndex(m => m.role === 'user');
  const [first, ...rest] = prompt[i].content;
  prompt[i] = { ...prompt[i], content: [{ ...first, text: line + first.text }, ...rest] };
  const updated = { ...request, prompt };
  return new TextEncoder().encode(JSON.stringify(updated)).length <= maxBytes ? updated : request;
}

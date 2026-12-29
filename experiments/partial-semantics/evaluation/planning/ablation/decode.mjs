// Restore only a jointly released stage in the original fixture vocabulary.
// The names in a role map do not authorize the operation.
export function decode(f, tools) {
  const [
    verb,
    roles,
    sources,
    values,
    slots,
    fields,
    unit,
    compare,
    logic,
    limits,
    order,
    aggregate,
    context,
    graph,
    coverage,
    reply,
  ] = f;
  if (!verb || !roles || !sources || !values || !slots || roles.length !== sources.length)
    throw new Error('Incomplete source roles');
  const direct = {};
  for (const [name, entries] of slots.inputs) {
    if (!sources.includes(name) || !Object.hasOwn(tools, name)) throw new Error('Unknown source');
    const selected = context?.options[context.selection - 1];
    const args = Object.fromEntries(entries.map(([key, i]) => [key, values[i === 'selected' ? selected : i]]));
    direct[name] = Object.fromEntries(
      Object.keys(tools[name].input)
        .filter(k => Object.hasOwn(args, k))
        .map(k => [k, args[k]]),
    );
  }
  const s = { sources, direct, banned: limits?.deny ?? [] };
  if (graph) {
    const bindings = graph.wiring ?? [];
    if (
      fields &&
      (bindings.length !== graph.edges.length ||
        graph.edges.some(([n, d]) => !bindings.some(([source, , dest]) => source === n && dest === d)))
    )
      throw new Error('Unbound edge');
    s.link = { edges: graph.edges, bindings, required: coverage?.required ?? [] };
    if (fields) s.link.result = order ? order.sequence.map(i => fields.results[i]) : fields.results;
  } else if (verb === 'lookup') {
    s.dialog = { when: context?.when ?? 'live', result: fields?.field, missing: slots.missing };
    if (slots.duration)
      s.dialog.duration = { arg: slots.duration, hours: values[unit.hours], minutes: values[unit.minutes] };
  } else if (coverage) {
    s.table = { complete: coverage.complete };
    if (fields && compare && logic) {
      const where = fields.where.map((key, i) => {
        const [op, index] = compare[i];
        const v = index === null ? logic.sign[i] : values[index];
        return [key, op, typeof v === 'number' ? v * (unit?.scale ?? 1) : v];
      });
      Object.assign(s.table, {
        list: fields.list,
        id: fields.id,
        where,
        logic: logic.logic,
        result: verb === 'select' ? 'ids' : aggregate.method,
        measure: fields.measure,
        basis: unit?.basis,
        unique: aggregate?.unique,
      });
      if (fields.sort) Object.assign(s.table, { sort: [fields.sort, order.order], take: order.take });
    }
  }
  return { s, format: reply?.format };
}

export function render(format, facts) {
  if (!format || !facts) return;
  if (format === 'ids' && facts.ids) return facts.ids.join(',') || 'NONE';
  if (format === 'integer' && (facts.count != null || facts.sum != null)) return String(facts.count ?? facts.sum);
  if (format === 'scalar' && facts.recorded != null) return String(facts.recorded);
  if (format === 'scalar' && facts.values?.length === 1) return String(facts.values[0]);
  if (format === 'tuple' && facts.values?.length > 1) return facts.values.join(',');
  if (format === 'lines') return (facts.ids ?? facts.values)?.join('\n') || 'NONE';
}

export function askDate(s, tools, lang) {
  const key = s.dialog?.missing;
  const spec = tools[s.sources[0]]?.input?.[key];
  if (key && s.sources.length === 1 && spec?.[0] === 'string' && /date|day/i.test(spec[1]))
    return { en: 'Which date?', ja: '何日ですか？', es: '¿Qué fecha?', zh: '哪一天？' }[lang];
}

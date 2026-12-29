// Independent control for flat, public JSON. The caller has already verified the
// call, arguments and result and supplies only the previously disclosed properties.
export function labelResult(properties, data) {
  if (!properties || !data || typeof data !== 'object' || Array.isArray(data)) return;
  const fields = [];
  for (const [key, value] of Object.entries(data)) {
    if (!Object.hasOwn(properties, key) || (value !== null && typeof value === 'object')) return;
    const label = properties[key]?.description;
    if (typeof label !== 'string' || !label.trim()) return;
    fields.push([key, label]);
  }
  if (fields.length) return { fields: Object.fromEntries(fields), data };
}

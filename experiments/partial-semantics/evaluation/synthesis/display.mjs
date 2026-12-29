import { labelResult } from '../labels.mjs';

function record(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function declared(row, props) {
  return record(row) && record(props) && Object.keys(row).every(k => Object.hasOwn(props, k) && record(props[k]));
}
function text(v) {
  return typeof v === 'string' && v.trim() !== '';
}

// Only explicit, one-hop references in a disclosed directory. Keep the original evidence.
function reference(data, properties, { field, list, id, label }) {
  if (![field, list, id, label].every(text) || field === list || id === label) return;
  if (!declared(data, properties) || !Object.hasOwn(data, field) || !Object.hasOwn(data, list)) return;
  const target = data[field],
    entries = data[list];
  if ((!text(target) && !Number.isSafeInteger(target)) || !Array.isArray(entries)) return;
  const columns = properties[list].items?.properties;
  const ids = new Set(),
    names = new Set();
  let match;
  for (const row of entries) {
    if (!declared(row, columns) || !Object.hasOwn(row, id) || !Object.hasOwn(row, label)) return;
    const key = row[id],
      value = row[label];
    if (typeof target !== typeof key || (!text(key) && !Number.isSafeInteger(key)) || !text(value)) return;
    const name = value.normalize('NFKC').trim();
    if (ids.has(key) || names.has(name)) return;
    ids.add(key);
    names.add(name);
    if (key === target) match = { [id]: key, [label]: value };
  }
  if (match) return { resolved: { [field]: match }, data };
}

function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value));
}
function packed(v) {
  return record(v) && Object.hasOwn(v, 'fields') && Object.hasOwn(v, 'rows');
}

function table(array) {
  if (array.length < 2 || !record(array[0])) return;
  const fields = Object.keys(array[0]);
  if (!fields.length) return;
  const rows = [];
  for (const row of array) {
    if (!record(row)) return;
    const keys = Object.keys(row);
    if (keys.length !== fields.length || keys.some((k, i) => k !== fields[i] || row[k] === undefined)) return;
    rows.push(Object.values(row));
  }
  const view = { fields, rows };
  if (bytes(view) < bytes(array)) return view;
}

function packRows(data) {
  if (Array.isArray(data)) return table(data);
  if (!record(data) || packed(data) || Object.values(data).some(packed)) return;
  // Arrays share no headers. Unchanged siblings contribute identical bytes to both serializations.
  let view;
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value)) continue;
    const replacement = table(value);
    if (!replacement) continue;
    view ??= { ...data };
    view[key] = replacement;
  }
  return view;
}

// The caller verifies the receipt and supplies only public JSON and previously visible properties.
export function display({ data, properties, refs, pack, restore }) {
  if (restore) {
    const view = refs ? reference(data, properties, refs) : labelResult(properties, data);
    if (view) return { data: view, kind: refs ? 'reference' : 'label' };
  }
  if (pack) {
    const view = packRows(data);
    if (view) return { data: view, kind: 'rows' };
  }
}

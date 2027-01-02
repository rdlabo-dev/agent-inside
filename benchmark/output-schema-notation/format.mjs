export const arms = [...'ABCDE'];

export function normalize(s, name = '', optional = false) {
  if (
    !s ||
    ['$ref', 'oneOf', 'allOf', 'prefixItems', 'patternProperties', 'contentSchema', 'if', 'not'].some(k => k in s) ||
    typeof s.additionalProperties === 'object'
  )
    throw Error('complex schema');
  if (s.anyOf) {
    if (s.anyOf.length !== 2 || !s.anyOf.some(x => x.type === 'null' && !x.description)) throw Error('union');
    const node = normalize(
      s.anyOf.find(x => x.type !== 'null'),
      name,
      optional,
    );
    if (s.description && node.doc) throw Error('multiple descriptions');
    return { ...node, nullable: true, doc: s.description ?? node.doc };
  }
  const types = [].concat(s.type);
  const base = types.filter(t => t !== 'null');
  if (
    base.length !== 1 ||
    !['integer', 'number', 'boolean', 'string', 'object', 'array'].includes(base[0]) ||
    /[\r\n\u2028\u2029]/.test(s.description ?? '')
  )
    throw Error('unsupported type or multiline description');
  const type = base[0] === 'integer' ? 'number' : base[0];
  const children =
    type === 'object'
      ? Object.entries(s.properties).map(([k, v]) => normalize(v, k, !s.required?.includes(k)))
      : type === 'array'
        ? [normalize(s.items)]
        : [];
  if (type === 'array' && children[0].doc !== undefined) throw Error('item description');
  return { name, optional, type, nullable: types.includes('null'), doc: s.description, children };
}
function key(n, arm) {
  return (
    (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(n.name) ? n.name : JSON.stringify(n.name)) +
    (n.optional && 'CDE'.includes(arm) ? '?' : '')
  );
}
function comment(n) {
  return n.doc === undefined ? '' : ' // ' + n.doc;
}
function literal(n, indent = '') {
  let t = n.type;
  if (t === 'array') {
    const child = n.children[0],
      item = literal(child, indent);
    t = (child.nullable ? '(' + item + ')' : item) + '[]';
  }
  if (t === 'object') {
    const pad = indent + '  ';
    t = n.children.length
      ? '{\n' +
        n.children.map(c => pad + key(c, 'D') + ': ' + literal(c, pad) + comment(c)).join('\n') +
        '\n' +
        indent +
        '}'
      : '{}';
  }
  return t + (n.nullable ? ' | null' : '');
}
export function format(root, arm) {
  if (arm === 'D') return literal(root) + comment(root);
  const lines = [];
  function visit(n, path) {
    const doc = comment(n);
    while (n.type === 'array') {
      if (arm !== 'A') path += arm === 'E' && n.nullable ? '[] | null' : '[]';
      n = n.children[0];
    }
    const typed = arm === 'E';
    const parent = n.children.length > 0;
    if (!parent || doc || (typed && n.nullable)) {
      lines.push(
        path +
          (typed
            ? ': ' + (parent ? 'object' : n.type === 'object' ? '{}' : n.type) + (n.nullable ? ' | null' : '')
            : '') +
          doc,
      );
    }
    for (const c of n.children) visit(c, (path ? path + '.' : '') + key(c, arm));
  }
  visit(root, root.type === 'object' && root.children.length && !root.nullable && root.doc === undefined ? '' : '$');
  return lines.join('\n');
}

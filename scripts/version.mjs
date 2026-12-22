import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Prepare the full edit before writing anything. No package resolution is needed.
export function setVersion(version) {
  const changes = new Map();
  function json(file) {
    const value = JSON.parse(readFileSync(file));
    changes.set(file, value);
    return value;
  }
  const root = json('package.json');
  const previous = root.version;
  function update(pkg, name = pkg.name) {
    if (pkg.version !== previous) throw new Error('Package versions disagree before release');
    pkg.version = version;
    if (name === '@agent-inside/mcp') {
      if (pkg.dependencies?.['@agent-inside/core'] !== previous) throw new Error('Check the MCP dependency on core');
      pkg.dependencies['@agent-inside/core'] = version;
    }
  }
  const lock = json('package-lock.json');
  const playground = json('playground/package-lock.json');
  update(root);
  update(lock);
  update(lock.packages['']);
  for (const file of globSync('sdk/typescript/*/package.json')) {
    const pkg = json(file);
    update(pkg);
    update(lock.packages[dirname(file).replaceAll('\\', '/')], pkg.name);
    const installed = playground.packages['node_modules/' + pkg.name];
    if (installed) update(installed, pkg.name);
  }
  for (const file of ['sdk/python/pyproject.toml', 'runtime/Cargo.toml', 'runtime/Cargo.lock']) {
    const text = readFileSync(file, 'utf8');
    const field = file.endsWith('.lock') ? /^name = "inside-turn"\nversion = "([^"]+)"$/m : /^version = "([^"]+)"$/m;
    if (text.match(field)?.[1] !== previous) throw new Error('Check version in ' + file);
    changes.set(
      file,
      text.replace(field, line => line.replace(previous, version)),
    );
  }
  for (const [file, value] of changes)
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
  return [...changes.keys()];
}

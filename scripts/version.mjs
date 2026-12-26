import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/;

export function releaseVersion(value) {
  const match = pattern.exec(value);
  if (!match) return;
  const [, major, minor, patch, rc] = match;
  const parts = [major, minor, patch].map(Number);
  if (!parts.every(Number.isSafeInteger) || (rc && !Number.isSafeInteger(Number(rc)))) return;
  return {
    version: value,
    parts,
    rank: rc ? Number(rc) : Infinity,
    python: rc ? parts.join('.') + 'rc' + rc : value,
    channel: rc ? 'next' : 'latest',
  };
}

export function compareVersions(left, right) {
  for (const i of [0, 1, 2]) {
    if (left.parts[i] !== right.parts[i]) return left.parts[i] - right.parts[i];
  }
  return left.rank === right.rank ? 0 : left.rank - right.rank;
}

if (import.meta.main) {
  const release = releaseVersion(JSON.parse(readFileSync('package.json')).version);
  if (!release) throw new Error('Invalid release version');
  if (process.argv[2] === '--outputs') {
    console.log('version=' + release.version);
    console.log('python=' + release.python);
    console.log('channel=' + release.channel);
  } else console.log(release.python);
}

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
    const python = file.endsWith('pyproject.toml');
    const before = python ? releaseVersion(previous).python : previous;
    const after = python ? releaseVersion(version).python : version;
    if (text.match(field)?.[1] !== before) throw new Error('Check version in ' + file);
    changes.set(
      file,
      text.replace(field, line => line.replace(before, after)),
    );
  }
  for (const [file, value] of changes)
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
  return [...changes.keys()];
}

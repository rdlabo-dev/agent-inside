import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkDocs, pinDocs } from './package-docs.mjs';
import { join, posix } from 'node:path';

const corePeers = ['@agent-inside/auth', '@agent-inside/mcp', '@agent-inside/otel'];

function checkCorePeer(manifest, version) {
  assert.equal(
    manifest.peerDependencies?.['@agent-inside/core'],
    version,
    manifest.name + ' requires a matching Core peer',
  );
}

export function pinned(name) {
  return name + '@' + JSON.parse(readFileSync('node_modules/' + name + '/package.json')).version;
}

export function packWorkspaces(root, names) {
  const selection = names ? names.map(name => '--workspace=@agent-inside/' + name) : ['--workspaces'];
  const packs = JSON.parse(
    execFileSync('npm', ['pack', ...selection, '--ignore-scripts', '--json', '--pack-destination', root], {
      encoding: 'utf8',
    }),
  );
  const byName = new Map(packs.map(pkg => [pkg.name, pkg]));
  const workspace = name => byName.get('@agent-inside/' + name);
  // Check before npm can resolve an incompatible peer from the registry.
  const version = workspace('core').version;
  for (const { name } of packs) {
    if (!corePeers.includes(name)) continue;
    const manifest = JSON.parse(readFileSync('sdk/typescript/' + posix.basename(name) + '/package.json', 'utf8'));
    checkCorePeer(manifest, version);
  }
  const tarball = name => join(root, workspace(name).filename);
  return { packs, workspace, tarball };
}

// Check the installed manifest and the files npm actually included.
export function checkPackage(pkg, cwd, coreVersion) {
  const base = join(cwd, 'node_modules', pkg.name);
  const manifest = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8'));
  assert.equal(manifest.name, pkg.name);
  assert.equal(manifest.version, pkg.version);
  assert.notEqual(coreVersion, '0.0.0', 'Set a package version before packing');
  assert.equal(manifest.version, coreVersion, pkg.name + ' must match the Core version');
  if (corePeers.includes(pkg.name)) checkCorePeer(manifest, coreVersion);
  const files = new Set(pkg.files.map(entry => entry.path));
  const requireFile = path => assert.ok(files.has(posix.normalize(path)), pkg.name + ' missing ' + path);
  requireFile('LICENSE');
  requireFile('README.md');
  const readme = readFileSync(join(base, 'README.md'), 'utf8');
  // Local previews simulate tag substitution. Tagged builds must already be pinned.
  checkDocs(process.env.GITHUB_REF_TYPE === 'tag' ? readme : pinDocs(readme, coreVersion), coreVersion);
  for (const entry of Object.values(manifest.exports)) {
    requireFile(entry.types);
    requireFile(entry.default);
  }
  for (const file of files) {
    if (!file.endsWith('.map')) continue;
    const map = JSON.parse(readFileSync(join(base, file), 'utf8'));
    for (const source of map.sources) requireFile(posix.join(posix.dirname(file), source));
  }
}

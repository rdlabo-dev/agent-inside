import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('release synchronizes the package graph and pushes an annotated tag with main', t => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'checkout');
  const remote = join(dir, 'origin.git');
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    npm_config_offline: 'true',
  };
  const run = (command, ...args) => execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const git = (...args) => run('git', ...args);
  const read = file => readFileSync(join(cwd, file), 'utf8');
  const files = globSync('sdk/typescript/*/package.json');
  for (const file of [
    'package.json',
    'package-lock.json',
    'playground/package-lock.json',
    'scripts/version.mjs',
    'scripts/release.mjs',
    'sdk/python/pyproject.toml',
    'runtime/Cargo.toml',
    'runtime/Cargo.lock',
    ...files,
  ])
    cpSync(file, join(cwd, file));
  const current = JSON.parse(read('package.json')).version;
  const base = current === '0.0.0' ? '0.2.0' : current;
  const [major, minor] = base.split('.');
  const version = major + '.' + (Number(minor) + 1) + '.0';
  writeFileSync(join(cwd, 'CHANGELOG.md'), '## ' + version + '\n\nA release.\n');
  git('init', '-b', 'main');
  git('init', '--bare', remote);
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('remote', 'add', 'origin', remote);
  git('add', '.');
  git('commit', '-m', 'test: prepare release');
  git('tag', 'v' + base);
  git('push', 'origin', 'main', '--tags');
  const release = arg => run('npm', 'run', 'release', arg);
  writeFileSync(join(cwd, 'dirty'), 'pending');
  assert.throws(() => release(version), /clean main/);
  rmSync(join(cwd, 'dirty'));
  assert.throws(() => release('patch'), /release notes/);
  assert.throws(() => release(base));
  const previous = '## ' + base + '\n\nPrevious release.\n';
  const prepare = notes => {
    writeFileSync(join(cwd, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\n' + notes + previous);
    git('commit', '-am', 'docs: update release notes');
    git('push', 'origin', 'main');
  };
  prepare('');
  assert.throws(() => release('minor'), /release notes/);
  prepare('Pending.\n\n## ' + version + '\n\nAlready numbered.\n\n');
  assert.throws(() => release('minor'), /Conflicting release notes/);
  prepare('See [the guide](docs/README.md).\n\n');
  release('minor');
  const notes = git('show', 'v' + version + ':CHANGELOG.md');
  assert.ok(notes.includes('## Unreleased\n\n## ' + version + '\n'));
  assert.ok(notes.includes('/blob/v' + version + '/docs/README.md'));
  assert.ok(notes.includes('/compare/v' + base + '...v' + version));
  assert.ok(notes.endsWith(previous.trim()));
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('cat-file', '-t', 'v' + version), 'tag');
  assert.equal(git('--git-dir=' + remote, 'rev-parse', 'v' + version + '^{}'), git('rev-parse', 'HEAD'));
  assert.equal(git('--git-dir=' + remote, 'rev-parse', 'main'), git('rev-parse', 'HEAD'));
  for (const file of ['package.json', ...files]) assert.equal(JSON.parse(read(file)).version, version);
  for (const file of ['package-lock.json', 'playground/package-lock.json']) {
    const { packages } = JSON.parse(read(file));
    const mcp = packages['sdk/typescript/mcp'] ?? packages['node_modules/@agent-inside/mcp'];
    assert.equal(mcp.version, version);
    assert.equal(mcp.dependencies['@agent-inside/core'], version);
  }
  for (const file of ['sdk/python/pyproject.toml', 'runtime/Cargo.toml', 'runtime/Cargo.lock'])
    assert.ok(read(file).includes('version = "' + version + '"'));
});

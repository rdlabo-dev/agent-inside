import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { releaseVersion } from '../scripts/version.mjs';
import { pendingWheels } from '../scripts/wheels.mjs';

test('candidate tags use the next channel and the normalized Python version', () => {
  assert.equal(releaseVersion('1.0.0').channel, 'latest');
  assert.equal(releaseVersion('1.0.0-rc.1').channel, 'next');
  assert.equal(releaseVersion('1.0.0-rc.1').python, '1.0.0rc1');
  for (const invalid of ['1.0.0-rc.0', '1.0.0-rc.01', '1.0.0rc1', '1.0.0-beta.1', '1.0.0-rc.9007199254740992'])
    assert.equal(releaseVersion(invalid), undefined);
});

test('wheel retries preserve the macOS 11 deployment target and published digests', () => {
  const prefix = 'agent_inside-1.0.0-cp312-abi3-';
  const tags = ['manylinux_2_17_x86_64', 'manylinux_2_17_aarch64', 'win_amd64', 'macosx_11_0_arm64'];
  const local = new Map(tags.map(tag => [prefix + tag + '.whl', tag]));
  const files = [...local].map(([filename, sha256]) => ({ filename, digests: { sha256 } }));
  assert.deepEqual(pendingWheels('1.0.0', local, files.slice(1)), [files[0].filename]);
  assert.deepEqual(pendingWheels('1.0.0', local, files), []);
  local.set(files[0].filename, 'changed');
  assert.throws(() => pendingWheels('1.0.0', local, files), /Conflicting PyPI file/);
  local.delete(files[3].filename);
  local.set(prefix + 'macosx_12_0_arm64.whl', 'new');
  assert.throws(() => pendingWheels('1.0.0', local, []), /Expected the tested/);
});

test('release synchronizes the package graph and pushes an annotated tag with main', t => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'checkout');
  const remote = join(dir, 'origin.git');
  const env = {
    PATH: dir + ':' + process.env.PATH,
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
  const base = current === '0.0.0' ? '0.2.0' : current.split('-')[0];
  const [major, minor] = base.split('.');
  const version = major + '.' + (Number(minor) + 1) + '.0';
  git('init', '-b', 'main');
  git('init', '--bare', remote);
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('remote', 'add', 'origin', remote);
  git('add', '.');
  git('commit', '-m', 'test: prepare release');
  git('tag', 'v' + base);
  git('push', 'origin', 'main', '--tags');
  const release = (arg, input = '') => execFileSync('npm', ['run', 'release', arg], { cwd, env, input, stdio: 'pipe' });
  writeFileSync(join(cwd, 'dirty'), 'pending');
  assert.throws(() => release(version), /clean main/);
  rmSync(join(cwd, 'dirty'));
  assert.throws(() => release(version), /release notes/);
  assert.throws(() => release(base));
  assert.throws(() => release(version, '  \n'), /release notes/);
  assert.equal(git('status', '--porcelain'), '');
  const body = '## Changes\n\n予約 [guide](docs/README.md)\n\n- Keep `code` and #123.';
  release(current === base ? 'minor' : version, body);
  const notes = git('tag', '--list', 'v' + version, '--format=%(contents)');
  const repo = 'https://github.com/rdlabo-dev/agent-inside';
  const linked = body.replace('docs/', `${repo}/blob/v${version}/docs/`);
  assert.equal(notes, `${linked}\n\n[Compare changes](${repo}/compare/v${base}...v${version})`);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('cat-file', '-t', 'v' + version), 'tag');
  assert.equal(git('--git-dir=' + remote, 'rev-parse', 'v' + version + '^{}'), git('rev-parse', 'HEAD'));
  assert.equal(git('--git-dir=' + remote, 'rev-parse', 'main'), git('rev-parse', 'HEAD'));
  // Main may advance after the release. Match the remote annotated tag, not the current HEAD.
  const tag = 'v' + version;
  const original = git('rev-parse', tag);
  const commit = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-m', 'docs: update examples');
  git('push', 'origin', 'main');
  const main = git('rev-parse', 'HEAD');
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh
case "$*" in
  "run list --workflow release.yml --event push --commit ${commit} --json databaseId,headBranch,status,conclusion") cat "$HOME/runs" ;;
  *) echo "$*" >> "$HOME/commands" ;;
esac
`,
    { mode: 0o755 },
  );
  const retry = value => run('npm', 'run', 'release', value, '--', '--retry');
  const failed = { databaseId: 42, headBranch: tag, status: 'completed', conclusion: 'failure' };
  const other = { ...failed, databaseId: 17, headBranch: 'v' + base };
  const runs = (...rows) => writeFileSync(join(dir, 'runs'), JSON.stringify([other, ...rows]));
  assert.throws(() => retry(base), /Retry requires/);
  runs();
  assert.throws(() => retry(version), /No release run/);
  runs({ ...failed, status: 'in_progress', conclusion: '' });
  assert.throws(() => retry(version), /in_progress/);
  runs({ ...failed, conclusion: 'success' }, failed);
  assert.throws(() => retry(version), /success/);
  runs(failed);
  retry(version);
  assert.equal(readFileSync(join(dir, 'commands'), 'utf8').trim(), 'run rerun 42 --failed');
  assert.equal(git('rev-parse', tag), original);
  assert.equal(git('rev-parse', 'HEAD'), main);
  for (const file of ['package.json', ...files]) assert.equal(JSON.parse(read(file)).version, version);
  for (const file of ['package-lock.json', 'playground/package-lock.json']) {
    const { packages } = JSON.parse(read(file));
    const mcp = packages['sdk/typescript/mcp'] ?? packages['node_modules/@agent-inside/mcp'];
    assert.equal(mcp.version, version);
    assert.equal(mcp.dependencies['@agent-inside/core'], version);
  }
  for (const file of ['sdk/python/pyproject.toml', 'runtime/Cargo.toml', 'runtime/Cargo.lock'])
    assert.ok(read(file).includes('version = "' + version + '"'));

  const next = major + '.' + (Number(minor) + 2) + '.0';
  release(next + '-rc.1', body);
  assert.ok(read('sdk/python/pyproject.toml').includes('version = "' + next + 'rc1"'));
  assert.equal(JSON.parse(read('package.json')).version, next + '-rc.1');
  const candidate = git('rev-parse', 'HEAD');
  assert.equal(
    run('node', 'scripts/version.mjs', '--outputs'),
    `version=${next}-rc.1\npython=${next}rc1\nchannel=next`,
  );
  assert.throws(() => release('minor', body), /exact version/);
  const patch = version.replace(/\.0$/, '.1');
  assert.throws(() => release(patch, body), /newer/);
  retry(version);
  assert.equal(readFileSync(join(dir, 'commands'), 'utf8').trim(), 'run rerun 42 --failed\nrun rerun 42 --failed');
  assert.throws(() => retry(base), /Retry requires/);
  assert.equal(git('rev-parse', 'HEAD'), candidate);
  assert.equal(git('status', '--porcelain'), '');
  // A reviewed return to stable sources on main can ship a patch without the RC changes.
  git('restore', '--source=' + main, '--', '.');
  git('commit', '-am', 'fix: prepare stable sources for a patch');
  git('push', 'origin', 'main');
  release(patch, body);
  assert.equal(JSON.parse(read('package.json')).version, patch);
  assert.throws(() => retry(version), /Retry requires/);
  assert.throws(() => release(next + '-rc.1', body), /newer/);
  release(next + '-rc.10', body);
  assert.throws(() => release(next + '-rc.2', body), /newer/);
  assert.throws(() => release(next + '-rc.01', body));
  release(next, body);
  assert.ok(read('sdk/python/pyproject.toml').includes('version = "' + next + '"'));
  assert.throws(() => release(next + '-rc.11', body), /newer/);
});

test('installed waits only for registry propagation and bounds retries', () => {
  const run = (message, failures = 2) =>
    execFileSync(
      'bash',
      [
        '-ec',
        `
      source scripts/wait-for-package.sh
      sleeps=0
      sleep() { sleeps=$((sleeps + 1)); }
      probe() {
        if ((sleeps < FAILURES)); then
          echo "$MESSAGE" >&2
          return 1
        fi
        echo installed
      }
      wait_for_package probe
    `,
      ],
      { env: { ...process.env, MESSAGE: message, FAILURES: failures }, stdio: 'pipe', encoding: 'utf8' },
    );
  const missing = 'Error: Missing on PyPI: agent_inside-0.5.0.whl';
  assert.match(run(missing), /installed/);
  assert.match(run('ERROR: No matching distribution found for agent-inside==0.5.0'), /installed/);
  assert.match(
    run('npm error 404 Not Found - GET https://registry.npmjs.org/@agent-inside/mcp/-/mcp-0.5.0.tgz - Not found'),
    /installed/,
  );
  assert.throws(() => run('Error: Conflicting PyPI file: bad.whl', 1), /Conflicting PyPI/);
  assert.throws(() => run('npm error code EINTEGRITY', 1), /EINTEGRITY/);
  assert.throws(() => run(missing, 100), /Missing on PyPI/);
});

test('installed waits for the selected npm distribution tag and checks the integrity of that same version', () => {
  const run = (first, channel = 'latest') =>
    execFileSync(
      'bash',
      [
        '-ec',
        `
      source scripts/wait-for-package.sh
      sleep() { FIRST=ready; }
      npm() {
        [[ "$4" == "@agent-inside/core@$CHANNEL" ]] || return 1
        case "$FIRST" in
          stale) echo '{"version":"0.5.0","dist.integrity":"old"}' ;;
          missing) echo 'npm error code E404' >&2; return 1 ;;
          denied) echo 'npm error code E403' >&2; return 1 ;;
          conflict) echo '{"version":"0.6.0","dist.integrity":"wrong"}' ;;
          ready) echo '{"version":"0.6.0","dist.integrity":"expected"}' ;;
        esac
      }
      wait_for_package verify_npm_tag @agent-inside/core 0.6.0 expected "$CHANNEL"
    `,
      ],
      { env: { ...process.env, FIRST: first, CHANNEL: channel }, stdio: 'pipe', encoding: 'utf8', timeout: 5000 },
    );
  for (const state of ['stale', 'missing']) assert.match(run(state), /@agent-inside\/core@0\.6\.0/);
  assert.match(run('ready', 'next'), /Verified/);
  assert.throws(() => run('conflict'), /Integrity mismatch/);
  assert.throws(() => run('denied'), /E403/);
});

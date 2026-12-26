import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { compareVersions, releaseVersion, setVersion } from './version.mjs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

const [request, ...extra] = process.argv.slice(2);
const increments = ['major', 'minor', 'patch'];
const retry = extra.length === 1 && extra[0] === '--retry';
if ((extra.length && !retry) || (!increments.includes(request) && !releaseVersion(request)))
  throw new Error('Choose major, minor, patch or X.Y.Z or X.Y.Z-rc.N.');
if (git('branch', '--show-current') !== 'main' || git('status', '--porcelain'))
  throw new Error('Release from a clean main branch.');

const head = git('rev-parse', 'HEAD');
if (git('ls-remote', '--refs', 'origin', 'refs/heads/main') !== head + '\trefs/heads/main')
  throw new Error('Sync main with origin before releasing.');

// The rebuilt SDK starts at 0.0.0. Use published tags even in a shallow checkout.
const tags = git('ls-remote', '--refs', 'origin', 'refs/tags/v*')
  .split('\n')
  .map(line => releaseVersion(line.split('refs/tags/v')[1]))
  .filter(Boolean)
  .sort(compareVersions);
const current = JSON.parse(readFileSync('package.json')).version;
const latest = tags.at(-1);
const stable = tags.findLast(tag => tag.channel === 'latest') ?? releaseVersion(current);
if (retry) {
  if (request !== current || request !== latest?.version)
    throw new Error('Retry requires the current version and a matching latest tag.');
  // PyPI accepts only tag refs. Reuse the push run, even if main has moved on.
  const tag = 'v' + request;
  const commit = git('ls-remote', 'origin', 'refs/tags/' + tag + '^{}').split('\t')[0];
  if (!commit) throw new Error('Expected an annotated release tag: ' + tag);
  const runs = execFileSync(
    'gh',
    [
      'run',
      'list',
      '--workflow',
      'release.yml',
      '--event',
      'push',
      '--commit',
      commit,
      '--json',
      'databaseId,headBranch,status,conclusion',
    ],
    { encoding: 'utf8' },
  );
  const run = JSON.parse(runs).find(row => row.headBranch === tag);
  if (!run) throw new Error('No release run for ' + tag + ' at ' + commit);
  if (run.status !== 'completed' || !['failure', 'cancelled', 'timed_out'].includes(run.conclusion))
    throw new Error('Cannot retry ' + tag + ': ' + (run.conclusion || run.status));
  execFileSync('gh', ['run', 'rerun', String(run.databaseId), '--failed'], { stdio: 'inherit' });
  process.exit(0);
}
const baseline = stable.parts;
const index = increments.indexOf(request);
if (index >= 0 && (latest?.channel === 'next' || releaseVersion(current)?.channel === 'next'))
  throw new Error('After a release candidate, specify the exact version.');
const version = index < 0 ? request : baseline.map((n, i) => (i < index ? n : i === index ? n + 1 : 0)).join('.');
const tag = 'v' + version;
const candidate = releaseVersion(version);
if (!candidate) throw new Error('Invalid release version');
for (const previous of [latest, releaseVersion(current)]) {
  if (previous && compareVersions(candidate, previous) <= 0)
    throw new Error('Expected a version newer than ' + previous.version);
}
if (git('tag', '--list', tag)) throw new Error('Local tag already exists: ' + tag);
const input = process.stdin.isTTY ? '' : readFileSync(0, 'utf8').replaceAll('\r\n', '\n').trim();
if (!input) throw new Error('Pass Markdown release notes on stdin before tagging.');
const repo = 'https://github.com/rdlabo-dev/agent-inside';
const notes = input.replaceAll('](docs/', `](${repo}/blob/${tag}/docs/`);
const compare = `[Compare changes](${repo}/compare/v${stable.version}...${tag})`;

const files = setVersion(version);
git('add', '--', ...files);
git('commit', '-m', 'chore(release): ' + version);
execFileSync('git', ['tag', '-a', tag, '--cleanup=verbatim', '-F', '-'], { input: `${notes}\n\n${compare}\n` });
git('push', '--atomic', 'origin', 'refs/heads/main', 'refs/tags/' + tag);

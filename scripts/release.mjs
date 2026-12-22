import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setVersion } from './version.mjs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

const [request, ...extra] = process.argv.slice(2);
const increments = ['major', 'minor', 'patch'];
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (extra.length || (!increments.includes(request) && !stable.test(request)))
  throw new Error('Choose major, minor, patch or a stable X.Y.Z version.');
if (git('branch', '--show-current') !== 'main' || git('status', '--porcelain'))
  throw new Error('Release from a clean main branch.');

const head = git('rev-parse', 'HEAD');
if (git('ls-remote', '--refs', 'origin', 'refs/heads/main') !== head + '\trefs/heads/main')
  throw new Error('Sync main with origin before releasing.');

// The rebuilt SDK starts at 0.0.0. Use published tags even in a shallow checkout.
const tags = git('ls-remote', '--refs', '--sort=-version:refname', 'origin', 'refs/tags/v*')
  .split('\n')
  .map(line => line.split('refs/tags/v')[1]);
const current = JSON.parse(readFileSync('package.json')).version;
const latest = tags.find(tag => stable.test(tag)) ?? current;
const baseline = latest.split('.').map(Number);
const index = increments.indexOf(request);
const version = index < 0 ? request : baseline.map((n, i) => (i < index ? n : i === index ? n + 1 : 0)).join('.');
const tag = 'v' + version;
for (const previous of [latest, current]) {
  const parts = previous.split('.').map(Number);
  const difference = version
    .split('.')
    .map((n, i) => Number(n) - parts[i])
    .find(n => n !== 0);
  if (!(difference > 0)) throw new Error('Expected a version newer than ' + previous);
}
if (git('tag', '--list', tag)) throw new Error('Local tag already exists: ' + tag);
const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
const pending = sections[1]?.startsWith('Unreleased\n') && sections[1].slice('Unreleased'.length).trim();
const numbered = sections.slice(1).filter(section => section.startsWith(version + '\n'));
if (numbered.length > 1 || (pending && numbered.length)) throw new Error('Conflicting release notes for ' + version);
if (!pending && !numbered[0]?.slice(version.length).trim())
  throw new Error('Add release notes for ' + version + ' before tagging.');

const files = setVersion(version);
if (pending) {
  const repo = 'https://github.com/rdlabo-dev/agent-inside';
  const notes = pending.replaceAll('](docs/', `](${repo}/blob/${tag}/docs/`);
  const compare = `[Compare changes](${repo}/compare/v${latest}...${tag})`;
  sections.splice(1, 1, 'Unreleased\n\n', `${version}\n\n${notes}\n\n${compare}\n\n`);
  writeFileSync('CHANGELOG.md', sections.join('## '));
  files.push('CHANGELOG.md');
}
git('add', '--', ...files);
git('commit', '-m', 'chore(release): ' + version);
git('tag', '-a', tag, '-m', tag);
git('push', '--atomic', 'origin', 'refs/heads/main', 'refs/tags/' + tag);

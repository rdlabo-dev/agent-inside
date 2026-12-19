import { execFileSync } from 'node:child_process';

const blockFetch = `
  globalThis.fetch = async () => {
    process.exitCode = 1;
    throw new Error('Unexpected fetch in offline example');
  };
`;

export function runOfflineExample(file, ...args) {
  return execFileSync(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(blockFetch), 'examples/typescript/' + file, ...args],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8', env: {} },
  ).trim();
}

// Install the candidate tarballs into the standalone app until the first npm release.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packWorkspaces, pinned } from './packages.mjs';

const dest = mkdtempSync(join(tmpdir(), 'nest-example-'));
try {
  const packages = ['core', 'mcp'];
  const { tarball } = packWorkspaces(dest, packages);
  execFileSync(
    'npm',
    [
      'install',
      '--no-save',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      pinned('ai'),
      pinned('zod'),
      ...packages.map(tarball),
    ],
    { cwd: 'examples/typescript/serverless-nestjs', stdio: 'inherit' },
  );
} finally {
  rmSync(dest, { recursive: true, force: true });
}

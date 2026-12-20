import { copyFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// tsc leaves obsolete outputs and source maps behind when a module moves.
const workspace = process.cwd();
if (dirname(workspace) !== fileURLToPath(new URL('../sdk/typescript', import.meta.url)))
  throw new Error('Run this from a TypeScript SDK workspace');
rmSync(join(workspace, 'dist'), { recursive: true, force: true });

// Ship the same option checks in each adapter without adding a public Core import.
if (['auth', 'mcp'].includes(basename(workspace))) {
  copyFileSync(join(workspace, '../core/src/utils/options.ts'), join(workspace, 'src/options.generated.ts'));
}
if (basename(workspace) === 'mcp') {
  copyFileSync(join(workspace, '../auth/src/access.ts'), join(workspace, 'src/access.generated.ts'));
  copyFileSync(join(workspace, '../core/src/tools/adapter.ts'), join(workspace, 'src/adapter.generated.ts'));
}

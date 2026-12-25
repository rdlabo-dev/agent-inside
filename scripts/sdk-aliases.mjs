// Resolve workspace imports to their source, before package exports point into dist/.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const alias = {};
for (const dir of readdirSync('sdk/typescript')) {
  const root = resolve('sdk/typescript', dir);
  if (!existsSync(resolve(root, 'package.json'))) continue;
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  for (const [key, entry] of Object.entries(pkg.exports)) {
    const name = pkg.name + key.slice(1);
    const source = entry.types.replace('./dist/', './src/').replace('.d.ts', '.ts');
    alias[name + '$'] = realpathSync(resolve(root, source));
  }
}

export default { resolve: { alias } };

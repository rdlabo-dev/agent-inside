import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application } from 'typedoc';
import ts from 'typescript';
import sdk from './sdk-aliases.mjs';

const app = await Application.bootstrapWithPlugins({
  plugin: ['typedoc-plugin-markdown'],
  name: 'TypeScript API',
  router: 'module',
  flattenOutputFiles: true,
  alwaysCreateEntryPointModule: true,
  readme: 'none',
  disableSources: true,
  excludeInternal: true,
  useCodeBlocks: true,
  expandParameters: true,
  parametersFormat: 'table',
  hideBreadcrumbs: true,
});
const { alias } = sdk.resolve;
const { config } = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, process.cwd());
const program = ts.createProgram(Object.values(alias), options);
const checker = program.getTypeChecker();

// TypeDoc can copy a sibling overload's description. Check the declarations before conversion.
function requireComment(node) {
  const documented = ts
    .getJSDocCommentsAndTags(node)
    .some(doc => ts.isJSDoc(doc) && ts.getTextOfJSDocComment(doc.comment)?.trim());
  if (!documented) throw new Error(`Missing JSDoc for ${node.name.getText()} in ${node.getSourceFile().fileName}`);
  if (ts.isInterfaceDeclaration(node)) {
    for (const method of node.members.filter(ts.isMethodSignature)) requireComment(method);
  }
}

const entries = Object.entries(alias).map(([key, file]) => {
  const sourceFile = program.getSourceFile(file);
  for (const exported of checker.getExportsOfModule(checker.getSymbolAtLocation(sourceFile))) {
    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    for (const node of symbol.getDeclarations()) {
      if (!checker.isImplementationOfOverload(node)) requireComment(node);
    }
  }
  return { displayName: key.slice(0, -1), program, sourceFile };
});
const project = app.converter.convert(entries);
const dir = 'docs/api';
const temp = mkdtempSync(join(tmpdir(), 'inside-api-'));
try {
  await app.outputs.writeOutput({ name: 'markdown', path: temp }, project);
  if (app.logger.hasWarnings() || app.logger.hasErrors()) throw new Error('Check TypeScript API documentation');
  writeFileSync(
    join(temp, 'python.md'),
    execFileSync('.venv/bin/python', ['scripts/python-api.py'], { encoding: 'utf8' }),
  );
  const update = process.argv.includes('--write');
  if (update) mkdirSync(dir, { recursive: true });
  const files = readdirSync(temp);
  const stale = [];
  for (const file of readdirSync(dir)) {
    if (!files.includes(file)) {
      if (update && file.endsWith('.md')) rmSync(join(dir, file));
      else stale.push(file);
    }
  }
  for (const file of files) {
    // TypeDoc leaves a space after commas in multiline signatures.
    const data = readFileSync(join(temp, file), 'utf8').replace(/[ \t]+$/gm, '');
    const target = join(dir, file);
    if (update) writeFileSync(target, data);
    else if (!ts.sys.fileExists(target) || data !== readFileSync(target, 'utf8')) stale.push(file);
  }
  if (stale.length) throw new Error('Run npm run api:update for ' + stale.join(', '));
} finally {
  rmSync(temp, { recursive: true, force: true });
}

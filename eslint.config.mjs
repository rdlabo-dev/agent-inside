import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const unused = { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true };

// func-style also targets local helpers, where expression arrows are useful.
const moduleVariable =
  ':matches(Program, ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator:not([id.typeAnnotation])';

const moduleFunction = {
  selector:
    `:matches(ExportDefaultDeclaration, ${moduleVariable}) > ` +
    ':matches(ArrowFunctionExpression, FunctionExpression)',
  message: 'Use a function declaration for module-level helpers and exports.',
};

const declarations = [
  'function',
  'function-overload',
  'type',
  'interface',
  {
    selector:
      '[declaration.type=/^(FunctionDeclaration|TSDeclareFunction|TSTypeAliasDeclaration|TSInterfaceDeclaration)$/]',
  },
];

const sdkRoots = ['sdk/typescript/*/src', 'plugins/sdk/typescript', 'plugins/{calculators,test}/*/sdk/typescript'];
const sdkSource = sdkRoots.map(root => `${root}/**/*.ts`);
const typeFiles = sdkRoots.map(root => `${root}/**/types.ts`);

export default defineConfig(
  { linterOptions: { noInlineConfig: true } },
  globalIgnores([
    '**/dist/**',
    '**/coverage/**',
    '**/.wrangler/**',
    '**/.venv/**',
    '**/target/**',
    'playground/python/turn.js',
    'playground/.angular/**',
  ]),
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: { 'no-unused-vars': ['error', unused] },
  },
  {
    files: ['**/*.{ts,mts,cts}'],
    extends: [js.configs.recommended, ts.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', unused],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,mts,cts}'],
    rules: {
      'object-shorthand': ['error', 'methods', { avoidExplicitReturnArrows: true }],
      'prefer-arrow-callback': 'error',
      'no-restricted-syntax': ['error', moduleFunction],
    },
  },
  {
    files: sdkSource,
    ignores: ['**/*.spec.ts', '**/*.d.ts', ...typeFiles],
    rules: {
      'no-restricted-syntax': [
        'error',
        moduleFunction,
        {
          selector: 'TSTypeAliasDeclaration, TSInterfaceDeclaration',
          message: 'Define types and interfaces in types.ts.',
        },
      ],
    },
  },
  {
    files: typeFiles,
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Program > :not(TSTypeAliasDeclaration, TSInterfaceDeclaration, ' +
            'ImportDeclaration[importKind="type"], ExportNamedDeclaration[exportKind="type"], ' +
            'ExportAllDeclaration[exportKind="type"])',
          message: 'Only type aliases, interfaces, import type and export type are allowed in types.ts.',
        },
      ],
    },
  },
  {
    files: sdkSource,
    ignores: ['**/*.spec.ts'],
    plugins: { '@stylistic': stylistic },
    rules: {
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: declarations, next: declarations },
      ],
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': true }],
    },
  },
);

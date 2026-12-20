export default {
  forbidden: [
    {
      name: 'core-contracts-without-transport',
      severity: 'error',
      from: { path: '^sdk/typescript/core/src/types/' },
      to: { path: '^sdk/typescript/core/src/transport/' },
    },
    {
      name: 'no-adapters-in-core',
      severity: 'error',
      from: { path: '^sdk/typescript/core/src/' },
      to: { path: '^sdk/typescript/(auth|mcp|otel)/src/' },
    },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'adapters-without-agent-root',
      severity: 'error',
      from: { path: '^sdk/typescript/(auth|mcp|otel)/src/' },
      to: { path: '^sdk/typescript/core/src/index[.]ts$', dependencyTypesNot: ['type-only'] },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    webpackConfig: { fileName: 'scripts/sdk-aliases.mjs' },
    includeOnly: '^sdk/typescript/[^/]+/src/',
    exclude: '\\.spec\\.ts$',
  },
};

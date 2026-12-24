const adapters = '^sdk/typescript/core/src/(cloudflare|openrouter|mysql|postgres|sqlite|redis|vercel)[.]ts$';

export default {
  forbidden: [
    {
      name: 'no-adapters-in-core',
      severity: 'error',
      from: { path: '^sdk/typescript/core/src/' },
      to: { path: '^sdk/typescript/(auth|mcp)/src/' },
    },
    {
      name: 'optional-providers-stay-optional',
      severity: 'error',
      from: { path: '^sdk/typescript/core/src/', pathNot: adapters },
      to: { path: adapters },
    },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'mcp-uses-public-core',
      severity: 'error',
      from: { path: '^sdk/typescript/mcp/src/' },
      to: { path: '^sdk/typescript/core/src/', pathNot: '^sdk/typescript/core/src/index[.]ts$' },
    },
    {
      name: 'auth-without-agent',
      severity: 'error',
      from: { path: '^sdk/typescript/auth/src/' },
      to: { path: '^sdk/typescript/core/src/', dependencyTypesNot: ['type-only'] },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    webpackConfig: { fileName: 'scripts/sdk-aliases.mjs' },
    includeOnly: '^sdk/typescript/[^/]+/src/',
    exclude: '\\.spec\\.ts$',
  },
};

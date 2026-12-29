// Pure Python wheels outside the Pyodide distribution. Only the build downloads them.
export const wheels = {
  'httpx2-2.18.1-py3-none-any.whl': {
    path: 'ec/bc/be583006efe6a5bd50d64d3bbbea90d2bd42a5541868eda4d13359e17d18',
    sha256: '72412b3d2491b60287ed0d261b197e3b1b884212a2054925cc486a8f3d878372',
  },
  'httpx2_jsfetch-1.0-py3-none-any.whl': {
    path: '9b/43/832f631d32e4f1211caa2ba368317739fe71f0b8530e4c9d15dc454bac2a',
    sha256: 'cb916b707601e69a07721aabc8f3f6659be3a6893bc1ff5c6f9e02241df2da32',
  },
  'idna-3.22-py3-none-any.whl': {
    path: '30/a7/caf58945e4b58d65a2e1600a58874c054186ed409c4ea39de423a0862dcb',
    sha256: '31a31af1332d71003834bba75d6ace36b5c68932a27e803d745d3fb0e78988e4',
  },
  'mcp-2.4.0-py3-none-any.whl': {
    path: '46/42/90d1c636f34f05596c35acbc32065f0858de7d4aa266a73c4048e15fbff3',
    sha256: '17eaeb940d1f8e379b9fd18af621f33cfcafc6928a17b28bfe51285c58565875',
  },
  'mcp_types-2.4.0-py3-none-any.whl': {
    path: 'b5/05/be50b2e8ee105ed4b414db224b3c27dff371275c4f8c403def8ddefb7b40',
    sha256: 'd1506a9032d6f94fb3b7adaf00cd63315e7c73e7c19a43bbb1f22634daf48c7d',
  },
  'opentelemetry_api-1.46.2-py3-none-any.whl': {
    path: 'df/7a/5fb1f2575720f2eede57a24fa0b30a44b12e38d3ca1ca1268a4df2b6475b',
    sha256: 'fabde235081afc2c5a5203d5df75e15297720295c423a6258ac729b60d6ac15e',
  },
  'pyjwt-2.15.1-py3-none-any.whl': {
    path: '50/ca/44de4e75f8aadc457f0634be3b542815078ded46dca30efb960edeecad6e',
    sha256: '42d59d631f7768a1028a64c7ff581a9bf7519804daf91fc5b6c56e30eec5e193',
  },
  'python_multipart-0.0.37-py3-none-any.whl': {
    path: 'ba/0c/7cac656d268ae5b1c7626759d5481e1235656c6dfd21db32d0c8cdd9f066',
    sha256: 'd5b93904aa435d764f9fe8136daf870671aeaba51655be8c1112131bfe8369cd',
  },
  'sse_starlette-5.0.0-py3-none-any.whl': {
    path: '19/85/a2172fa76f52ed61a6d81b7a9e4762f4d0de4fc1bbcb01d3950d0dacea99',
    sha256: 'b661fdea3bca44a2f5e3c0bfdcdab74437ae2562351e65dd14322acbe27608fd',
  },
  'starlette-1.11.2-py3-none-any.whl': {
    path: '4f/c5/fe416a5a1e7666ad242bfe3fc875a3e0bc41636d0dbe55392ea6cabdda36',
    sha256: '90b90d0111f9dee1411d613b4a57efb31e6cd8c3f506efddd5f7b15dd32e1aa1',
  },
};

export async function loadMcp(py, read) {
  const base = new URL(
    import.meta.url.startsWith('file:') ? '../node_modules/pyodide/' : '../pyodide/',
    import.meta.url,
  );
  const local = Object.keys(wheels).map(name => new URL(name, base).href);
  const [, adapter, demo] = await Promise.all([
    py.loadPackage(['anyio', 'jsonschema', 'cryptography', ...local]),
    read('agent_inside/mcp.py'),
    read('python/mcp_booking.py'),
  ]);
  py.FS.writeFile('agent_inside/mcp.py', adapter);
  py.runPython(demo);
  return py.globals.get('MCPSession');
}

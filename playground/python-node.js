import { loadPyodide } from 'pyodide';
import { readFile } from 'node:fs/promises';
import init, * as core from './python/turn.js';
import { mount } from './python/mount.js';

import { demos } from './demos.js';

// Only ship the Python host modules needed by the browser, excluding optional
// provider and HTTP server dependencies. Build and run the same source bundle.
const modules = [
  '__init__',
  '_agent',
  '_driver',
  '_journal',
  '_contracts',
  '_schema',
  '_utils',
  '_limits',
  '_thread',
  '_http',
  '_http_errors',
  '_tools',
  '_mcp_tools',
];

export async function pythonSources() {
  const files = {};
  for (const name of modules) {
    const path = 'agent_inside/' + name + '.py';
    files[path] = await readFile('../sdk/python/' + path, 'utf8');
  }
  files['agent_inside/_turn.py'] = await readFile('python/_turn.py', 'utf8');
  for (const { source } of Object.values(demos)) files[source + '.py'] = await readFile(source + '.py', 'utf8');
  return { files, session: await readFile('python/session.py', 'utf8') };
}

export async function pythonRuntime(py, sources) {
  py ??= await loadPyodide();
  await init({ module_or_path: await readFile('python/turn_bg.wasm') });
  return mount(py, core, sources ?? (await pythonSources()));
}

let runtime;
export async function localPythonSession(id, provider) {
  const { infer } = await import('./python-model.js');
  const demo = demos[id];
  if (!demo || id === 'walkthrough') throw Error('Unsupported live demo');
  const create = await (runtime ??= pythonRuntime());
  const session = create(demo.source, input => infer(provider, input));
  return {
    async ask(question) {
      return JSON.parse(await session.ask(question));
    },
    close() {
      session.destroy();
    },
  };
}

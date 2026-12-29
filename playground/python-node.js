import { loadPyodide } from 'pyodide';
import { readFile } from 'node:fs/promises';
import * as core from './python/turn.js';
import { mount } from './python/mount.js';

function read(path) {
  return readFile(path.replace('agent_inside/', '../sdk/python/agent_inside/').replace('examples/', ''), 'utf8');
}

export async function pythonMcpRuntime(py) {
  const { loadMcp } = await import('./python/mcp-runtime.js');
  if (!py) {
    py = await loadPyodide();
    await mount(py, core, read);
  }
  return loadMcp(py, read);
}

export async function pythonRuntime(py) {
  py ??= await loadPyodide();
  await mount(py, core, read);
  return py.globals.get('Session');
}

let runtime;
export async function localPythonSession(id, provider) {
  const { infer } = await import('./python-model.js');
  const { demos } = await import('./demos.js');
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

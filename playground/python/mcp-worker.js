// A separate worker lets a pending Chat approval survive MCP calls and resets.
import { loadPyodide } from '../pyodide/pyodide.mjs';
import * as core from './turn.js';
import { mount } from './mount.js';
import { loadMcp } from './mcp-runtime.js';

async function read(path) {
  const response = await fetch('../' + path);
  if (!response.ok) throw Error('Missing Python module');
  return response.text();
}

let session;
globalThis.onmessage = async ({ data }) => {
  try {
    if (!session) {
      const py = await loadPyodide({ indexURL: new URL('../pyodide/', import.meta.url).href });
      await mount(py, core, read);
      const create = await loadMcp(py, read);
      session = create();
    }
    const json = data ? await session.decide(data.actionId, data.approved) : await session.start();
    globalThis.postMessage(JSON.parse(json));
  } catch {
    globalThis.postMessage(null);
  }
};

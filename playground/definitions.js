// Build only. Ask the SDK for the wire schemas without opening a port or executing a tool.
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { createMcpServer } from '@agent-inside/mcp';
import { modules } from './python/mount.js';
import { memoryStorage } from '@agent-inside/core';
import { loadPyodide } from 'pyodide';
import { createBooking } from './tables.js';
import { bookingServer, withClient } from './mcp.js';
import { prepareMcp } from './mcp-packages.js';
import { demos } from './demos.js';

const definitions = {};
for (const [name, { tools, context }] of Object.entries(demos)) {
  const server =
    name === 'restaurant'
      ? bookingServer(createBooking(), memoryStorage(), () => false)
      : createMcpServer({
          name,
          version: '1.0.0',
          tools: name === 'walkthrough' ? { stock: tools.stock } : tools,
        });
  const listing = await withClient(
    message => server.handle(message, { context: context ?? {} }),
    client => client.listTools(),
  );
  if (!listing.tools.length) throw Error('Missing tool definitions for ' + name);
  definitions[name] = listing.tools;
}
await writeFile(new URL('./src/definitions.json', import.meta.url), JSON.stringify(definitions, null, 2));

// Capture the Python server's actual update schema. Other demos only preview reads.
const { pythonRuntime, pythonMcpRuntime } = await import('./python-node.js');
await prepareMcp();
const py = await loadPyodide();
const create = await pythonRuntime(py);
const restaurant = await pythonMcpRuntime(py);
const python = {};
for (const [id, demo] of Object.entries(demos)) {
  const session = id === 'restaurant' ? restaurant() : create(demo.source);
  try {
    python[id] = JSON.parse(await session.definitions());
  } finally {
    session.destroy();
  }
}
await writeFile(new URL('./src/python-definitions.json', import.meta.url), JSON.stringify(python));
await rm('src/agent_inside', { recursive: true, force: true });
await mkdir('src/agent_inside', { recursive: true });
for (const name of [...modules, 'mcp']) {
  const file = name + '.py';
  await copyFile('../sdk/python/agent_inside/' + file, 'src/agent_inside/' + file);
}

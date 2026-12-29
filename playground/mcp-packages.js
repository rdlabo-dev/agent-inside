import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { wheels } from './python/mcp-runtime.js';

export async function prepareMcp() {
  await Promise.all(
    Object.entries(wheels).map(async ([name, { path, sha256 }]) => {
      const file = new URL('./node_modules/pyodide/' + name, import.meta.url);
      const valid = bytes => createHash('sha256').update(bytes).digest('hex') === sha256;
      try {
        if (valid(await readFile(file))) return;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const response = await fetch('https://files.pythonhosted.org/packages/' + path + '/' + name);
      if (!response.ok) throw Error('Failed to download ' + name);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!valid(bytes)) throw Error('Checksum mismatch for ' + name);
      await writeFile(file, bytes);
    }),
  );
}

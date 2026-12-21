import { checkReads } from './reads.js';
import { toolEntries, type Tools } from './registry.js';

export function registerTools(tools: Tools = {}) {
  const catalog = toolEntries(tools).map(({ name, operation }) => {
    if (!operation) throw new TypeError('Register application tools with tool(): ' + name);
    return operation;
  });
  checkReads(catalog);
  return catalog;
}

import { registerHooks } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
export const trace = new AsyncLocalStorage();
export function size(x) {
  return Buffer.byteLength(JSON.stringify(x));
}
export function hash(x) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
globalThis.recordSize = (options, typed, compact) => {
  const log = trace.getStore();
  if (!log) return;
  const hints = options.tools.map(t => t.description.split('\nOutput: ')[1] ?? '');
  log.push({
    bytes: size(options),
    kind: compact ? 'none' : typed ? 'E' : 'full',
    hints,
    reads: options.prompt.filter(m => m.role === 'tool' && m.content[0].toolCallId.startsWith('previous')).length,
    hash: hash(options),
  });
};
if (!process.env.PERF)
  registerHooks({
    load(url, ctx, next) {
      const result = next(url, ctx);
      if (/\/dist\/[ABC]\/dist\/provider.js$/.test(url)) {
        result.source = String(result.source)
          .replace('const bytes = jsonBytes(options)', 'let bytes = jsonBytes(options)')
          .replace(
            '            bytes,',
            '            get bytes(){globalThis.recordSize(options,typeof typed!=="undefined" && typed,compact);return bytes},set bytes(n){bytes=n},',
          );
      }
      return result;
    },
  });
export async function sdk(arm) {
  const dir = '../../../dist/' + arm + '/dist/';
  return { ...(await import(dir + 'index.js')), Turn: (await import(dir + 'turn.js')).loadTurn() };
}

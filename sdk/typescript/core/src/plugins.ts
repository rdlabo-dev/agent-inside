import { emit } from './log.js';
import { loadTurn } from '#turn';
import type { Turn } from '#turn';
import { snapshot, modelNumber } from './schema.js';
import type {
  AgentPlugin,
  Logger,
  ModelOptions,
  Catalog,
  Inference,
  PluginAccess,
  PluginCallback,
  PluginChanges,
  PluginRead,
  PluginReply,
  PluginRequest,
  PluginTool,
  ReadPair,
} from './types.js';

// Only use this on detached JSON, never on provider or app objects.
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

// Snapshot own data properties immediately, before another hook can edit the proposal.
function capture(value: unknown, limit: number): PluginReply | undefined {
  if (!value || typeof value !== 'object') return;
  try {
    const copy = snapshot(value, limit, 35) as Record<string, unknown>;
    const wire = JSON.stringify(copy, modelNumber);
    if (wire === '{}') return;
    if (new TextEncoder().encode(wire).length <= limit)
      return { wire, reads: 'notes' in copy || 'replacements' in copy || 'answer' in copy };
  } catch {
    // Non-JSON, cyclic and oversized records cannot enter the shared runtime.
  }
}

// The only reference to the turn reachable through these accessors is cleared
// on return or settlement. Do not use Promise.resolve on an arbitrary thenable.
function invoke(
  callback: PluginCallback,
  input: object,
  access: PluginAccess | undefined,
  limit: number,
  signal?: AbortSignal,
) {
  let deadline = 0;
  function getReads() {
    if (!access || (deadline && performance.now() >= deadline)) throw new Error('Expired getReads');
    return access.getReads();
  }

  let value: unknown;
  const original = access;
  try {
    value = callback.call(
      Object.freeze({
        ...input,
        ...(access && { getReads }),
      }),
    );
  } catch {
    return null;
  } finally {
    access = undefined;
  }
  if (!value || typeof value !== 'object') return;
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      // The intrinsic brand check also works for a rejected promise from another realm.
      let finish: ((output?: unknown, failed?: boolean) => void) | undefined;
      void Promise.prototype.then.call(
        value,
        (output: unknown) => finish?.(output),
        () => finish?.(undefined, true),
      );
      const { timeoutMs } = callback;
      if (!timeoutMs || signal?.aborted) return;
      access = original;
      return new Promise<ReturnType<typeof capture> | null>(resolve => {
        deadline = performance.now() + timeoutMs;
        const cancel = () => finish?.(undefined, true);
        const timer = setTimeout(cancel, timeoutMs);
        finish = (output, failed) => {
          access = undefined;
          finish = undefined;
          clearTimeout(timer);
          signal?.removeEventListener('abort', cancel);
          resolve(failed || performance.now() >= deadline ? null : capture(output, limit));
        };
        signal?.addEventListener('abort', cancel, { once: true });
      });
    }
  } catch {
    // A foreign object is still subject to the same fail-closed read policy.
  }
  return capture(value, limit);
}

function definitions(visible: Catalog, { offered, outputs }: PluginRequest) {
  return freeze(
    (JSON.parse(offered) as PluginTool[])
      .filter(tool => visible.has(tool.name))
      .map(({ name, inputSchema }) => {
        const schema = outputs.get(name);
        return {
          name,
          description: visible.get(name)!.description,
          inputSchema,
          ...(schema && { outputSchema: JSON.parse(schema) }),
        };
      }),
  );
}

export function registerPlugins(plugins?: ModelOptions['plugins'], logger?: Logger) {
  if (plugins === undefined) return;
  if (!Array.isArray(plugins)) throw new TypeError('Expected an array of plugins');
  if (!plugins.length) return;
  const Turn = loadTurn();
  const limit = Turn.body_limit();

  const callbacks = new Map<string, PluginCallback[]>();
  const keys: (keyof AgentPlugin['hooks'])[] = ['beforeGenerate', 'afterGenerate', 'onValidationError'];

  const ids: string[] = [];
  let remaining = limit;
  for (const plugin of plugins) {
    const { id, hooks } = plugin;
    if (typeof id !== 'string' || id.length >= remaining || !hooks || typeof hooks !== 'object' || Array.isArray(hooks))
      throw new TypeError('Expected a plugin ID and hooks');
    const timeoutMs = 'timeoutMs' in plugin ? plugin.timeoutMs : undefined;
    if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000))
      throw new TypeError('Invalid plugin timeoutMs');
    remaining -= id.length + 1;
    ids.push(id);

    for (const key of keys) {
      const fn = hooks[key];
      if (fn === undefined) continue;
      if (typeof fn !== 'function') throw new TypeError('Expected a ' + key + ' function');
      const list = callbacks.get(key) ?? [];
      list.push({ call: fn.bind(hooks), timeoutMs });
      callbacks.set(key, list);
    }
  }
  if (!Turn.valid_plugins(JSON.stringify(ids))) throw new TypeError('Invalid or duplicate plugin ID');
  if (!callbacks.size) return;

  return function forTurn(turn: Turn, question: string, checkAccess: () => void, signal?: AbortSignal) {
    let step = -1;
    let denied = false;
    let currentTools: readonly PluginTool[] = [];
    const readTools: PluginTool[] = [];
    let fresh = false;
    let changeRequested = false;

    // Catching a denial inside a callback must not restore access.
    function recheck() {
      signal?.throwIfAborted();
      if (!denied) {
        try {
          checkAccess();
        } catch {
          denied = true;
        }
      }
      signal?.throwIfAborted();
      if (denied) throw new Error('Access denied');
    }

    function propose(stage: string, input: object, access?: PluginAccess) {
      const entries = callbacks.get(stage === 'validation' ? 'onValidationError' : stage);
      if (!entries) return;
      const list = entries;

      const replies: PluginReply[] = [];
      let index = 0;
      const logFailure = stage === 'afterGenerate' && logger;
      let start = 0;
      // A callback that returns nothing accepted the draft. Only failures produce warnings.
      function collect(reply: ReturnType<typeof capture> | null) {
        recheck();
        if (reply === null && logFailure) emit(logFailure, 'warn', start, { event: 'review', failed: true });
        if (reply) replies.push(reply);
      }

      function next(): PluginChanges | undefined | Promise<PluginChanges | undefined> {
        while (index < list.length) {
          recheck();
          if (logFailure) start = performance.now();
          const reply = invoke(list[index++], input, access, limit, signal);
          if (reply instanceof Promise)
            return reply.then(value => {
              collect(value);
              return next();
            });
          collect(reply);
        }
        if (!replies.length) return;
        const names =
          stage === 'beforeGenerate' && 'tools' in input
            ? JSON.stringify((input.tools as PluginTool[]).map(tool => tool.name))
            : '[]';

        const wire = '[' + replies.map(r => r.wire).join(',') + ']';
        const changes =
          stage !== 'beforeGenerate'
            ? Turn.hook_changes(stage, wire)
            : Turn.plugin_changes(names, access && replies.some(r => r.reads) ? access.readCount() : 0, wire);
        if (changes) return JSON.parse(changes);
      }

      return next();
    }

    function tool(name: string) {
      return currentTools.find(definition => definition.name === name)!;
    }

    function recordRead(name: string) {
      readTools.push(tool(name));
      fresh = true;
    }

    function request(cmd: Inference, visible: Catalog, source: PluginRequest) {
      step++;
      const answerOnly = !!cmd.answerOnly;
      const base = { question, step };
      currentTools = definitions(visible, source);
      const canAnswer = fresh && !changeRequested;
      fresh = false;
      changeRequested = false;
      let rows: ReadPair[] | undefined;
      let live = false;
      // Selection can narrow the offered catalog before the model returns.
      const catalog = callbacks.has('afterGenerate') && readTools.length ? new Map(visible) : visible;
      let reads: readonly PluginRead[] | undefined;
      // A provider may mutate its own input. A later review reads only host snapshots.

      const history = callbacks.has('afterGenerate') ? structuredClone(cmd.history) : cmd.history;

      function eligible() {
        if (rows && (!live || !rows.length)) return rows;
        rows = [];
        const current = history.filter(entry => 'call' in entry);
        if (!current.length || current.length !== readTools.length) return rows;
        const schemas = new Map<string, string>();
        try {
          for (const [index, row] of current.entries()) {
            const { name } = row.call;
            if (name !== readTools[index].name) return rows;
            if (schemas.has(name)) continue;
            const schema =
              live || answerOnly ? JSON.stringify(catalog.get(name)?.outputSchema()) : source.outputs.get(name);
            if (!schema) return rows;
            schemas.set(name, schema);
          }
          if (turn.reads_match(JSON.stringify(Object.fromEntries(schemas)))) rows = current;
        } catch {
          // A final answer can proceed if the optional schema refresh fails.
        }
        return rows;
      }

      function readCount() {
        recheck();
        const count = eligible().length;
        recheck();
        return count;
      }

      function getReads() {
        const count = readCount();
        if (!count) return Object.freeze([]);
        if (!reads)
          reads = freeze(
            structuredClone(rows!).map(({ call, result }, index) => ({
              tool: readTools[index],
              args: call.args,
              result,
            })),
          );
        return reads;
      }

      return {
        // Retain the exact input definition offered at dispatch, even after a size rebuild.
        bind(final: PluginRequest) {
          if (source !== final || currentTools.length !== visible.size) currentTools = definitions(visible, final);
        },
        beforeGenerate() {
          const pending = propose('beforeGenerate', freeze({ ...base, tools: currentTools, answerOnly }), {
            getReads,
            readCount,
          });
          live = pending instanceof Promise;
          return pending;
        },
        finalize(changes: PluginChanges | undefined) {
          if (changes?.answer && (!canAnswer || !readCount())) delete changes.answer;
          return changes;
        },
        response(value: { calls?: ReadPair['call'][]; text?: string }) {
          changeRequested = !!value.calls?.some(call => !visible.get(call.name)?.read);
          if (!callbacks.has('afterGenerate')) return;
          live = true;
          const calls = freeze(structuredClone(value.calls ?? []));
          return propose(
            'afterGenerate',
            { ...base, tools: currentTools, calls, ...(value.text !== undefined && { text: value.text }) },
            { getReads, readCount },
          );
        },
      };
    }

    return {
      request,
      recordRead,
      review: callbacks.has('afterGenerate'),
      invalid({ name, args }: ReadPair['call'], path?: (string | number | null)[]) {
        if (!callbacks.has('onValidationError') || !args || typeof args !== 'object' || Array.isArray(args)) return;
        if (new TextEncoder().encode(JSON.stringify(args)).length > Turn.text_limit()) return;
        const keys = path?.every(key => typeof key === 'string' || Number.isSafeInteger(key)) ? path.slice() : [];
        return propose(
          'validation',
          freeze({
            question,
            step,
            tool: tool(name),
            args: structuredClone(args),
            issue: { path: keys, message: 'Invalid tool input' },
          }),
        );
      },
    };
  };
}

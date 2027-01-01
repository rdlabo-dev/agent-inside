import { loadTurn } from '#turn';
import type { Turn } from '#turn';
import { snapshot } from './schema.js';
import type {
  AgentPlugin,
  BeforeGenerateInput,
  Catalog,
  Inference,
  PluginChanges,
  PluginRead,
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

// Expire this callback's accessor before inspecting even its return value.
// Holding on to getReads cannot keep the turn or its access checks alive.
function invoke(
  callback: NonNullable<AgentPlugin['hooks']['beforeGenerate']>,
  input: Omit<BeforeGenerateInput, 'getReads'>,
  read?: BeforeGenerateInput['getReads'],
) {
  function getReads() {
    if (!read) throw new Error('getReads is only available during beforeGenerate');
    return read();
  }

  try {
    return callback(Object.freeze({ ...input, getReads }));
  } finally {
    read = undefined;
  }
}

export function registerPlugins(plugins?: readonly AgentPlugin[]) {
  if (plugins === undefined) return;
  if (!Array.isArray(plugins)) throw new TypeError('Expected an array of plugins');
  if (!plugins.length) return;
  const Turn = loadTurn();
  const limit = Turn.body_limit();
  const callbacks: Parameters<typeof invoke>[0][] = [];
  const ids: string[] = [];
  let remaining = limit;
  for (const { id, hooks } of plugins) {
    if (typeof id !== 'string' || id.length >= remaining || !hooks || typeof hooks !== 'object' || Array.isArray(hooks))
      throw new TypeError('Expected a plugin ID and hooks');
    remaining -= id.length + 1;
    ids.push(id);
    const { beforeGenerate } = hooks;
    if (beforeGenerate === undefined) continue;
    if (typeof beforeGenerate !== 'function') throw new TypeError('Expected a beforeGenerate function');
    callbacks.push(beforeGenerate.bind(hooks));
  }
  if (!Turn.valid_plugins(JSON.stringify(ids))) throw new TypeError('Invalid or duplicate plugin ID');
  if (!callbacks.length) return;

  return function forTurn(turn: Turn, question: string, checkAccess: () => void) {
    let generation = 0;
    let currentTools: readonly PluginTool[] = [];
    const readTools: PluginTool[] = [];

    // Bind each completed call to its own frozen offer. Later generations
    // can present the same tool with a different input schema.
    function recordRead(name: string) {
      const tool = currentTools.find(tool => tool.name === name);
      if (tool) readTools.push(tool);
    }

    function beforeGenerate(
      cmd: Inference,
      visible: Catalog,
      { offered, outputs }: { offered: string; outputs: ReadonlyMap<string, string> },
    ): PluginChanges | undefined {
      const step = generation++;
      const answerOnly = !!cmd.answerOnly;
      // Use the provider's JSON projection, never the schema converter itself.
      const tools = freeze(
        (JSON.parse(offered) as PluginTool[]).map(({ name, inputSchema }) => {
          const schema = outputs.get(name);
          return {
            name,
            description: visible.get(name)!.description,
            inputSchema,
            ...(schema && { outputSchema: JSON.parse(schema) }),
          };
        }),
      );
      currentTools = tools;
      let rows: ReadPair[] | undefined;
      let reads: readonly PluginRead[] | undefined;

      function eligible() {
        if (rows) return rows;
        rows = [];
        const current = cmd.history.filter(entry => 'call' in entry);
        if (!current.length || current.length !== readTools.length) return rows;
        const schemas = new Map<string, string>();
        try {
          for (const [index, row] of current.entries()) {
            const { name } = row.call;
            if (name !== readTools[index].name) return rows;
            if (schemas.has(name)) continue;
            const schema = answerOnly ? JSON.stringify(visible.get(name)?.outputSchema()) : outputs.get(name);
            if (!schema) return rows;
            schemas.set(name, schema);
          }
          if (turn.reads_match(JSON.stringify(Object.fromEntries(schemas)))) rows = current;
        } catch {
          // A final answer can proceed even if the optional schema refresh fails.
        }
        return rows;
      }

      // A callback may catch the error from getReads. It cannot clear a
      // denial, retry the read or let the next plugin see the same turn.
      let denied = false;
      function recheck() {
        if (!denied) {
          try {
            checkAccess();
            return;
          } catch {
            denied = true;
          }
        }
        throw new Error('Access denied');
      }

      function read() {
        recheck();
        if (reads) return reads;
        const current = eligible();
        recheck();
        if (!current.length) return (reads = Object.freeze([]));
        reads = freeze(
          structuredClone(current).map(({ call, result }, index) => ({
            tool: readTools[index],
            args: call.args,
            result,
          })),
        );
        return reads;
      }

      const input = { question, step, tools, answerOnly };
      const replies: string[] = [];
      let notes = false;
      for (const callback of callbacks) {
        checkAccess();
        try {
          const value = invoke(callback, input, read);
          if (value === undefined) continue;
          const proto = Object.getPrototypeOf(value);
          if (proto !== Object.prototype && proto !== null) {
            // A rejected Promise can come from another realm. The intrinsic
            // checks its brand without invoking a thenable or its getters.
            void Promise.prototype.then.call(value, undefined, () => {});
            continue;
          }
          // Capture immediately. Never serialize plugin-owned objects or run their getters.
          const copy = snapshot(value, limit);
          const wire = JSON.stringify(copy);
          if (wire === '{}' || new TextEncoder().encode(wire).length > limit) continue;
          notes ||= !!copy?.notes?.length;
          replies.push(wire);
        } catch {
          // A failed hook or invalid reply cannot hide a later proposal.
        } finally {
          recheck();
        }
      }
      if (!replies.length) return;
      const changes = Turn.plugin_changes(
        JSON.stringify(tools.map(tool => tool.name)),
        notes ? eligible().length : 0,
        '[' + replies.join(',') + ']',
      );
      if (changes) return JSON.parse(changes);
    }

    return { beforeGenerate, recordRead };
  };
}

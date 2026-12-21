import type { TurnControl, TurnStop } from '../../loop/provider-turn.js';
import { loadSdk } from './sdk.js';
import { runTurn } from '../../loop/turn.js';
import { contextBytes, type Observation } from '../../context/conversation.js';
import type { AssistantTool, ModelContext } from '../../types/ai-sdk.js';
import { reviewHistory } from '../../conversation/control.js';
import type { turnProgress } from '../../loop/progress.js';
import { attach } from './media.js';
import { currentPages, pageBudget } from '../../context/page-evidence.js';
import { lookup, isRead } from '../../tools/reads.js';
import { compactResult, compressible } from '../../context/live-evidence.js';
import type { ThreadExecution } from '../../types/runtime.js';
import type { LanguageModel, ModelMessage, ToolSet } from 'ai';
import { toModelMessages } from './messages.js';
import type { Entry, PackedTurns } from '../../context/history.js';
import { jsonBytes } from '../../context/outputs.js';
import { packEntries, packTurns, unpackTurns } from '../../context/history.js';
import { normalizeTools, recordedTools } from './catalog.js';
import type { Inference } from '../../types/provider.js';
import type { Item, TurnTool } from '../../types/turn.js';
import type { ToolCall } from '../../types/tool.js';

export interface ModelTurn {
  route(hasPriorContext: boolean): Promise<(attempt: number) => LanguageModel>;
  tools: readonly AssistantTool[];
  hosted: ToolSet;
  control: TurnControl;
  infer(model: LanguageModel, messages: ModelMessage[], tools: ToolSet): Promise<Inference>;
  review(
    proposal: { calls: ToolCall[] } | { answer: unknown },
    history: ReturnType<typeof reviewHistory<ModelMessage>>,
  ): Promise<boolean>;
  progress: ReturnType<typeof turnProgress>;
  thread: ThreadExecution;
  start: number;
  project(first: number, bytes: number): ModelMessage[];
}

export async function runModelTurn(text: string, state: PackedTurns<Observation> | undefined, options: ModelTurn) {
  const { progress, thread } = options;
  const { observation, signal, media, ephemeral, limits, context } = thread;
  const { sdkTools, turnTools: rawTools, projections } = normalizeTools(await loadSdk(), options.tools, options.hosted);
  const entries = state ? unpackTurns(state) : [];
  entries.push(text);
  function historyMessages() {
    const packed = packTurns(entries.slice(options.start), contextBytes, {
      maxTextLength: Number.MAX_SAFE_INTEGER,
      startsTurn: (_text, entry) => typeof entry === 'string' || entry.context.role !== 'assistant',
    });
    const rendered = unpackTurns(packed).map(renderEntry);
    if (!rendered.length) throw new RangeError('The current question exceeds the conversation budget');
    return [...options.project(entries.length - rendered.length, jsonBytes(rendered)), ...rendered];
  }
  const readNames = new Set(rawTools.filter(tool => lookup in tool || isRead(tool)).map(tool => tool.name));
  const turnTools = rawTools.map(tool =>
    observation.instrument(tool, signal, readNames.has(tool.name) ? progress.observed : undefined),
  );
  let history: ModelMessage[] | undefined;
  let modelForAttempt: ((attempt: number) => LanguageModel) | undefined;
  const items: Item[] = [];
  const reply = await runTurn<
    ModelContext,
    string | TurnStop,
    { tools: TurnTool<ModelContext>[]; messages: ModelMessage[] }
  >({
    ...options.control,
    items,
    maxParallelReads: limits?.maxParallelReads,
    query() {
      const control = observation.control;
      if (control?.begin()) {
        progress.redirect();
      }
      history ??= historyMessages();
      const evidence = currentPages(items);
      const cap = limits?.maxToolOutputBytes ?? pageBudget(evidence);
      const messages: ModelMessage[] = [...history, ...toModelMessages(evidence, cap)];
      if (ephemeral) messages.splice(Math.max(0, history.length - 1), 0, ephemeral);
      for (const message of messages.slice(history.length)) {
        if (message.role !== 'tool' || message.content.length !== 1) continue;
        const part = message.content[0];
        if (part?.type !== 'tool-result' || part.output.type !== 'json' || !readNames.has(part.toolName)) continue;
        const original = part.output.value;
        function reduce(omit = false) {
          const value = compactResult(original, omit, progress.core);
          return value ? { ...message, content: [{ ...part, output: { type: 'json' as const, value } }] } : message;
        }
        compressible(
          message,
          () => reduce(),
          () => reduce(true),
        );
      }
      const last = items.at(-1);
      if (last?.kind === 'answer' && last.rejected) {
        messages.push({
          role: 'user',
          content:
            'The proposed answer failed review. Correct it using the available evidence. Do not repeat completed actions.',
        });
      }
      if (control) messages.push(...control.instructions);
      return { tools: progress.replyOnly ? [] : turnTools, messages };
    },
    async review(proposal, query) {
      const current = history?.at(-1);
      const question = current?.role === 'user' && current.content === text ? current : undefined;
      const accepted = await options.review(proposal, reviewHistory(query.messages, question, observation.control));
      if ('answer' in proposal) {
        progress.core.answer_scope(
          accepted,
          items.some(item => item.kind === 'output' && item.error === undefined),
        );
      }
      return accepted;
    },
    context: query => ({
      messages: ephemeral ? query.messages.filter(m => m !== ephemeral) : query.messages,
      ...(context !== undefined && { context }),
      ...(signal !== undefined && { abortSignal: signal }),
    }),
    async infer(query) {
      if (!modelForAttempt) {
        modelForAttempt = await options.route(entries.length > 1);
        signal?.throwIfAborted();
      }
      return options.infer(
        modelForAttempt(progress.generation()),
        media ? attach(query.messages, history?.at(-1), media) : query.messages,
        progress.replyOnly ? {} : sdkTools,
      );
    },
    declined: message => (observation.receipt = message),
    answer: value => (typeof value === 'string' ? value : JSON.stringify(value)),
  });
  if (typeof reply !== 'string') return reply;
  const evidence = currentPages(items);
  entries.push({ text: reply, context: { role: 'assistant', ...recordedTools(evidence, projections) } });
  return { message: reply, history: packEntries(entries) };
}

// References are for the app alone. Only the retained projection enters model history.
function renderEntry(entry: Entry<Observation>): ModelMessage {
  if (typeof entry === 'string') {
    return { role: 'user', content: entry };
  }
  const { role, references: _references, ...context } = entry.context;
  return {
    role: role === 'assistant' ? 'assistant' : 'user',
    content: Object.keys(context).length ? JSON.stringify({ ...context, reply: entry.text }) : entry.text,
  };
}

import { descriptionOf, pairedDescription } from '../tools/contract.js';
import { operationReceipt } from '../tools/receipt.js';
import type { bindOperation } from '../tools/define.js';
import { snapshot } from '../context/conversation.js';
import type { Fact } from '../tools/reads.js';
import { prepareDialogue } from '../conversation/store.js';
import { isOperation } from '../tools/terminal.js';
import type { ReadTool } from '../types/tool.js';
import { answerRead, lookup, checkReads, isRead, evidenceInstructions } from '../tools/reads.js';
import { jsonReplies, replyTools } from '../tools/replies.js';
import { connect } from './runtime.js';
import { toolEntries } from '../tools/registry.js';
import { decision, type SdkSettings } from '../providers/ai-sdk/agent.js';
import type { Runtime } from '../types/runtime.js';
import { modelIds } from '../providers/models.js';
import { prepareStructured, runStructuredTurn, type ConnectedPlan, type Provider } from './structured.js';

export function isDirect(provider: unknown): provider is Provider {
  return !!provider && typeof provider === 'object' && 'transport' in provider && 'models' in provider;
}

export function directRuntime(
  options: Pick<SdkSettings, 'decide' | 'modelInputBytes'> & {
    model: Provider;
    tools?: Record<string, object>;
  },
): Runtime {
  const { model: provider, tools = {}, decide, modelInputBytes } = options;
  if ('model' in provider) throw new TypeError('Choose one model provider or direct transport');
  const catalog = toolEntries(tools).map(({ name, operation }) => {
    if (!operation) throw new TypeError('Register direct model tools with tool(): ' + name);
    return operation;
  });
  const models = modelIds(provider.models);
  const operations = responseTools(catalog);
  const standard = replyTools();
  const structured = jsonReplies();
  const connection = prepareStructured({ provider, models, modelInputBytes });
  if (decide !== undefined) {
    connection.decide = decision(decide);
    connection.automatic = typeof decide !== 'function';
  }
  return connect(
    {
      catalog,
      offered: operations,
      hosted: {},
      decide: connection.decide,
      supportsMaxOutputTokens: !!connection.limitedModels,
    },
    async (turn, active) => {
      const { question, thread, state, history } = turn;
      const tools = [...(thread.output ? structured : standard), ...active];
      const instructions =
        [
          [thread.instructions, tools.some(tool => lookup in tool) && evidenceInstructions].filter(Boolean).join(' '),
          thread.output?.instructions,
        ]
          .filter(Boolean)
          .join('\n') || undefined;
      const { next, dialogue, memory } = prepareDialogue(history, question);
      const facts: Fact[] = [];
      const result = await runStructuredTurn({ connection, tools, instructions, dialogue, memory, facts }, turn);
      if (result.errorCode) return result;
      const { reply, usage, trace, checkpoint } = result;
      return {
        usage,
        trace,
        state:
          thread.signal.aborted || !usage.calls.length
            ? (state ?? snapshot({ messages: [] }))
            : next(reply.message, checkpoint, facts),
        reply: reply.message,
      };
    },
  );
}

function responseTools(catalog: readonly ReturnType<typeof bindOperation>[]) {
  checkReads(catalog);
  const reads: ReadTool[] = [];
  const operations: ConnectedPlan['tools'][number][] = [];
  for (const tool of catalog) {
    if (isRead(tool)) {
      reads.push(tool);
      continue;
    }
    const execute = tool.execute;
    if (!execute || !isOperation(tool)) throw new TypeError('Expected a declared action or proposal: ' + tool.name);
    // Writes end the turn. Never expose private handler results in HTTP or history.
    operations.push({
      operationKind: tool.operationKind,
      name: tool.name,
      description: tool.description,
      ...(pairedDescription in tool && { [pairedDescription]: descriptionOf(tool) }),
      parameters: tool.parameters,
      strict: tool.strict,
      validate: tool.validate,
      async execute(call, context) {
        const result = await execute(call, {
          abortSignal: context.abortSignal,
          context: context.context,
        });
        const message = operationReceipt(result);
        return message ? { message } : undefined;
      },
    });
  }
  return [...reads.map(answerRead), ...operations];
}

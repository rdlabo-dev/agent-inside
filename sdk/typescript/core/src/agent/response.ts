import { failedTurn } from '../loop/provider-turn.js';
import { descriptionOf, pairedDescription } from '../tools/contract.js';
import { operationReceipt } from '../tools/receipt.js';
import type { bindOperation } from '../tools/define.js';
import { snapshot } from '../context/conversation.js';
import type { Runtime } from '../types/runtime.js';
import { observations } from '../tools/reads.js';
import type { Fact, Observer } from '../tools/reads.js';
import { prepareDialogue } from '../conversation/store.js';
import { isOperation } from '../tools/terminal.js';
import type { ReadTool } from '../types/tool.js';
import { answerRead, lookup, checkReads, isRead, evidenceInstructions } from '../tools/reads.js';
import { isBuiltinReply, jsonReplies, replyKind, replyTools } from '../tools/replies.js';
import { runStructuredTurn } from './structured.js';
import type { ConnectedPlan } from './structured.js';

type Context = Observer & { context?: object };

type BoundPlan = Pick<ConnectedPlan<Context>, 'connection' | 'tools'>;

export function responseTools(catalog: readonly ReturnType<typeof bindOperation>[]) {
  const tools = replyTools();
  checkReads(catalog);
  const reads: ReadTool[] = [];
  const operations: BoundPlan['tools'][number][] = [];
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
  return [...tools, ...reads.map(answerRead), ...operations];
}

export function responseRunner(plan: BoundPlan): Runtime['run'] {
  const typedTools = [...jsonReplies(), ...plan.tools.filter(tool => !replyKind(tool))];
  return async (question, request, state) => {
    const { signal, observation, context } = request;
    signal.throwIfAborted();
    const tools = request.output ? typedTools : plan.tools;
    const allowed = request.activeNames;
    const activeTools = allowed ? tools.filter(t => isBuiltinReply(t) || allowed.includes(t.name)) : tools;
    const active = {
      ...plan,
      tools: activeTools,
      invocationLimits: request.limits,
      ephemeral: request.ephemeral,
      outputContract: request.output,
      instructions:
        [
          [request.instructions, activeTools.some(tool => lookup in tool) && evidenceInstructions]
            .filter(Boolean)
            .join(' '),
          request.output?.instructions,
        ]
          .filter(Boolean)
          .join('\n') || undefined,
    };
    const { next, ...history } = prepareDialogue(state, question);
    const facts: Fact[] = [];
    const result = await runStructuredTurn<Context>(
      {
        ...active,
        ...history,
        context: { [observations]: facts, context },
      },
      question,
      observation,
      signal,
    );
    if (result.errorCode) return failedTurn(result, state);
    const { reply, usage, trace, checkpoint } = result;
    return {
      usage,
      trace,
      state:
        signal.aborted || !usage.calls.length
          ? (state ?? snapshot({ messages: [] }))
          : next(reply.message, checkpoint, facts),
      reply: reply.message,
    };
  };
}

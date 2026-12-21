import { operationReceipt } from '../../tools/receipt.js';
import { isOperation } from '../../tools/terminal.js';
import { isRead, answerRead } from '../../tools/reads.js';
import type { ToolSet } from 'ai';
import { offerOnly } from './messages.js';
import type { Item, TurnTool } from '../../types/turn.js';
import type { AssistantTool, ModelContext } from '../../types/ai-sdk.js';

export function recordedTools(items: readonly Item[]) {
  const tools: { name: string; args: unknown; result?: unknown; error?: string }[] = [];
  for (const [index, item] of items.entries()) {
    if (item.kind !== 'call') continue;
    const call = { name: item.name, args: item.args };
    const next = items[index + 1];
    if (next?.kind !== 'output' || next.callId !== item.id || next.name !== item.name) tools.push(call);
    else if (next.result === undefined) tools.push({ ...call, error: next.error });
    else tools.push({ ...call, result: next.result });
  }
  return tools.length ? { tools } : {};
}

export function normalizeTools(sdk: typeof import('ai'), tools: readonly AssistantTool[]) {
  const sdkTools: ToolSet = Object.create(null);
  const turnTools: TurnTool<ModelContext>[] = [];
  for (const definition of tools) {
    sdkTools[definition.name] = offerOnly(sdk, definition);
    if (definition.execute) {
      const bound = definition as TurnTool<ModelContext>;
      if (isOperation(definition)) {
        turnTools.push({
          ...bound,
          terminal: true,
          async execute(call, context) {
            return operationReceipt(await bound.execute(call, context));
          },
        });
      } else turnTools.push(bound);
    } else if (isRead(definition)) {
      turnTools.push(answerRead(definition));
    }
  }
  return { sdkTools, turnTools };
}

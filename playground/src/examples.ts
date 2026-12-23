export const files = ['tools', 'agent', 'mcp'] as const;
export type FileName = (typeof files)[number];

export function setupExample(file: Exclude<FileName, 'tools'>, language: 'ts' | 'py', demo: string, booking = false) {
  if (booking && file === 'agent') {
    if (language === 'py')
      return `from agent_inside import Agent
from tools import Booking, tools, update


async def change(model, store, confirm):
    booking = Booking()
    agent = Agent(model, tools=[*tools, update], version="1")
    access = dict(context=booking, storage=store)
    result = await agent.run("Change my booking to four.", **access)
    while result.finish_reason == "pending":
        approved = await confirm(result)
        if approved and booking.version == 1:
            booking.change_price()  # Simulate a new price once.
        result = await agent.run(**{"approve" if approved else "reject": result.action_id}, **access)
    return result
`;
    return `import { createAgent, type ThreadStorage } from '@agent-inside/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { createBooking, tools } from './tools';

export async function change(model: LanguageModelV4, storage: ThreadStorage,
  confirm: (offer: unknown) => Promise<boolean>) {
  const booking = createBooking();
  const agent = createAgent({
    model, tools: { ...tools, update: booking.update }, version: '1',
  });
  let result = await agent.run('Change my booking to four.', { storage });
  let changed = false;
  while (result.finishReason === 'pending') {
    const approved = await confirm(result);
    if (approved && !changed) {
      booking.changePrice(); // Simulate a new price once.
      changed = true;
    }
    result = await agent.run(approved ? { approve: result.actionId, storage } : { reject: result.actionId, storage });
  }
  return result;
}
`;
  }
  if (language === 'py') {
    if (file === 'agent')
      return `from agent_inside import Agent
from tools import tools


def start(model, store):
    agent = Agent(model, tools=tools${demo === 'walkthrough' ? ', version="1"' : ''})
    thread_id = None

    async def ask(question):
        nonlocal thread_id
        message = {"threadId": thread_id, "question": question} if thread_id else question
        result = await agent.run(message, storage=store)
        thread_id = result.thread_id or thread_id
        return result

    return ask
`;

    return `from agent_inside.mcp import create_mcp_server
from tools import ${demo === 'walkthrough' ? 'stock' : 'tools'}

app = create_mcp_server(
    "${demo}",
    version="1.0.0",
    tools=${demo === 'walkthrough' ? '[stock]' : 'tools'},
    allowed_hosts=["127.0.0.1:*"],
)
`;
  }

  const write = demo === 'walkthrough';
  const shared = demo === 'shared';
  if (file === 'agent')
    return `import { createAgent } from '@agent-inside/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { ${shared ? 'context, ' : ''}tools } from './tools';

export function start(model: LanguageModelV4, storage: import('@agent-inside/core').ThreadStorage) {
  const agent = createAgent({ model, tools${write ? ", version: '1'" : ''} });
  let threadId: string | undefined;
  return async (question: string) => {
    const message = threadId ? { threadId, question } : question;
    const result = await agent.run(message, { storage${shared ? ', context' : ''} });
    threadId = result.threadId ?? threadId;
    return result;
  };
}
`;

  return `import { createMcpServer } from '@agent-inside/mcp';
import { tools } from './tools';

export const server = createMcpServer({
  name: '${demo}',
  version: '1.0.0',
  tools${write ? ': { stock: tools.stock }' : ''},
});
`;
}

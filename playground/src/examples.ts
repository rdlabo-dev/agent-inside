export const files = ['tools', 'agent', 'mcp'] as const;
export type FileName = (typeof files)[number];

export function setupExample(file: Exclude<FileName, 'tools'>, language: 'ts' | 'py', demo: string, booking = false) {
  if (booking && file === 'agent') {
    if (language === 'py')
      return `from agent_inside import Agent
from tools import Booking, tools, update


async def change(model, store, confirm):
    booking = Booking()
    agent = Agent(model, tools=[*tools, update], storage=store, version="1")
    thread = agent.thread()
    result = await thread.run("Change my booking to four.", context=booking)
    while result.interrupt:
        approved = await confirm(result.interrupt.preview)
        if approved and booking.version == 1:
            booking.change_price()  # Simulate a new price once.
        result = await thread.resume(
            action_id=result.action_id, approved=approved, context=booking
        )
    return result
`;
    return `import { createAgent, type ThreadStorage } from '@agent-inside/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { createBooking, tools } from './tools';

export async function change(model: LanguageModelV4, storage: ThreadStorage,
  confirm: (offer: unknown) => Promise<boolean>) {
  const booking = createBooking();
  const agent = createAgent({
    model, tools: { ...tools, update: booking.update }, storage, version: '1',
  });
  const thread = agent.thread();
  let result = await thread.run('Change my booking to four.');
  let changed = false;
  while (result.interrupt) {
    const approved = await confirm(result.interrupt);
    if (approved && !changed) {
      booking.changePrice(); // Simulate a new price once.
      changed = true;
    }
    result = await thread.resume({ actionId: result.actionId, approved });
  }
  return result;
}
`;
  }
  if (language === 'py') {
    if (file === 'agent')
      return `from agent_inside import Agent
from tools import tools


def start(model${demo === 'walkthrough' ? ', store' : ''}):
    agent = Agent(model, tools=tools${demo === 'walkthrough' ? ', storage=store, version="1"' : ''})
    return agent.thread()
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

export function start(model: LanguageModelV4${write ? ", storage: import('@agent-inside/core').ThreadStorage" : ''}) {
  const agent = createAgent({ model, tools${write ? ", storage, version: '1'" : ''} });
  const thread = agent.thread();
  return (message: string) => thread.run(message${shared ? ', { context }' : ''});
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

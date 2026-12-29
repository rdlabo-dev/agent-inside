export const files = ['tools', 'agent', 'mcp'] as const;
export type FileName = (typeof files)[number];

export function setupExample(file: Exclude<FileName, 'tools'>, language: 'ts' | 'py', demo: string, booking = false) {
  if (file === 'mcp' && demo === 'restaurant') {
    if (language === 'py')
      return `from agent_inside import memory_storage
from agent_inside.mcp import create_mcp_server
from tools import Booking, tools, update_booking


# One local guest and one booking per demo.
def booking_demo(confirm_booking_change):
    booking = Booking()
    access = dict(context=booking, storage=memory_storage(), version="1")
    thread_id = None

    async def approve(*, offer, context):
        nonlocal thread_id
        thread_id = offer.thread_id
        approved = await confirm_booking_change(offer)
        if approved and context.version == 1:
            context.change_price()  # Simulate a new price once.
        return approved

    app = create_mcp_server(
        "restaurant", version=access["version"], tools=[*tools, update_booking],
        context=lambda request: booking, storage=lambda context: access["storage"],
        approve=approve, allowed_hosts=["127.0.0.1:*"],
    )

    # When the price changes, the host calls review() without repeating tools/call.
    async def review():
        if not thread_id:
            return
        result = await update_booking.restore(thread_id, **access)
        while result and result.status == "pending":
            approved = await confirm_booking_change(result)
            if not isinstance(approved, bool):
                break
            result = await update_booking(
                action_id=result.action_id, action="approve" if approved else "reject", **access
            )
        return result

    return app, review
`;
    return `import { memoryStorage, type Result } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { createBooking, tools } from './tools';

// One local guest and one booking per demo.
export function bookingDemo(
  confirmBookingChange: (offer: Extract<Result, { status: 'pending' }>) => Promise<boolean>,
) {
  const { updateBooking, changePrice } = createBooking();
  const access = { storage: memoryStorage(), version: '1' };
  let threadId: string | undefined;
  let changed = false;
  const server = createMcpServer({
    name: 'restaurant', version: access.version, tools: { ...tools, updateBooking },
    storage: () => access.storage,
    async approve(offer) {
      threadId = offer.threadId;
      const approved = await confirmBookingChange(offer);
      if (approved && !changed) {
        changePrice(); // Simulate a new price once.
        changed = true;
      }
      return approved;
    },
  });

  // When the price changes, the host calls review() without repeating tools/call.
  async function review() {
    if (!threadId) return;
    let result = await updateBooking.restore(threadId, access);
    while (result?.status === 'pending') {
      const approved = await confirmBookingChange(result);
      if (typeof approved !== 'boolean') break;
      result = await updateBooking({ actionId: result.actionId, action: approved ? 'approve' : 'reject', ...access });
    }
    return result;
  }
  return { server, review };
}
`;
  }
  if (booking && file === 'agent') {
    if (language === 'py')
      return `from agent_inside import Agent
from tools import Booking, tools, update_booking


async def change_booking(model, store, confirm_booking_change):
    booking = Booking()
    agent = Agent(model, tools=[*tools, update_booking], version="1")
    access = dict(context=booking, storage=store)
    result = await agent.run("Change my booking to four.", **access)
    while result.status == "pending":
        approved = await confirm_booking_change(result)
        if not isinstance(approved, bool):
            break
        if approved and booking.version == 1:
            booking.change_price()  # Simulate a new price once.
        result = await agent.run(action_id=result.action_id, action="approve" if approved else "reject", **access)
    return result
`;
    return `import { createAgent, type Result, type ThreadStorage } from '@agent-inside/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { createBooking, tools } from './tools';

export async function changeBooking(model: LanguageModelV4, storage: ThreadStorage,
  confirmBookingChange: (offer: Extract<Result, { status: 'pending' }>) => Promise<boolean | undefined>) {
  const booking = createBooking();
  const agent = createAgent({
    model, tools: { ...tools, updateBooking: booking.updateBooking }, version: '1',
  });
  let result = await agent.run('Change my booking to four.', { storage });
  let changed = false;
  while (result.status === 'pending') {
    const approved = await confirmBookingChange(result);
    if (typeof approved !== 'boolean') break;
    if (approved && !changed) {
      booking.changePrice(); // Simulate a new price once.
      changed = true;
    }
    result = await agent.run({ actionId: result.actionId, action: approved ? 'approve' : 'reject', storage });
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
        result = await agent.run(question, thread_id=thread_id, storage=store)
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
    const result = await agent.run(question, { threadId, storage${shared ? ', context' : ''} });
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

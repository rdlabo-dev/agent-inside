export const files = ['tools', 'agent', 'mcp'] as const;
export type FileName = (typeof files)[number];

export function setupExample(file: Exclude<FileName, 'tools'>, language: 'ts' | 'py', demo: string, chrome = false) {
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
${chrome ? "import { chromeAI } from '@agent-inside/core/chrome';" : "import type { LanguageModelV4 } from '@ai-sdk/provider';"}
import { ${shared ? 'context, ' : ''}tools } from './tools';

export ${chrome ? 'async function start(' : 'function start(model: LanguageModelV4'}${write ? ", storage: import('@agent-inside/core').ThreadStorage" : ''}) {
  ${chrome ? 'const model = await chromeAI();\n  ' : ''}const agent = createAgent({ model, tools${write ? ", storage, version: '1'" : ''} });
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

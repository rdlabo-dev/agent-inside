import type { Access, Read, Action, Interrupt, ThreadStorage } from '@agent-inside/core';
import { createProposals } from '@agent-inside/core/mcp';
import { z } from 'zod';
import { createMcpHandler, fromJsonSchema, type JsonSchemaType, McpServer } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';

// Use the SDK interpreter so hosts can disable dynamic code generation.
const validator = new CfWorkerJsonSchemaValidator();

function wireSchema(schema: z.ZodType, io: 'input' | 'output') {
  return fromJsonSchema(schema.toJSONSchema({ io }) as JsonSchemaType, validator);
}

export function createMcpServer<C extends object = object>(
  options: {
    name: string;
    version: string;
  } & (
    | { tools: Record<string, Read<C>>; storage?: never; approve?: never }
    | {
        tools: Record<string, Read<C> | Action<C>>;
        storage: ThreadStorage;
        approve: (offer: Interrupt & { threadId: string; context: C }) => Promise<boolean>;
      }
  ),
) {
  const { name, version, tools } = options;
  if (Object.keys(options).some(key => !['name', 'version', 'tools', 'storage', 'approve'].includes(key)))
    throw new TypeError('Unexpected MCP option');
  const propose =
    options.storage && typeof options.approve === 'function'
      ? createProposals<C>({ tools, storage: options.storage, version })
      : undefined;
  const catalog = Object.entries<Read<C> | Action<C>>(tools).map(([key, tool]) => {
    const read = 'invoke' in tool;
    if (tool.enabled === undefined) throw new TypeError('Declare enabled on MCP tool: ' + key);
    if (!read && !propose) throw new TypeError('MCP actions need storage and approval: ' + key);
    // Validate the wire format here. Only Core applies the application's Zod transforms.
    const definition = {
      description: tool.description,
      inputSchema: wireSchema(tool.inputSchema, 'input'),
      outputSchema: read ? wireSchema(tool.outputSchema, 'output') : z.object({ status: z.string(), text: z.string() }),
      annotations: { readOnlyHint: read },
    };
    return { key, tool, definition };
  });

  function mount(server: McpServer, context: C, requestSignal?: AbortSignal) {
    for (const { key, tool, definition } of catalog) {
      if (!tool.allowed(context)) continue;
      server.registerTool(key, definition, async (args, { mcpReq }) => {
        try {
          let structuredContent;
          if ('invoke' in tool) structuredContent = await tool.invoke(args, context);
          else {
            const signal = requestSignal ? AbortSignal.any([requestSignal, mcpReq.signal]) : mcpReq.signal;
            const outcome = await propose!(key, args, context, options.approve!, signal);
            if (!outcome.actionStatus) throw new Error('Check the original thread');
            structuredContent = { status: outcome.actionStatus, text: outcome.text };
          }
          return {
            structuredContent,
            content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
          };
        } catch {
          const text = 'invoke' in tool ? 'Tool failed' : 'Check the original change in the app. Do not retry.';
          return { isError: true, content: [{ type: 'text', text }] };
        }
      });
    }

    return server;
  }
  return {
    /** Bind a caller-scoped server before it connects to its transport. */
    register(server: McpServer, ...[access]: Access<C>) {
      return mount(server, access?.context as C);
    },
    async handle(request: Request, ...[access]: Access<C>) {
      const origin = request.headers.get('origin');
      if (origin !== null && origin !== new URL(request.url).origin) return new Response('Forbidden', { status: 403 });
      return createMcpHandler(() =>
        mount(
          new McpServer({ name, version }, { capabilities: { tools: { listChanged: false } } }),
          access?.context as C,
          request.signal,
        ),
      ).fetch(request);
    },
  };
}

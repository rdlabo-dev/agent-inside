import type { Access, Read, Action, Interrupt, ThreadStorage, Logger } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core';

import { createMcpHandler, fromJsonSchema, type JsonSchemaType, McpServer } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';

// Use the SDK interpreter so hosts can disable dynamic code generation.
const validator = new CfWorkerJsonSchemaValidator();

function wireSchema(schema: Read<never>['outputSchema'], io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('MCP requires Standard JSON Schema');
  return fromJsonSchema(converter[io]({ target: 'draft-2020-12' }) as JsonSchemaType, validator);
}

/**
 * Pass a server name, version and tools. Call `handle(request, { context })` with the authenticated caller.
 * For actions, provide durable storage and an approval callback that obtains a human decision.
 */
export function createMcpServer<C extends object = object>(
  options: {
    name: string;
    version: string;
    logger?: Logger;
  } & (
    | { tools: Record<string, Read<C>>; storage?: never; approve?: never }
    | {
        tools: Record<string, Read<C> | Action<C>>;
        storage: ThreadStorage;
        approve: (
          offer: Interrupt & { interrupt: Interrupt; threadId: string; actionId: string; context: C },
        ) => Promise<boolean>;
      }
  ),
) {
  const { name, version, tools, logger } = options;
  if (Object.keys(options).some(key => !['name', 'version', 'tools', 'storage', 'approve', 'logger'].includes(key)))
    throw new TypeError('Unexpected MCP option');
  const agent =
    options.storage && typeof options.approve === 'function' && Object.values(tools).some(t => !('invoke' in t))
      ? createAgent<C>({ tools, storage: options.storage, version, logger })
      : undefined;
  if (!agent) {
    const ids = Object.values(tools).flatMap(tool => (tool.id ? [tool.id] : []));
    if (new Set(ids).size !== ids.length) throw new TypeError('Duplicate tool id');
  }
  const catalog = Object.entries<Read<C> | Action<C>>(tools).map(([key, tool]) => {
    const read = 'invoke' in tool;
    if (tool.enabled === undefined) throw new TypeError('Declare enabled on MCP tool: ' + key);
    if (!read && !agent) throw new TypeError('MCP actions need storage and approval: ' + key);
    // Validate the wire format here. Only Core applies the application's transforms.
    const definition = {
      description: tool.description,
      inputSchema: wireSchema(tool.inputSchema, 'input'),
      outputSchema: read
        ? wireSchema(tool.outputSchema, 'output')
        : fromJsonSchema(
            {
              type: 'object',
              properties: { status: { type: 'string' }, text: { type: 'string' } },
              required: ['status', 'text'],
            },
            validator,
          ),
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
          const signal = requestSignal ? AbortSignal.any([requestSignal, mcpReq.signal]) : mcpReq.signal;
          if ('invoke' in tool) structuredContent = await tool.invoke(args, context, key, logger, signal);
          else {
            const offer = await agent!.run({ name: key, args }, { context, signal });
            if (offer.finishReason !== 'pending' || !offer.threadId) throw new Error('Missing approval');
            const { actionId, toolId, summary, changes, warnings, expiresAt } = offer;
            const interrupt = { toolId, summary, changes, expiresAt, ...(warnings && { warnings }) };
            const session = agent!.thread({ id: offer.threadId });
            const approved = await options.approve!({
              ...interrupt,
              interrupt,
              actionId,
              threadId: session.id,
              context,
            });
            if (typeof approved !== 'boolean') throw new TypeError('Expected a host decision');
            const outcome = await session.resume({ actionId, approved }, { context, signal });
            if (outcome.finishReason === 'pending')
              return {
                isError: true,
                content: [
                  { type: 'text', text: 'The terms changed. Review the updated terms in the app. Do not retry.' },
                ],
              };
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
    register(server: McpServer, ...[access]: Access<C, object>) {
      return mount(server, access?.context as C);
    },
    async handle(request: Request, ...[access]: Access<C, object>) {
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

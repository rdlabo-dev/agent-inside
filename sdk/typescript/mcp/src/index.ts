import type { Access, Read, Action, ToolServices } from '@agent-inside/core';
import type { Catalog, InferredOptions, ServerOptions, ServerContext, Server } from './types.js';
import { createMcpHandler, fromJsonSchema, type JsonSchemaType, McpServer } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';

// Use the SDK interpreter so hosts can disable dynamic code generation.
const validator = new CfWorkerJsonSchemaValidator();

// Core keeps tool handlers off the callable's public method list.
const handlers: keyof Action<never> & symbol = Symbol.for('@agent-inside/core/tool-handlers') as keyof Action<never> &
  symbol;

function wireSchema(schema: Read<never>['outputSchema'], io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('MCP requires Standard JSON Schema');
  return fromJsonSchema(converter[io]({ target: 'draft-2020-12' }) as JsonSchemaType, validator);
}

/**
 * Pass a server name, version and tools. Call `handle(request, { context })` with the authenticated caller.
 * The server infers one context from the tools. The storage factory and approval callback receive that same context.
 * Read-only servers need no storage or approval callback. For actions, supply `storage(context)` for each caller
 * and an async `approve(offer)` that returns the user's choice as a boolean. For immediate changes only,
 * set `preview: false` and omit `approve`. An optional `logger` receives diagnostics.
 */
export function createMcpServer<T extends Catalog<never>, C extends object = object>(
  options: { tools: T } & InferredOptions<C, NoInfer<ToolServices<T>>>,
): Server<ServerContext<C, ToolServices<T>>>;

/** Use a shared host context for registration and requests. */
export function createMcpServer<C extends object = object>(options: ServerOptions<C>): Server<C>;

export function createMcpServer<C extends object>(options: ServerOptions<C>) {
  if ('preview' in options && !Object.hasOwn(options, 'preview')) throw new TypeError('Inherited preview option');
  const { name, version, tools, logger, preview = true } = options;
  if (typeof preview !== 'boolean' || (!preview && options.approve !== undefined))
    throw new TypeError('Expected boolean preview and approval only for previews');
  if (options.storage !== undefined && typeof options.storage !== 'function')
    throw new TypeError('Expected an MCP storage factory');
  if (
    Object.keys(options).some(
      key => !['name', 'version', 'tools', 'storage', 'approve', 'logger', 'preview'].includes(key),
    )
  )
    throw new TypeError('Unexpected MCP option');
  const ids = Object.values(tools).flatMap(tool => (tool.id ? [tool.id] : []));
  if (new Set(ids).size !== ids.length) throw new TypeError('Duplicate tool id');
  const catalog = Object.entries<Read<C> | Action<C>>(tools).map(([key, tool]) => {
    const handler = tool[handlers];
    const read = 'invoke' in handler;
    if (tool.enabled === undefined) throw new TypeError('Declare enabled on MCP tool: ' + key);
    if (!read && (!options.storage || !version?.trim() || (preview && typeof options.approve !== 'function')))
      throw new TypeError('MCP actions need storage and approval: ' + key);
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
    return { key, handler, definition };
  });

  function mount(server: McpServer, context: C, requestSignal?: AbortSignal) {
    for (const { key, handler, definition } of catalog) {
      if (!handler.allowed(context)) continue;
      server.registerTool(key, definition, async (args, { mcpReq }) => {
        try {
          let structuredContent;
          const signal = requestSignal ? AbortSignal.any([requestSignal, mcpReq.signal]) : mcpReq.signal;
          if ('invoke' in handler) structuredContent = await handler.invoke(args, context, key, logger, signal);
          else {
            const access = { context, signal, storage: options.storage!(context) };
            const action = handler.managed(version, logger);
            let outcome = await action.propose(args, { ...access, preview });
            if (preview) {
              const offer = outcome;
              if (offer.status !== 'pending' || !offer.threadId) throw new Error('Missing approval');
              const { actionId, threadId } = offer;
              const approved = await options.approve!({ ...offer, threadId, context });
              if (typeof approved !== 'boolean') throw new TypeError('Expected a host decision');
              outcome = await action.decide({ actionId, action: approved ? 'approve' : 'reject', ...access });
              if (outcome.status === 'pending')
                return {
                  isError: true,
                  content: [
                    { type: 'text', text: 'The terms changed. Review the updated terms in the app. Do not retry.' },
                  ],
                };
            }
            const { status, output: text } = outcome;
            if (status !== 'executed' && status !== 'rejected' && status !== 'not_executed')
              throw new Error('Check the original thread');
            structuredContent = {
              status: status === 'executed' ? 'completed' : status === 'rejected' ? 'declined' : status,
              text,
            };
          }
          return {
            structuredContent,
            content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
          };
        } catch {
          const text = 'invoke' in handler ? 'Tool failed' : 'Check the original change in the app. Do not retry.';
          return { isError: true, content: [{ type: 'text', text }] };
        }
      });
    }

    return server;
  }
  return {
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

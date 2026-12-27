import type { Access, Read, Action, ToolServices } from '@agent-inside/core';
import type { Catalog, InferredOptions, ServerOptions, ServerContext, Server } from './types.js';
import {
  createMcpHandler,
  createRequestStateCodec,
  fromJsonSchema,
  isSpecType,
  type JsonSchemaType,
  McpServer,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';

// Use the SDK interpreter so hosts can disable dynamic code generation.
const validator = new CfWorkerJsonSchemaValidator();

// Core keeps tool handlers off the callable's public method list.
const handlers: keyof Action<never> & symbol = Symbol.for('@agent-inside/core/tool-handlers') as keyof Action<never> &
  symbol;

// JSON object order can change when a client sends the next round.
function sortObjectKeys(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const fields = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map(key => [key, fields[key]]),
  );
}

function wireSchema(schema: Read<never>['outputSchema'], io: 'input' | 'output') {
  const converter = schema['~standard'].jsonSchema;
  if (!converter) throw new TypeError('MCP requires Standard JSON Schema');
  const libraryOptions = io === 'input' && schema['~standard'].vendor === 'zod' ? { reused: 'ref' } : undefined;
  return fromJsonSchema(converter[io]({ target: 'draft-2020-12', libraryOptions }) as JsonSchemaType, validator);
}

/**
 * Pass a server name, version and tools. Call `handle(request, { context })` with the authenticated caller.
 * Clients can also display the server title, description, icons and websiteUrl.
 * Use toolOptions for display hints, input requests and content blocks. Register prompts and resources with configure.
 * The server infers one context from the tools. The storage factory and approval callback receive that same context.
 * Read-only servers need no storage or approval callback. For actions, supply `storage(context)` for each caller
 * and an `approve(offer)` that returns the user's choice as a boolean or a promise of one. For immediate changes only,
 * set `preview: false` and omit `approve`. An optional `logger` receives diagnostics.
 */
export function createMcpServer<T extends Catalog<never>, C extends object = object>(
  options: { tools: T } & InferredOptions<C, NoInfer<ToolServices<T>>>,
): Server<ServerContext<C, ToolServices<T>>>;

/** Use a shared host context for registration and requests. */
export function createMcpServer<C extends object = object>(options: ServerOptions<C>): Server<C>;

export function createMcpServer<C extends object>(options: ServerOptions<C>) {
  if ('preview' in options && !Object.hasOwn(options, 'preview')) throw new TypeError('Inherited preview option');
  const { name, version, title, description, icons, websiteUrl, tools, logger, preview = true } = options;
  const info = { name, version, title, description, icons, websiteUrl };
  if (typeof preview !== 'boolean' || (!preview && options.approve !== undefined))
    throw new TypeError('Expected boolean preview and approval only for previews');
  if (options.storage !== undefined && typeof options.storage !== 'function')
    throw new TypeError('Expected an MCP storage factory');
  const allowed = [
    'tools',
    'storage',
    'approve',
    'logger',
    'preview',
    'configure',
    'subscriptions',
    'cacheHints',
    'instructions',
    'extensions',
    'streaming',
    'requestStateKey',
    'toolOptions',
  ];
  if (Object.keys(options).some(key => !Object.hasOwn(info, key) && !allowed.includes(key)))
    throw new TypeError('Unexpected MCP option');
  const key = options.requestStateKey;
  if (key !== undefined && typeof key !== 'string' && !(key instanceof Uint8Array))
    throw new TypeError('Expected a request state key');
  if (key !== undefined && (typeof key === 'string' ? new TextEncoder().encode(key) : key).length < 32)
    throw new RangeError('Expected at least 32 bytes for requestStateKey');
  let stateKey = key instanceof Uint8Array ? new Uint8Array(key) : key;
  const ids = Object.values(tools).flatMap(tool => (tool.id ? [tool.id] : []));
  if (new Set(ids).size !== ids.length) throw new TypeError('Duplicate tool id');
  const settings = new Map(Object.entries(options.toolOptions ?? {}));
  for (const key of settings.keys()) {
    if (!Object.hasOwn(tools, key)) throw new TypeError('Unknown MCP tool: ' + key);
  }
  const catalog = Object.entries<Read<C> | Action<C>>(tools).map(([key, tool]) => {
    const handler = tool[handlers];
    const read = 'invoke' in handler;
    if (tool.enabled === undefined) throw new TypeError('Declare enabled on MCP tool: ' + key);
    if (!read && (!options.storage || !version?.trim() || (preview && typeof options.approve !== 'function')))
      throw new TypeError('MCP actions need storage and approval: ' + key);
    // Validate the wire format here. Only Core applies the application's transforms.
    const metadata = settings.get(key);
    const { requestInput, content: render } = metadata ?? {};
    if (
      metadata &&
      Object.keys(metadata).some(
        name => !['title', 'icons', 'annotations', '_meta', 'content', 'requestInput'].includes(name),
      )
    )
      throw new TypeError('Unexpected tool metadata for ' + key);
    if (metadata?.annotations?.readOnlyHint !== undefined && metadata.annotations.readOnlyHint !== read)
      throw new TypeError('Contradictory readOnlyHint for ' + key);
    const definition = {
      title: metadata?.title,
      icons: metadata?.icons,
      _meta: metadata?._meta,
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
      annotations: { ...metadata?.annotations, readOnlyHint: read },
    };
    return { key, handler, definition, render, requestInput };
  });

  function mount(server: McpServer, context: C, requestSignal?: AbortSignal) {
    options.configure?.(server);
    for (const { key, handler, definition, render, requestInput } of catalog) {
      if (!handler.allowed(context)) continue;
      server.registerTool(key, definition, async (args, { mcpReq }) => {
        try {
          if (requestInput) {
            if (!handler.allowed(context)) throw new Error('Access denied');
            const pending = await requestInput(mcpReq);
            if (pending !== undefined) {
              if (pending.resultType !== 'input_required') throw new TypeError('Expected an input request');
              // Only modern requests carry the SDK-decoded protocol envelope.
              if (!mcpReq.envelope || !(PROTOCOL_VERSION_META_KEY in mcpReq.envelope)) {
                return {
                  isError: true,
                  content: [{ type: 'text', text: 'Additional input requires MCP 2026-07-28 or later.' }],
                };
              }
              return pending;
            }
          }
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
          if (render) {
            try {
              const content = render(structuredClone(structuredContent));
              if (Array.isArray(content) && content.every(isSpecType.ContentBlock)) {
                JSON.stringify(content);
                return { structuredContent, content };
              }
            } catch {
              // A display error must never obscure a committed result.
            }
          }
          return { structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] };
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
      return createMcpHandler(
        ({ era }) => {
          const listChanged = era === 'modern' && !!options.subscriptions;
          // Each HTTP request gets its own McpServer. Only the key spans rounds.
          let binding: unknown;
          const codec = createRequestStateCodec<string>({
            key: (stateKey ??= crypto.getRandomValues(new Uint8Array(32))),
            bind: () => JSON.stringify(binding, sortObjectKeys),
          });
          const server = new McpServer(info, {
            requestState: { verify: codec.verify },
            instructions: options.instructions,
            extensions: options.extensions,
            cacheHints: options.cacheHints,
            capabilities: { tools: { listChanged } },
          });
          for (const method of ['tools/call', 'prompts/get', 'resources/read']) {
            server.server.use(method, async (message, ctx, next) => {
              const params = message.params;
              binding = [
                name,
                method,
                method === 'resources/read' ? params?.uri : params?.name,
                params?.arguments ?? {},
              ];
              const result = await next(message, ctx);
              if (result.resultType !== 'input_required' || typeof result.requestState !== 'string') return result;
              return { ...result, requestState: await codec.mint(result.requestState, ctx) };
            });
          }
          mount(server, access?.context as C, request.signal);
          const { resources, prompts } = server.server.getCapabilities();
          if (resources) server.server.registerCapabilities({ resources: { listChanged, subscribe: listChanged } });
          if (prompts) server.server.registerCapabilities({ prompts: { listChanged } });
          return server;
        },
        {
          bus: options.subscriptions,
          responseMode: options.streaming ? 'auto' : 'json',
          // JSON intentionally omits progress. Avoid a transport setup warning on every request.
          logger: options.streaming ? undefined : {},
        },
      ).fetch(request);
    },
  };
}

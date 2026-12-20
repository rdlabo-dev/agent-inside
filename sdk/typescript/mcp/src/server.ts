import { knownKeys } from './options.generated.js';
import { adapterFor } from './adapter.generated.js';
import type { PortableTools, ToolServices, ToolPreview } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import type {
  AuthenticatedMcpServer,
  AuthenticatedMcpServerOptions,
  McpAuth,
  RequestAccess,
  McpRequestOptions,
  McpServer,
  McpServerOptions,
  ServerOptions,
} from './types/server.js';
import {
  acceptedContent,
  inputRequired,
  CLIENT_CAPABILITIES_META_KEY,
  type ClientCapabilities,
  createMcpHandler,
  fromJsonSchema,
  ProtocolError,
  ProtocolErrorCode,
  McpServer as SdkServer,
  isSpecType,
  type JsonSchemaType,
  type Tool,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { bounded, failure, outputValidator, publicSchema, result, validator } from './result.js';

/** Serves portable tools over HTTP using the supplied bearer authenticator. */
export function createMcpServer<T extends PortableTools>(
  options: AuthenticatedMcpServerOptions<T>,
): AuthenticatedMcpServer;
/** Serves portable tools with host-provided access over HTTP or an existing MCP SDK transport. */
export function createMcpServer<T extends PortableTools>(options: McpServerOptions<T>): McpServer<T>;
export function createMcpServer<T extends PortableTools>(
  options: ServerOptions<T> & { auth?: McpAuth<ToolServices<T>> },
): McpServer<T> | AuthenticatedMcpServer {
  if (
    !options.tools ||
    !knownKeys(options, [
      'name',
      'version',
      'description',
      'title',
      'icons',
      'websiteUrl',
      'tools',
      'auth',
      'allowedOrigins',
      'toolMetadata',
      'sdk',
      'pageSize',
      'maxResultBytes',
      'maxCallsPerSecond',
    ])
  )
    throw new TypeError('Expected MCP server options with tools');
  return buildServer(options);
}

const requestKeys = ['context', 'consumeApproval', 'challenge'];
const bearerKeys = [...requestKeys, 'accessVersion'];
function validAccess<C>(access: RequestAccess<C> & { accessVersion?: string }, bearer: boolean) {
  return (
    knownKeys(access, bearer ? bearerKeys : requestKeys) &&
    !!access.context &&
    typeof access.context === 'object' &&
    (access.consumeApproval === undefined || typeof access.consumeApproval === 'function') &&
    (access.challenge === undefined || typeof access.challenge === 'function') &&
    (!bearer || (typeof access.accessVersion === 'string' && !!access.accessVersion.trim()))
  );
}

// Visit schema nodes without interpreting user property names or example data.
function mapSchema<T extends object>(source: T, apply: (node: Record<string, unknown>, property: boolean) => void): T {
  const schema = structuredClone(source);
  function visit(node: unknown, reachable = false) {
    if (!node || typeof node !== 'object') return;
    apply(node as Record<string, unknown>, reachable && node !== schema);
    for (const [key, child] of Object.entries(node)) {
      if (['properties', 'patternProperties', 'dependentSchemas', '$defs', 'definitions'].includes(key)) {
        const direct = reachable && key === 'properties';
        for (const field of Object.values(child ?? {})) visit(field, direct);
      } else if (!['default', 'examples', 'example', 'const', 'enum'].includes(key)) {
        visit(child);
      }
    }
  }
  visit(schema, true);
  return schema;
}

function buildServer<T extends PortableTools>(options: ServerOptions<T> & { auth?: McpAuth<ToolServices<T>> }) {
  const { auth, pageSize, sdk: factory } = options;
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize < 1))
    throw new RangeError('pageSize must be a positive safe integer');
  if ('auth' in options && typeof auth?.authenticate !== 'function') throw new TypeError('Invalid MCP auth');
  const { name, version, title, description, icons, websiteUrl, maxResultBytes = 1048576 } = options;
  const serverInfo = { name, version, title, description, icons, websiteUrl };
  if (!isSpecType.Implementation(serverInfo)) throw new TypeError('Invalid MCP server information');
  if (factory !== undefined && typeof factory !== 'function') throw new TypeError('Invalid MCP server factory');
  if (!Number.isSafeInteger(maxResultBytes) || maxResultBytes < 256)
    throw new RangeError('maxResultBytes must be at least 256');
  const { maxCallsPerSecond = 100 } = options;
  if (!Number.isSafeInteger(maxCallsPerSecond) || maxCallsPerSecond < 1)
    throw new RangeError('maxCallsPerSecond must be a positive safe integer');
  // Keep only the last N admissions, including concurrent and batched calls.
  const admitted: number[] = [];
  let oldest = 0;
  const origins = new Set(options.allowedOrigins);
  const tools =
    options.tools && typeof options.tools === 'object' && !Array.isArray(options.tools)
      ? { ...options.tools }
      : options.tools;
  const metadata = options.toolMetadata;
  if (metadata !== undefined) {
    const registered = new Set(Object.values(tools));
    for (const [tool, fields] of metadata) {
      if (
        !registered.has(tool) ||
        !knownKeys(fields, ['destructiveHint', 'idempotentHint', 'openWorldHint', 'icons', '_meta'])
      )
        throw new TypeError('Expected MCP metadata for a registered tool');
    }
  }
  const catalog = Object.values(bindTools(tools)).map(entry => {
    const { name, title, description, kind, parameters, outputSchema, enabled, hasPreview } = entry;
    const execute = adapterFor<ToolServices<T>, ToolPreview>(entry);
    if (!enabled) throw new TypeError('Declare enabled on MCP tool: ' + name);
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(name)) throw new TypeError('Invalid MCP tool name: ' + name);
    const { icons, _meta, ...hints } = metadata?.get(tools[name as keyof T]!) ?? {};
    const action = kind === 'action';
    const shape = publicSchema(outputSchema, action);
    let portable = true;
    const schema =
      shape &&
      mapSchema(shape, node => {
        if (typeof node.multipleOf !== 'number') return;
        // SDK validators disagree on decimal divisors. For whole divisors the
        // equivalent integer type prevents tolerance from admitting fractions.
        if (!Number.isSafeInteger(node.multipleOf)) portable = false;
        else if (node.type === 'number') node.type = 'integer';
        else if (node.type !== 'integer') portable = false;
      });
    const headers = new Set<string>();
    const inputSchema = mapSchema(parameters, (node, property) => {
      if (!('x-mcp-header' in node)) return;
      const header = node['x-mcp-header'];
      const error = (reason: string) => new TypeError('Invalid x-mcp-header on ' + name + ' (' + reason + ')');
      if (!property) throw error('expected a direct or nested object property');
      if (typeof header !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header))
        throw error('expected an HTTP field-name token');
      if (node.type !== 'string' && node.type !== 'integer' && node.type !== 'boolean')
        throw error('expected string, integer or boolean');
      if (headers.has(header.toLowerCase())) throw error('duplicate header name');
      if (Object.hasOwn(Object.prototype, name)) throw error('name reserved by the SDK tool registry');
      headers.add(header.toLowerCase());
    }) as Tool['inputSchema'] & JsonSchemaType;
    const tool: Tool = {
      name,
      title,
      icons,
      _meta,
      description,
      inputSchema,
      outputSchema: portable ? schema : undefined,
      annotations: { ...hints, readOnlyHint: !action },
    };
    if (!isSpecType.Tool(tool)) throw new TypeError('Invalid MCP tool definition: ' + name);
    // Core owns argument validation and transforms. The SDK needs the wire
    // shape for its HTTP header checks before it invokes the callback.
    const input = headers.size ? fromJsonSchema(inputSchema, validator) : undefined;
    return { tool, input, execute, enabled, action, hasPreview, validate: outputValidator(schema) };
  });

  function attach(
    access: McpRequestOptions<T> | Exclude<Awaited<ReturnType<McpAuth<ToolServices<T>>['authenticate']>>, Response>,
    request?: Request,
    batch?: { operations: number; denied?: PortableTools[string] },
    target?: SdkServer,
  ) {
    const version = 'accessVersion' in access ? access.accessVersion : undefined;
    // The host can change a grant between listing, approval and dispatch.
    function currentAccess() {
      return validAccess(access, !!auth);
    }
    function visible(entry: (typeof catalog)[number], grant: McpRequestOptions<T>) {
      if (entry.action && (!grant.consumeApproval || !entry.hasPreview)) return false;
      return entry.enabled(grant.context);
    }
    const sdk =
      target ??
      (factory
        ? factory(structuredClone(serverInfo), {
            context: access.context,
          })
        : new SdkServer(serverInfo));
    if (!(sdk instanceof SdkServer)) throw new TypeError('Expected an official MCP SDK McpServer');
    const { server } = sdk;
    server.assertCanSetRequestHandler('tools/list');
    server.assertCanSetRequestHandler('tools/call');
    const capabilities = server.getCapabilities();
    // A request-local HTTP handler has no shared change bus. SDK transports
    // registered by the host own their subscriptions and capability flags.
    server.registerCapabilities({
      tools: { listChanged: !request && !!capabilities.tools?.listChanged },
      ...(request && capabilities.resources && { resources: { listChanged: false, subscribe: false } }),
      ...(request && capabilities.prompts && { prompts: { listChanged: false } }),
    });
    function lookup(name: unknown) {
      if (batch) batch.operations++;
      const operation = currentAccess() && catalog.find(entry => entry.tool.name === name && visible(entry, access));
      if (!operation) {
        if (batch && typeof name === 'string' && Object.hasOwn(tools, name)) batch.denied = tools[name]!;
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown tool');
      }
      return operation;
    }
    async function invoke(operation: (typeof catalog)[number], args: unknown, { mcpReq }: ServerContext) {
      const now = performance.now();
      if (admitted.length === maxCallsPerSecond && now - admitted[oldest]! < 1000)
        return failure('Tool call rate limit reached. Try again later.');
      admitted[oldest] = now;
      oldest = (oldest + 1) % maxCallsPerSecond;
      const { action } = operation;
      const { context, consumeApproval } = access;
      if (action && (!operation.hasPreview || typeof consumeApproval !== 'function'))
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown tool');
      const responses = mcpReq.inputResponses;
      if (
        action &&
        (responses || mcpReq.droppedInputResponseKeys?.length) &&
        acceptedContent(responses, 'approval')?.recheck !== true
      )
        return failure('Approval check cancelled. No action taken.');
      const abortSignal = request ? AbortSignal.any([request.signal, mcpReq.signal]) : mcpReq.signal;
      const label = operation.tool.title ?? operation.tool.name;
      const progressToken = mcpReq._meta?.progressToken;
      let progress = 0;
      let active = true;
      let invalid: string[] | undefined;
      let dispatched = false;
      try {
        const value = await operation.execute(args, {
          context,
          consumeApproval,
          async reauthorize() {
            if (auth && request) {
              const current = await auth.authenticate(request);
              if (
                !(current instanceof Response) &&
                validAccess(current, true) &&
                current.accessVersion === version &&
                visible(operation, current)
              )
                return;
            } else if (
              currentAccess() &&
              access.context === context &&
              (!action || access.consumeApproval === consumeApproval) &&
              visible(operation, access)
            )
              return;
            throw new Error('Tool permission revoked');
          },
          abortSignal,
          // Screen details can be private. Only report the public label to MCP.
          progress:
            progressToken === undefined
              ? undefined
              : async () => {
                  if (!active || abortSignal.aborted) return;
                  await mcpReq
                    .notify({
                      method: 'notifications/progress',
                      params: { progressToken, progress: ++progress, message: label },
                    })
                    .catch(() => {});
                },
          onActionStart() {
            dispatched = true;
          },
          onInvalidArguments(fields: string[]) {
            invalid = fields;
          },
        });
        abortSignal.throwIfAborted();
        if (action && value && typeof value === 'object' && 'status' in value && value.status === 'not_executed')
          return failure('Action was not executed. Submit a new request to proceed.');
        // The client may request a recheck. Only the host can consume an approval.
        const envelope = mcpReq.envelope as Record<string, ClientCapabilities> | undefined;
        if (
          !responses &&
          action &&
          envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation?.form &&
          value &&
          typeof value === 'object' &&
          'status' in value &&
          value.status === 'confirmation_required'
        ) {
          return inputRequired({
            inputRequests: {
              approval: inputRequired.elicit({
                message: 'Review ' + label + ' in the app. Check again after approving there.',
                requestedSchema: {
                  type: 'object',
                  properties: {
                    recheck: { type: 'boolean', title: 'Check for approval in the app' },
                  },
                  required: ['recheck'],
                },
              }),
            },
          });
        }
        const output = invalid
          ? failure(
              invalid.length
                ? 'Invalid arguments. Check ' + invalid.join(', ') + '.'
                : 'Invalid arguments. Check the tool input schema.',
            )
          : result(value, !envelope, operation.validate, action);
        return bounded(server.projectCallToolResult(output, operation.tool.outputSchema), maxResultBytes, action);
      } catch {
        if (dispatched) {
          const unknown = result({ status: 'outcome_unknown' });
          unknown.content.unshift({
            type: 'text',
            text: 'Action outcome unknown. Check the operation status before retrying.',
          });
          return { ...unknown, isError: true };
        }
        return failure(abortSignal.aborted ? 'Tool call cancelled.' : 'Tool execution failed.');
      } finally {
        active = false;
      }
    }
    // Register header schemas for the SDK's pre-dispatch Mcp-Param checks.
    // Use one terminal handler so all tools pass through host middleware.
    for (const operation of catalog) {
      if (!operation.input || (request && !visible(operation, access))) continue;
      const { name, description } = operation.tool;
      sdk.registerTool(name, { description, inputSchema: operation.input }, (args, ctx) =>
        invoke(lookup(name), args, ctx),
      );
    }
    server.setRequestHandler('tools/call', ({ params }, ctx) =>
      invoke(lookup(params.name), params.arguments ?? {}, ctx),
    );
    server.setRequestHandler('tools/list', ({ params }) => {
      if (batch) batch.operations++;
      const offered = currentAccess() ? catalog.filter(entry => visible(entry, access)) : [];
      const cursor = params?.cursor;
      const offset = cursor === undefined ? 0 : Number(cursor);
      if (
        cursor !== undefined &&
        (!pageSize ||
          !Number.isSafeInteger(offset) ||
          offset <= 0 ||
          offset >= offered.length ||
          offset % pageSize ||
          String(offset) !== cursor)
      )
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Invalid cursor');
      const start = pageSize ? offset : 0;
      const end = pageSize ? start + pageSize : offered.length;
      return {
        tools: offered.slice(start, end).map(({ tool }) => tool),
        ...(end < offered.length && { nextCursor: String(end) }),
      };
    });
    return sdk;
  }

  async function handle(request: Request, supplied?: McpRequestOptions<T>): Promise<Response> {
    const origin = request.headers.get('origin');
    if (origin !== null && !origins.has(origin)) return new Response('Forbidden', { status: 403 });
    // When configured, only the authenticator may supply a grant.
    const access = auth ? await auth.authenticate(request) : supplied;
    if (access instanceof Response) return access;
    if (!access || !validAccess(access, !!auth)) return new Response('Forbidden', { status: 403 });
    const { challenge } = access;
    // A batch may already contain a successful write. Never replace it with a retry challenge.
    const batch = challenge ? { operations: 0, denied: undefined as PortableTools[string] | undefined } : undefined;
    const response = await createMcpHandler(() => attach(access, request, batch)).fetch(request);
    if (batch?.operations === 1 && batch.denied && challenge) {
      const stepUp = await challenge(batch.denied);
      if (stepUp) {
        await response.body?.cancel();
        return stepUp;
      }
    }
    return response;
  }
  if (auth) return { handle };
  const register: McpServer<T>['register'] = (sdk, access) => {
    if (!(sdk instanceof SdkServer)) throw new TypeError('Expected an official MCP SDK McpServer');
    if (!access || !validAccess(access, false)) throw new TypeError('Expected a manual MCP grant');
    attach(access, undefined, undefined, sdk);
    return sdk;
  };
  return { handle, register };
}

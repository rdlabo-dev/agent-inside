import type { RequestAccess } from './access.generated.js';
import { knownKeys } from './options.generated.js';
import { adapterFor } from './adapter.generated.js';
import type { Tools, ToolServices, ToolPreview } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import type {
  AuthenticatedMcpServer,
  AuthenticatedMcpServerOptions,
  McpAuth,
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
  ProtocolError,
  ProtocolErrorCode,
  McpServer as SdkServer,
  isSpecType,
  type Tool,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { actionError, bounded, failure, result } from './result.js';
import { inputFields, outputFields } from './schema.js';

/** Serves portable tools over HTTP using the supplied bearer authenticator. */
export function createMcpServer<T extends Tools>(options: AuthenticatedMcpServerOptions<T>): AuthenticatedMcpServer;
/** Serves portable tools with host-provided access over HTTP or an existing MCP SDK transport. */
export function createMcpServer<T extends Tools>(options: McpServerOptions<T>): McpServer<T>;
export function createMcpServer<T extends Tools>(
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

// The same tagged JSON encoding in both bindings keeps object order and numeric
// spelling out of the approval match. This key never authorizes a write.
function canonical(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const bytes = new DataView(new ArrayBuffer(8));
    bytes.setFloat64(0, value || 0);
    return ['number', bytes.getBigUint64(0).toString(16)];
  }
  if (Array.isArray(value)) return ['array', value.map(canonical)];
  if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)))
    return [
      'object',
      Object.keys(value)
        .sort()
        .map(key => [key, canonical((value as Record<string, unknown>)[key])]),
    ];
  throw new TypeError('Approval requires JSON data');
}

async function approvalKey(version: string, name: string, input: unknown, preview: ToolPreview) {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical([version, name, input, preview])));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function buildServer<T extends Tools>(options: ServerOptions<T> & { auth?: McpAuth<ToolServices<T>> }) {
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
  const { maxCallsPerSecond } = options;
  if (maxCallsPerSecond !== undefined && (!Number.isSafeInteger(maxCallsPerSecond) || maxCallsPerSecond < 1))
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
    const { name, title, description, kind, parameters, outputSchema, enabled } = entry;
    const hasPreview = 'preview' in entry && typeof entry.preview === 'function';
    const execute = adapterFor<ToolServices<T>, ToolPreview>(entry);
    if (!enabled) throw new TypeError('Declare enabled on MCP tool: ' + name);
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(name)) throw new TypeError('Invalid MCP tool name: ' + name);
    const { icons, _meta, ...hints } = metadata?.get(tools[name as keyof T]!) ?? {};
    const action = kind === 'action';
    const { inputSchema, input } = inputFields(name, parameters);
    const output = outputFields(outputSchema, action);
    const tool: Tool = {
      name,
      title,
      icons,
      _meta,
      description,
      inputSchema,
      outputSchema: output.outputSchema,
      annotations: { ...hints, readOnlyHint: !action },
    };
    if (!isSpecType.Tool(tool)) throw new TypeError('Invalid MCP tool definition: ' + name);
    return { tool, input, execute, enabled, action, hasPreview, validate: output.validate };
  });

  function attach(
    access: McpRequestOptions<T> | Exclude<Awaited<ReturnType<McpAuth<ToolServices<T>>['authenticate']>>, Response>,
    request?: Request,
    batch?: { operations: number; denied?: Tools[string] },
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
      if (maxCallsPerSecond !== undefined) {
        const now = performance.now();
        if (admitted.length === maxCallsPerSecond && now - admitted[oldest]! < 1000)
          return failure('Tool call rate limit reached. Try again later.');
        admitted[oldest] = now;
        oldest = (oldest + 1) % maxCallsPerSecond;
      }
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
          consumeApproval:
            consumeApproval &&
            (async (name, input, preview) => {
              const key = await approvalKey(serverInfo.version, name, input, preview);
              abortSignal.throwIfAborted();
              return consumeApproval({ key, name, input, preview });
            }),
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
          return actionError('not_executed');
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
        if (dispatched) return actionError('outcome_unknown');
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
    const batch = challenge ? { operations: 0, denied: undefined as Tools[string] | undefined } : undefined;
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
    if (!access || !validAccess(access, false) || 'challenge' in access)
      throw new TypeError('Expected a manual MCP grant');
    attach(access, undefined, undefined, sdk);
    return sdk;
  };
  return { handle, register };
}

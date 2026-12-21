import type { Tools, ToolServices, ToolPreview } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import { isSpecType, ProtocolError, ProtocolErrorCode, type Tool } from '@modelcontextprotocol/server';
import { adapterFor } from './adapter.generated.js';
import { knownKeys } from './options.generated.js';
import { inputFields, outputFields } from './schema.js';
import type { McpRequestOptions, ServerOptions } from './types/server.js';

// Compile immutable contracts once. Availability belongs to the current request.
export function compileCatalog<T extends Tools>(options: ServerOptions<T>) {
  const { pageSize } = options;
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize < 1))
    throw new RangeError('pageSize must be a positive safe integer');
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
  const entries = Object.values(bindTools(tools)).map(entry => {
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
    return {
      tool,
      input,
      execute,
      action,
      validate: output.validate,
      source: tools[name]!,
      visible(grant: McpRequestOptions<T>) {
        if (action && (!hasPreview || typeof grant.consumeApproval !== 'function')) return false;
        return enabled(grant.context);
      },
    };
  });

  const byName = new Map(entries.map(entry => [entry.tool.name, entry]));
  return {
    entries,
    get(name: string) {
      return byName.get(name);
    },
    list(grant: McpRequestOptions<T> | undefined, cursor?: string) {
      const offered = grant ? entries.filter(entry => entry.visible(grant)) : [];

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
      const end = pageSize ? offset + pageSize : offered.length;
      return {
        tools: offered.slice(offset, end).map(({ tool }) => tool),
        ...(end < offered.length && { nextCursor: String(end) }),
      };
    },
  };
}

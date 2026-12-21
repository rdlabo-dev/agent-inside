import type { Access, Read, Action, Interrupt, ThreadStorage } from '@agent-inside/core'
import { createProposals } from '@agent-inside/core/mcp'
import { z } from 'zod'
import { createMcpHandler, McpServer, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server'

export function createMcpServer<C extends object = object>(
  options: {
    name: string
    version: string
  } & (
    | { tools: Record<string, Read<C>>; storage?: never; approve?: never }
    | {
        tools: Record<string, Read<C> | Action<C>>
        storage: ThreadStorage
        approve: (offer: Interrupt & { threadId: string; context: C }) => Promise<boolean>
      }
  ),
) {
  const { name, version, tools } = options
  if (Object.keys(options).some(key => !['name', 'version', 'tools', 'storage', 'approve'].includes(key)))
    throw new TypeError('Unexpected MCP option')
  const catalog = Object.entries<Read<C> | Action<C>>(tools)
  const propose =
    options.storage && typeof options.approve === 'function'
      ? createProposals<C>({ tools, storage: options.storage, version })
      : undefined
  for (const [key, read] of catalog) {
    if ((!('invoke' in read) && !propose) || read.enabled === undefined)
      throw new TypeError('Declare enabled on MCP tool: ' + key)
  }
  return {
    async handle(request: Request, ...[access]: Access<C>) {
      const origin = request.headers.get('origin')
      if (origin !== null && origin !== new URL(request.url).origin)
        return new Response('Forbidden', { status: 403 })
      const context = access?.context as C
      return createMcpHandler(() => {
        const server = new McpServer({ name, version })
        server.server.registerCapabilities({ tools: { listChanged: false } })
        let count = 0
        for (const [key, read] of catalog) {
          if (!read.allowed(context)) continue
          count++
          server.registerTool(
            key,
            {
              description: read.description,
              inputSchema: read.inputSchema,
              outputSchema:
                'invoke' in read ? read.outputSchema : z.object({ status: z.string(), text: z.string() }),
              annotations: { readOnlyHint: 'invoke' in read },
            },
            async args => {
              try {
                let structuredContent
                if ('invoke' in read) structuredContent = await read.invoke(args, context)
                else {
                  const outcome = await propose!(key, args, context, options.approve!, request.signal)
                  if (!outcome.actionStatus) throw new Error('Check the original thread')
                  structuredContent = { status: outcome.actionStatus, text: outcome.text }
                }
                return {
                  structuredContent,
                  content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
                }
              } catch {
                const text =
                  'invoke' in read ? 'Tool failed' : 'Check the original change in the app. Do not retry.'
                return { isError: true, content: [{ type: 'text', text }] }
              }
            },
          )
        }
        if (!count) {
          server.server.setRequestHandler('tools/list', () => ({ tools: [] }))
          server.server.setRequestHandler('tools/call', () => {
            throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown tool')
          })
        }
        return server
      }).fetch(request)
    },
  }
}

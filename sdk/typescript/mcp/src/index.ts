import type { Access, Read } from '@agent-inside/core'
import { createMcpHandler, McpServer, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server'

export function createMcpServer<C extends object = object>(options: {
  name: string
  version: string
  tools: Record<string, Read<C>>
}) {
  const { name, version, tools } = options
  if (Object.keys(options).some((key) => !['name', 'version', 'tools'].includes(key)))
    throw new TypeError('Unexpected MCP option')
  const catalog = Object.entries(tools)
  for (const [key, read] of catalog) {
    if (!('invoke' in read) || read.enabled === undefined)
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
              outputSchema: read.outputSchema,
              annotations: { readOnlyHint: true },
            },
            async (args) => {
              try {
                const structuredContent = await read.invoke(args, context)
                return {
                  structuredContent,
                  content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
                }
              } catch {
                return { isError: true, content: [{ type: 'text', text: 'Tool failed' }] }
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

import { All, Body, Controller, Inject, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Services } from './inventory.module.js';

export const INVENTORY_AGENT = Symbol('INVENTORY_AGENT');

// Synthetic principals for this example only. Use your session and MCP token verifier in production.
function authenticate(channel: 'CHAT' | 'MCP', bearer?: string) {
  for (const shop of ['east', 'west']) {
    const key = process.env['DEMO_' + channel + '_' + shop.toUpperCase()];
    if (key && bearer === 'Bearer ' + key) return { shop };
  }
  throw new UnauthorizedException();
}

@Controller()
export class InventoryController {
  constructor(@Inject(INVENTORY_AGENT) private readonly inside: Services) {}

  @Post('chat')
  async chat(@Req() req: IncomingMessage, @Body() body: unknown, @Res() res: ServerResponse) {
    const context = authenticate('CHAT', req.headers.authorization);
    await send(
      await this.inside.agent.handle(request('/chat', req, body), {
        context,
        storage: this.inside.storage(context.shop),
      }),
      res,
    );
  }

  @All('mcp')
  async mcp(@Req() req: IncomingMessage, @Body() body: unknown, @Res() res: ServerResponse) {
    const context = authenticate('MCP', req.headers.authorization);
    await send(await this.inside.mcp.handle(request('/mcp', req, body), { context }), res);
  }
}

function request(path: string, req: IncomingMessage, body: unknown) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string' && (['accept', 'content-type', 'origin'].includes(name) || name.startsWith('mcp-')))
      headers.set(name, value);
  }
  return new Request('https://inventory.example' + path, {
    method: req.method,
    headers,
    body: req.method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

// API Gateway REST buffers the finite response to each request.
async function send(response: Response, res: ServerResponse) {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

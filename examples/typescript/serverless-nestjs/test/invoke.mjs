import { handler } from '../dist/index.js';

export async function invoke(path, token, body) {
  const httpMethod = body ? 'POST' : 'GET';
  const headers = {
    host: 'localhost',
    accept: path === '/mcp' ? 'application/json, text/event-stream' : 'application/json',
    'content-type': 'application/json',
  };
  if (token) headers.authorization = 'Bearer ' + token;
  const result = await handler(
    {
      path,
      httpMethod,
      headers,
      requestContext: { identity: { sourceIp: '127.0.0.1' } },
      body: JSON.stringify(body) ?? null,
      isBase64Encoded: false,
    },
    {},
  );
  const content = result.isBase64Encoded ? Buffer.from(result.body, 'base64').toString() : result.body;
  return { status: result.statusCode, content };
}

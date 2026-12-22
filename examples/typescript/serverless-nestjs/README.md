# Serverless NestJS

Run NestJS 12 locally or on AWS Lambda behind API Gateway. The basic app serves
`GET /`. The optional inventory demo exposes one Nest service through Agent Inside
chat and MCP. Both use the same [Nest module](src/app.module.ts) locally and in
the [Lambda handler](src/index.ts).

## Try the inventory demo

From the repository root, [build the local SDKs](../../../CONTRIBUTING.md#build-and-check)
with `npm run setup`. Then use Node.js 26 for the example.

```sh
cd examples/typescript/serverless-nestjs
npm ci --ignore-scripts
npm run test:inventory
ENABLE_INVENTORY=1 DEMO_CHAT_EAST=local-chat DEMO_MCP_EAST=local-mcp npm run start:prod
```

The test builds the demo and sends API Gateway events to the Lambda handler.
It checks that a warm handler keeps shops separate and rejects credentials
from the other channel. The demo resolves Core and MCP from the repository's
npm workspaces. No AWS account or model key is needed.

In another terminal, send a literal SKU to the chat endpoint.

```sh
curl http://127.0.0.1:3000/chat \
  -H 'Authorization: Bearer local-chat' \
  -H 'Content-Type: application/json' \
  -d '{"question":"red"}'
```

Expect `{"finishReason":"completed","text":"red: 12 bottles"}`.
Call the same tool over MCP and look for `{"sku":"red","count":12}` in
`result.structuredContent`.

```sh
curl http://127.0.0.1:3000/mcp \
  -H 'Authorization: Bearer local-mcp' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"stock","arguments":{"sku":"red"}}}'
```

The [controller](src/assistant/inventory.controller.ts) selects the shop from
the bearer token on every request. Set distinct `DEMO_CHAT_WEST` and
`DEMO_MCP_WEST` tokens to try the west shop, where `red` has 8 bottles.
The [module](src/assistant/inventory.module.ts) injects the stock service
and shares the tool and its output schema between chat and MCP.

The [offline model](src/assistant/offline.ts) scripts tool selection and review.
It reads the count from the tool result. For a real app, [connect a model](../../../docs/typescript/models.md),
replace the demo tokens with verified identities and configure the trusted
public origin in the controller. API Gateway REST buffers responses.

## Continue on another instance

The demo above needs no database. For multi-turn chat, finish the inventory
build above, stop the server and set `DEMO_DATABASE_URL` to a dedicated test
PostgreSQL database. These commands create a table and write synthetic threads.

```sh
psql "$DEMO_DATABASE_URL" -v ON_ERROR_STOP=1 -f threads.sql
npm run test:threads
ENABLE_INVENTORY=1 DEMO_CHAT_EAST=local-chat npm run start:prod
```

Repeat the first chat request for `red` and copy the returned `threadId`.
Restart the server with the same settings or send the next request to another
instance backed by the same database.

```sh
curl http://127.0.0.1:3000/chat \
  -H 'Authorization: Bearer local-chat' \
  -H 'Content-Type: application/json' \
  -d '{"question":"again","threadId":"REPLACE_WITH_THREAD_ID"}'
```

Expect `red: 12 bottles` with the same ID. The model finds the SKU in prior
user messages and reads stock again. A west-shop token cannot reopen the
east-shop thread. Each shop represents one demo account. Scope production
storage to the authenticated tenant, user and resource.

The [adapter](src/assistant/postgres.ts) opens a dedicated session for each
turn. Use a direct connection to the primary or session pooling. Transaction
pooling cannot preserve the session lock. Keep enough connections and request
time for model calls and waiting turns. The example limits lock waits to
10 seconds. A timeout fails the request. Plan retention for stored dialogue.

The [tests](test/threads.mjs) run concurrent Lambda handlers and approval
decisions in separate Node processes. The booking fixture tests writes
without exposing a booking route. Each save commits independently while the
session holds the lock. A disconnected process may still finish a business
call. The service must enforce [action IDs and receipt recovery](../../../docs/concepts/approval.md#what-the-host-guarantees).

## Run the basic app independently

Use Node.js 26 in this directory. The basic app builds without the SDKs.

```sh
npm ci
npm test
npm start
```

Open http://127.0.0.1:3000/ to see `Hello World!`. The basic Lambda test also
checks that the chat and MCP routes are absent. Use `npm run start:dev` for watch mode.

## Deploy the basic app

Review [serverless.yml](serverless.yml), configure AWS credentials and sign in
with `npx serverless login`. Running `npm run deploy` builds the basic app and
creates a public API Gateway REST API and Lambda function in us-east-1.
The local inventory demo is excluded from this deployment.

# PHP (Experimental)

This source-only prototype has no stable release.

Give the agent the same function your shop already calls. Keep the shop ID
and database connection inside the function. The model supplies only the SKU.

## Try it offline

Target 64-bit PHP 8.2–8.5 with FFI, Composer 2 and Rust 1.100.1.
Start in the repository root on Linux or macOS. No API key is needed.
For deployment, see [install in an existing app](api.md#install-in-an-existing-application).

```sh
composer install --no-dev
sdk/php/bin/agent-inside-build
composer test
```

The tests exercise real Rust decisions with scripted replies. Try the
[Laravel example](../../examples/php-laravel/README.md) to read inventory
from SQLite. The result changes from 12 bottles to 11 after a sale. The
other shop's inventory stays private. A third lookup loses access during review
and stops before querying SQLite or calling the model again.

## Connect a model

Run the [offline example](examples.md) or connect a
[Chat Completions provider](providers/README.md).
See [tools](tools.md) for binding a method to the current shop and
[conversations](conversations.md) for handling follow-up requests.

## Confirm a change

Start with [a versioned booking update](confirmation.md). The app stores
the approval record and checks access again before writing.

## API coverage

PHP supports synchronous reads and versioned actions. See the
[agent API](api.md), [PHP reference](reference.md) and
[MCP integration options](mcp.md). Compare the
[TypeScript guide](../typescript/README.md) for a full SDK.

## Check the SDK

See [supported versions and development checks](examples.md#check-the-sdk).

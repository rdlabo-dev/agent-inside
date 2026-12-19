# PHP agent API

## Register a lookup

After [connecting a model](providers/README.md), pass your bound inventory
method and an application permission check. Here `$inventory->canRead()`
stands for the application's current access decision.

```php
use AgentInside\Agent;

$agent = new Agent(
    model: $model,
    tools: [$inventory->stock(...)],
    authorize: fn(string $name): bool => $name === 'stock' && $inventory->canRead(),
);
$answer = $agent->run('How many red bottles remain?');
```

The callback receives a tool name and must return `true` to allow it.
Without a callback all registered tools are available. The runtime supplies
the default step limit when you omit `maxSteps`.

## Handle a stopped turn

A successful run returns a string. Catch `AgentInside\TurnStopped` to
handle a stop. If access is revoked, the agent may stop with `forbidden`.
A competing journal claim can cause `thread_conflict`. Reload trusted state
before proceeding. For pending changes or an uncertain write, follow
[confirmation and recovery](confirmation.md).

## Install in an existing application

For an existing app before the first Packagist release, point Composer
at a local checkout of this branch. Replace the path with your checkout.

```sh
composer config repositories.agent-inside path /absolute/path/to/agent-inside
composer require 'agent-inside/core:@dev'
vendor/bin/agent-inside-build
```

Build the library on the target platform during deployment, once per SDK
upgrade. The build command uses the bundled Cargo.lock and requires access
to Cargo dependencies. At run time, PHP loads the matching library
and reads `runtime/include/turn.h` from the Composer package. Keep this
header in the package even if you deploy the library separately and set
`AGENT_INSIDE_LIBRARY` to its absolute path. Never load a library selected
by a request.
The C ABI is private to the matching checkout.

The examples run in a trusted CLI process with `php -d ffi.enable=1`.
Check your deployment's FFI policy before adopting this SDK. If your host
forbids FFI, this binding cannot run there. Avoid enabling it globally
on shared servers.

See the [PHP reference](reference.md) for signatures and the
[TypeScript agent API](../typescript/api.md) for other run modes.

#!/bin/sh
# Run the same journeys against the installed Python wheel and packed npm artifacts.
# The isolated tree inherits only third-party peers from the checkout.
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d .sdk-contract.XXXXXX)
trap 'rm -rf "$stage"' EXIT
for name in core mcp auth; do
  dir="$stage/node_modules/@agent-inside/$name"
  mkdir -p "$dir"
  file=$(npm pack --silent --ignore-scripts --pack-destination "$stage" "./sdk/typescript/$name")
  tar -xzf "$stage/$file" --strip-components=1 -C "$dir"
done
tar -cf "$stage/tests.tar" test/sdk-contract.mjs test/model-fixture.mjs test/python-client.mjs test/conformance.test.mjs test/fixtures \
  examples/typescript/support/local-auth.mjs examples/typescript/support/local-provider.mjs \
  examples/typescript/support/models.mjs examples/typescript/support/openrouter.mjs \
  eval/replay.mjs sdk/typescript/core/test/action-fixture.mjs
tar -xf "$stage/tests.tar" -C "$stage"
node "$stage/test/python-client.mjs"
node "$stage/test/sdk-contract.mjs"
node --test "$stage/test/conformance.test.mjs"

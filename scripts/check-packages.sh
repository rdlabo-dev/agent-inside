#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Exercise only what a consumer can install. Keep the checkout out of module resolution.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset NODE_PATH PYTHONPATH
packs=$(npm pack ./sdk/typescript/core ./sdk/typescript/mcp ./sdk/typescript/auth --pack-destination dist --silent)
version=$(node -p "require('./package.json').version")
python_version=$(node scripts/version.mjs)
for pack in $packs; do
  tar -xOf "dist/$pack" package/package.json | node -e '
    const pkg = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const version = process.argv[1];
    if (pkg.repository?.url !== "git+https://github.com/rdlabo-dev/agent-inside.git" ||
        pkg.version !== version ||
        (pkg.name === "@agent-inside/mcp" && pkg.dependencies["@agent-inside/core"] !== version))
      throw new Error("Check release metadata for " + pkg.name);
  ' "$version"
  cp "dist/$pack" "$tmp/"
done
mkdir -p "$tmp/examples/storage"
cp examples/storage/sqlite.ts examples/storage/sqlite_store.py examples/storage/messages.py "$tmp/examples/storage/"
mkdir -p "$tmp/docs"
cp -R docs/python "$tmp/docs/"
cp -R test tsconfig.json dist/agent_inside-"$python_version"-*.whl "$tmp/"
node -p 'JSON.stringify({private:false,type:"module"})' > "$tmp/package.json"
# Exercise the README and language guides against the installed packages.
extract_lookup() {
  awk -v lang="$1" -v marker="${3:-$1}" '
    $0 == "<!-- quickstart " marker " -->" { marked = 1; next }
    (marked && $0 == "```" lang) || $0 == "```" lang " id=" marker { copying = 1; next }
    marked && !copying && NF { exit 1 }
    copying && /^```$/ { done = 1; exit }
    copying
    END { if (!done) { print "Missing quickstart in " FILENAME > "/dev/stderr"; exit 1 } }
  ' "$2"
}
extract_lookup js README.md > "$tmp/readme.mjs"
extract_lookup python README.md > "$tmp/readme.py"
extract_lookup ts docs/typescript/README.md quickstart-define-tables > "$tmp/lookup.mts"
extract_lookup ts docs/typescript/README.md quickstart-call-tables >> "$tmp/lookup.mts"
extract_lookup python docs/python/README.md quickstart-define-tables > "$tmp/lookup.py"
extract_lookup python docs/python/README.md quickstart-call-tables >> "$tmp/lookup.py"
echo "import { tool } from '@agent-inside/core'; import { z } from 'zod'" > "$tmp/plugin.mts"
extract_lookup ts docs/typescript/agent.md agent-get-booking >> "$tmp/plugin.mts"
extract_lookup ts docs/typescript/agent.md agent-plugin >> "$tmp/plugin.mts"
echo 'export { context, getBooking, guestPairs, reading }' >> "$tmp/plugin.mts"
echo 'from agent_inside import tool' > "$tmp/plugin.py"
extract_lookup python docs/python/agent.md agent-get-booking >> "$tmp/plugin.py"
extract_lookup python docs/python/agent.md agent-plugin >> "$tmp/plugin.py"
cp examples/typescript/booking.mts examples/python/booking.py "$tmp/"
cp examples/typescript/testing.mts examples/python/testing.py "$tmp/"
root=$PWD
cd "$tmp"
uv venv --python 3.12 .venv
export PATH="$PWD/.venv/bin:$PWD/node_modules/.bin:$PATH"
manifest="$root/package.json"
if [ "${1:-}" = --updates ]; then
  # Keep optional providers out of the first install.
  python "$root/scripts/dependency-updates.py" "$PWD"
  export UV_OVERRIDE="$PWD/updates.txt"
  manifest="$PWD/updates.json"
fi
npm install --ignore-scripts --no-audit --no-fund --omit=dev --save-exact arktype@3.0.11 ./agent-inside-core-*.tgz
test ! -d node_modules/zod
node test/standard.mjs
# Cover the embedded browser decoder in a fresh process without Node's native zlib hook.
node --input-type=module -e 'process.getBuiltinModule = undefined; await import("./test/standard.mjs")'
node -p 'JSON.stringify({...require("./package.json"),devDependencies:require(process.argv[1]).devDependencies})' "$manifest" > package.next
mv package.next package.json
npm install --ignore-scripts --no-audit --no-fund --omit=dev --save-exact zod@4.5.4
# Running local tests before a build must not ship machine-specific bytecode.
python - <<'PYTHON'
from pathlib import Path
from zipfile import ZipFile

with ZipFile(next(Path.cwd().glob("agent_inside-*.whl"))) as package:
    assert not any(name.endswith(".pyc") for name in package.namelist())
PYTHON
uv pip install ./*.whl
python -c 'from importlib.metadata import version; import sys; assert version("agent-inside") == sys.argv[1]' "$python_version"
test -z "$(find node_modules/@modelcontextprotocol -mindepth 1 -print -quit 2>/dev/null)"
python -c 'from importlib.util import find_spec; assert find_spec("mcp") is None'
test "$(node readme.mjs)" = '19:00, 20:00'
test "$(python readme.py)" = '19:00, 20:00'
test "$(node lookup.mts)" = '19:00, 20:00'
test "$(python lookup.py)" = '19:00, 20:00'
test "$(node plugin.mts)" = 'one left over'
test "$(python plugin.py)" = 'one left over'
node test/plugin-guide.mjs
PYTHONPATH=. python -B test/plugin_guide.py
python -B test/quickstart.py
node test/direct.mjs
node test/app-journeys.mjs
python -B test/direct.py

npm install --ignore-scripts --no-audit --no-fund ./agent-inside-mcp-*.tgz ./agent-inside-auth-*.tgz
uv pip install "./$(basename ./*.whl)[mcp]" httpx2==2.18.1 openai==3.74.1 google-genai==3.12.0 mypy==1.18.2
if [ "${1:-}" = --updates ]; then
  npm ls --all ai @ai-sdk/provider @ai-sdk/openai @ai-sdk/google @ai-sdk/anthropic @modelcontextprotocol/client @modelcontextprotocol/server
  python -c 'from importlib.metadata import version; print("mcp", version("mcp"), "pydantic", version("pydantic"))'
fi
python -B test/python_guides.py
python -m mypy --strict test/public.py test/compat/consumer.py readme.py lookup.py plugin.py booking.py testing.py
tsc --allowJs --checkJs --strict --noUncheckedIndexedAccess --noEmit --skipLibCheck --target es2023 --module nodenext readme.mjs lookup.mts plugin.mts booking.mts testing.mts
tsc -p test --skipLibCheck false
tsc -p test/tsconfig.worker.json
# Check inferred exports after moving declarations away from their source and its relative imports.
tsc --strict --module nodenext --target es2023 --declaration --emitDeclarationOnly --outDir dist/consumer test/declarations.mts
tsc --strict --module nodenext --target es2023 --noEmit dist/consumer/declarations.d.mts
node test/compat/consumer.ts
python -B test/compat/consumer.py
node test/agent.mjs
python -B test/agent.py
node test/plugins.mjs
python -B test/plugins.py
node test/plugin-controls.mjs
python -B test/plugin_controls.py
node test/stream.mjs
python -B test/stream.py
node test/model.mjs
node test/providers.mjs
python -B test/model.py
python -B test/providers.py
node test/auth.mjs
node test/lookup.mjs
python -B test/lookup.py
node test/mcp-read.mjs
python -B test/mcp_read.py
node test/protocol.mjs
python -B test/protocol.py
node test/mcp-change.mjs
python -B test/mcp_change.py
node test/thread.mjs
node test/api.mjs
node test/approval.mjs
python -B test/app_http.py
python -B test/thread.py
python -B test/api.py
test "$(node testing.mts)" = 'One booking for four'
test "$(python testing.py)" = 'One booking for four'
python -B test/compat/replay.py
python -B test/journey.py

python -B test/api/test_surface.py
if [ "${1:-}" = --record-api ]; then
  node test/api/check.mjs "$version" "${2:?Specify the stable SDK version}"
  # Keep the reviewed references untouched until the maintainer verifies the release.
  (set -C; cat api.json > "$root/dist/api-$version.json")
else
  node test/api/check.mjs "$version"
fi

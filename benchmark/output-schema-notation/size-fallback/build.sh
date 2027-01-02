#!/bin/bash
set -eu
here=$PWD
cd ../../..
git diff --quiet HEAD -- runtime/src sdk/typescript/core/src sdk/python/agent_inside || exit 1
trap 'python "$here/patch.py" A' EXIT
export PATH="$PWD/node_modules/.bin:$PATH" CARGO_NET_OFFLINE=true
for arm in A B C; do
  dest="$PWD/dist/$arm"
  mkdir -p "$dest"
  python "$here/patch.py" "$arm"
  # Use the repository release build through the core compile.
  sed -n '/^CARGO_PROFILE_RELEASE_OPT_LEVEL=/,/^tsc -p sdk\/typescript\/core$/p' scripts/build.sh | bash -e
  cp LICENSE sdk/typescript/core/dist/
  cp -R sdk/typescript/core/{dist,package.json} "$dest/"
  (cd sdk/typescript/core && npm pack --cache "$PWD/../../../dist/npm-cache" --offline --ignore-scripts --pack-destination "$dest")
  cp LICENSE sdk/python/
  (cd sdk/python && maturin build --release --locked -i "$(which python)" -o "$dest")
  unzip -oq "$dest"/*.whl -d "$dest"
done
python "$here/patch.py" A

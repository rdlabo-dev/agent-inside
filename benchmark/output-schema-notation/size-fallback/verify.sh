#!/bin/bash
set -eu
here=$PWD
cd ../../..
git diff --quiet HEAD -- runtime/src sdk/typescript/core/src sdk/python/agent_inside || exit 1
trap 'python "$here/patch.py" A' EXIT
for arm in B C; do
 python "$here/patch.py" "$arm"
 git diff --numstat HEAD -- runtime/src sdk/typescript/core/src sdk/python/agent_inside > "$here/results/lines-$arm.tsv"
 cargo test --offline --locked --manifest-path runtime/Cargo.toml --lib
done

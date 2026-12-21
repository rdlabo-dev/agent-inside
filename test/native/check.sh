#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cargo build --locked --manifest-path runtime/Cargo.toml --features native
export LD_LIBRARY_PATH="$tmp:$PWD/runtime/target/debug"
jdk=$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")
cc -shared -fPIC -I"$jdk/include" -I"$jdk/include/linux" test/native/jni.c -Lruntime/target/debug -linside_turn -o "$tmp/libreplay.so"
kotlinc test/native/Replay.kt -include-runtime -d "$tmp/replay.jar"
node test/native/contract.mjs "$tmp/replay.jar"

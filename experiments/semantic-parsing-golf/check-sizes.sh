#!/bin/sh
set -eu

cd "$(dirname "$0")"
check() {
    name=$1
    budget=$2
    shift 2
    for path do test -r "$path"; done
    size=$(gzip -9 -n -c "$@" | wc -c)
    printf '%-8s %6d / %6d bytes\n' "$name" "$size" "$budget"
    test "$size" -le "$budget"
}

set -- src/graph.rs src/tiny.rs
check golf 1000 src/golf.rs
check tiny 5000 "$@"
set -- "$@" src/micro.rs src/small.rs
check micro 10000 "$@"
set -- "$@" src/prose.rs
check small 50000 "$@"
check maximum 100000 "$@" src/maximum.rs

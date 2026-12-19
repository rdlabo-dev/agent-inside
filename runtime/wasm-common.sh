# Sourced by both Wasm producers from runtime/.
case "$#:${1-}" in
  0:|1:--check) mode=${1-} ;;
  *) echo "Usage: sh $0 [--check]" >&2; exit 2 ;;
esac

artifact() {
  if [ "$mode" = --check ]; then
    cmp "$1" "$2"
  else
    install -m 644 "$1" "$2"
  fi
}

# rust-src can make rustc embed local paths instead of the standard /rustc/<hash> prefix.
revision=$(rustc -Vv | awk '/^commit-hash:/ {print $2}')
stdlib="$(rustc --print sysroot)/lib/rustlib/src/rust"
export RUSTC_WRAPPER="$PWD/wasm-rustc.sh"
export RUSTFLAGS="--remap-path-prefix=$stdlib=/rustc/$revision"

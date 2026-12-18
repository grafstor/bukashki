#!/bin/sh
set -eu
cd "$(dirname "$0")"
name=${1:-ocean}
case "$(uname -s)" in
  Darwin) set -- -C link-arg=-Wl,-undefined,dynamic_lookup ;;
  Linux) set -- -C link-arg=-ldl ;;
  *) echo 'Use the WebAssembly kernel on this platform.' >&2; exit 1 ;;
esac

if [ "$name" = shoals ]; then set -- -C target-cpu=native -C codegen-units=1 --cfg shoals "$@"; elif [ "$name" != ocean ]; then exit 1; fi
out="$name.node.$$"
rustc "$name.rs" --edition 2021 --crate-type cdylib -C opt-level=3 -C lto=fat -C panic=abort -C strip=debuginfo "$@" -o "$out"
mv "$out" "$name.node"

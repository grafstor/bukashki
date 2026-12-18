#!/bin/sh
set -eu
cd "$(dirname "$0")"
# No external crates. Each instance gets its own stack in imported memory.
build_kernel(){
  output=$1
  shift
  rustc ocean.rs --crate-type cdylib --target wasm32-unknown-unknown \
    -C opt-level=3 -C panic=abort -C strip=symbols -C lto=fat \
    -C link-arg=--import-memory -C link-arg=--export=__heap_base \
    -C link-arg=--export=__stack_pointer -C link-arg=--max-memory=1073741824 \
    "$@" -o "$output"
}
build_kernel ocean.wasm
build_kernel parallel.wasm -C target-feature=+atomics,+bulk-memory,+mutable-globals -C link-arg=--shared-memory

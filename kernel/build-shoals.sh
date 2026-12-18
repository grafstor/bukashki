#!/bin/sh
set -eu
cd "$(dirname "$0")"
rustc shoals.rs --edition 2021 --cfg shoals --crate-type cdylib --target wasm32-unknown-unknown \
  -C opt-level=3 -C panic=abort -C strip=symbols -C lto=fat \
  -C link-arg=--export=__heap_base -o shoals.wasm

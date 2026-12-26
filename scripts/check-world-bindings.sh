#!/usr/bin/env bash
# Are the committed bindings (packages/world-bindings/src) those of the world module? A release makes them again, and when the committed ones
# are old it changes files in its checkout while the game is closed, and the next step stops. Run it after `npm run build -w @orchard/world`;
# it writes only to a folder of its own.
set -euo pipefail
cd "$(dirname "$0")/.."
module=${1:-packages/world/dist/bundle.js}
test -s "$module" || { echo "no built world module at $module: run npm run build -w @orchard/world" >&2; exit 66; }
fresh=$(mktemp -d); trap 'rm -rf -- "$fresh"' EXIT
spacetime generate --lang typescript --js-path "$module" --out-dir "$fresh/src" --no-config --yes >"$fresh/log" 2>&1 || { cat "$fresh/log" >&2; exit 1; }
test -s "$fresh/src/index.ts" || { cat "$fresh/log" >&2; echo 'the bindings could not be made' >&2; exit 1; }
if ! diff -r -q packages/world-bindings/src "$fresh/src" >&2; then
  diff -r -u packages/world-bindings/src "$fresh/src" | head -n 40 >&2 || true
  echo 'The committed bindings are not those of the world module. Run npm run generate -w @orchard/world and commit packages/world-bindings/src.' >&2
  exit 65
fi
echo 'The committed bindings are those of the world module.'

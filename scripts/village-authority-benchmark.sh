#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ORCHARD_RESIDENT_MAP:?Set ORCHARD_RESIDENT_MAP to an archived live-map.json}"
export NODE_OPTIONS=--max-old-space-size=1024 ORCHARD_AUTHORITY_BENCH=1
timeout 240s node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism --disableConsoleIntercept scripts/village-authority-scale.test.ts

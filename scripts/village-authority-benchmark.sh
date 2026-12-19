#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ORCHARD_RESIDENT_MAP:?Set ORCHARD_RESIDENT_MAP to an archived live-map.json}"
export NODE_OPTIONS=--max-old-space-size=1024 ORCHARD_AUTHORITY_BENCH=1
# ORCHARD_AUTHORITY_EVENING=1 follows 500 residents from shift end to midnight.
limit=240
if [[ ${ORCHARD_AUTHORITY_EVENING:-0} == 1 ]]; then limit=390; fi
timeout "${limit}s" node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism --disableConsoleIntercept scripts/village-authority-scale.test.ts

#!/usr/bin/env bash
# ORCHARD_RESIDENT_MAP=/path/to/live-map.json bash scripts/village-benchmark.sh
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export NODE_OPTIONS="--max-old-space-size=1024"
export ORCHARD_VILLAGE_BENCH=1
export ORCHARD_VILLAGE_CHECKPOINT="$scratch/inn.json"
run_tests() {
  timeout 120s node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism --disableConsoleIntercept "$@"
}
echo 'Local only. Two simulated inn callers, zero connected clients. No SpacetimeDB or GPU.'
ORCHARD_VILLAGE_RESUME=0 run_tests scripts/village-reliability.test.ts
ORCHARD_VILLAGE_RESUME=1 run_tests scripts/village-reliability.test.ts
run_tests scripts/village-{scale,lighting}.test.ts
run_tests packages/sim/src/living/{freight,ledger,overnight}.test.ts \
  packages/world/src/{inn-orders,ship-cargo,ship-voyage.integration,railway,automation-railway.integration,workshop}.test.ts

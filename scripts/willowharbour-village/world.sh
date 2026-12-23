#!/usr/bin/env bash
# A disposable world for the village: own host on a loopback port, a copy of this checkout's module without production sign-in,
# and this checkout's client. Stays up until it gets TERM or INT; then it stops what it started and deletes its directory.
#   VILLAGE_WORLD_PORT=38461 VILLAGE_CLIENT_PORT=38462 bash scripts/willowharbour-village/world.sh <state directory>
# The state directory gets owner-token, target.json and logs. Needs `npm run assets:build` first. Never the production host or database.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd); state=$(mkdir -p "${1:?state directory}" && cd "$1" && pwd)
world_port=${VILLAGE_WORLD_PORT:-38461} client_port=${VILLAGE_CLIENT_PORT:-38462} database=orchard-chunk-soak-village
for port in "$world_port" "$client_port"; do
  [[ $port =~ ^[0-9]+$ ]] && (( port > 3000 && port != 5173 )) || { echo "bad port $port" >&2; exit 64; }
  if ss -ltnH "sport = :$port" | grep -q .; then echo "port $port is in use" >&2; exit 69; fi
done
test -f "$root/packages/assets/generated/atlas.packs.json"
work=$(mktemp -d /tmp/orchard-village-world.XXXXXX); pids=()
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; done; rm -rf -- "$work"; rm -f "$state/owner-token" "$state/target.json"; }
trap cleanup EXIT; trap 'exit 130' INT TERM
mkdir -p "$work/packages" "$state/chunks"; cp -a "$root/packages/world" "$work/packages/world"; rm -rf "$work/packages/world/node_modules"
[[ ! -d $root/packages/world/node_modules ]] || ln -s "$root/packages/world/node_modules" "$work/packages/world/node_modules"
for dir in "$root"/packages/*; do name=$(basename "$dir"); [[ $name == world ]] || ln -s "$dir" "$work/packages/$name"; done
ln -s "$root/node_modules" "$work/node_modules"; find "$work/packages/world/src" -name '*.test.ts' -delete
host="http://127.0.0.1:$world_port"
spacetime start --listen-addr "127.0.0.1:$world_port" --data-dir "$work/data" --in-memory --non-interactive >"$state/host.log" 2>&1 & pids+=("$!")
for _ in $(seq 150); do curl -fsS "$host/v1/ping" >/dev/null 2>&1 && break; kill -0 "${pids[0]}" || { tail -20 "$state/host.log"; exit 1; }; sleep 0.2; done
curl -fsS -X POST "$host/v1/identity" >"$work/identity.json"; owner=$(jq -r .identity "$work/identity.json"); jq -r .token "$work/identity.json" >"$state/owner-token"
[[ $owner =~ ^[0-9a-f]{64}$ ]]
auth=$work/packages/world/src/auth-policy.ts index=$work/packages/world/src/index.ts
sed -i "s/^export const OIDC_CLIENT_IDS: readonly string\[\] = \[.*\];/export const OIDC_CLIENT_IDS: readonly string[] = [];/; s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/&'$owner',/" "$auth"
sed -i 's/^  if (productionAuthEnabled()$/  if (true/' "$index"
grep -q "'$owner'," "$auth"; grep -q '^  if (true$' "$index"
spacetime publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >"$state/publish.log" 2>&1 & publishing=$!
client() { cd "$root" && exec env -u VITE_SPACETIMEDB_URI -u VITE_OIDC_CLIENT_ID S4G_OUT_DIR="$state/dist" S4G_PREVIEW_PORT="$client_port" S4G_WORLD_HOST="$host" S4G_CHUNK_AUTHORITY=on \
  VITE_CHUNK_RUNTIME_MODE=on VITE_SPACETIMEDB_DATABASE="$database" VITE_ENABLE_LOCAL_PROFILES=true ORCHARD_WORLD_CHUNK_DIR="$state/chunks" \
  node node_modules/vite/bin/vite.js "$1" --config scripts/chunk-runtime-acceptance.vite.config.ts --mode chunk-runtime-preview; }
[[ -n ${VILLAGE_KEEP_DIST:-} && -f $state/dist/index.html ]] || (client build) >"$state/build.log" 2>&1 || { tail -30 "$state/build.log"; exit 1; }
wait "$publishing" || { tail -40 "$state/publish.log"; exit 1; }
client preview >"$state/preview.log" 2>&1 & pids+=("$!")
for _ in $(seq 150); do curl -fsS "http://127.0.0.1:$client_port/v1/database/$database" >/dev/null 2>&1 && break; sleep 0.2; done
echo "{\"host\":\"$host\",\"database\":\"$database\",\"client\":\"http://127.0.0.1:$client_port\",\"pid\":$$}" >"$state/target.json"
echo "village world ready: $host, client http://127.0.0.1:$client_port"
while kill -0 "${pids[@]}" 2>/dev/null; do sleep 2 & wait $!; done

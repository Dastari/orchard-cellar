#!/usr/bin/env bash
# Connected vessel-loss and commercial freight recovery regression against a
# disposable isolated loopback SpacetimeDB host. Only the local fixture auth
# seams change in the disposable module; combat damage, sinking, manifest
# recovery, and overflow drain use unmodified world code.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
map=$(realpath "${1:?Pass the local live-map.json archive path}")
test -f "$map"
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${FREIGHT_RECOVERY_NODE_MODULES:-${STAGE_ONE_NODE_MODULES:-$root/node_modules}}
test -x "$bin/spacetimedb-standalone"
test -x "$bin/spacetimedb-cli"
test -f "$deps/tsx/dist/cli.mjs"
work=$(mktemp -d /tmp/orchard-freight-recovery.XXXXXXXX)
pid=
stop() {
  if [[ -n $pid ]]; then
    kill -TERM "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}
cleanup() {
  stop
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
cd "$work"
export HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/share" RAYON_NUM_THREADS=1
mkdir packages scripts node_modules node_modules/@orchard
for dep in "$deps"/*; do
  [[ ${dep##*/} == @orchard ]] || ln -s "$dep" node_modules/
done
target_ref=${FREIGHT_RECOVERY_REF:-$(git -C "$root" rev-parse HEAD)}
for name in world sim lifecycle-authoring world-bindings studio engine ui; do
  ln -s "$work/packages/$name" node_modules/@orchard/
done
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(( port > 3000 ))
host="http://127.0.0.1:$port"
database="orchard-freight-recovery-$port"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out private.pem >/dev/null 2>&1
openssl ec -in private.pem -pubout -out public.pem >/dev/null 2>&1
start() {
  "$bin/spacetimedb-standalone" start --listen-addr "127.0.0.1:$port" --data-dir "$work/data" \
    --jwt-pub-key-path "$work/public.pem" --jwt-priv-key-path "$work/private.pem" \
    --non-interactive >>host.log 2>&1 &
  pid=$!
  for _ in {1..150}; do
    kill -0 "$pid" || break
    if curl --noproxy '*' -fsS "$host/v1/ping" &>/dev/null && ss -ltnpH "sport = :$port" | grep -q "pid=$pid,"; then
      echo "Disposable host $pid on $host ($database)"
      return
    fi
    sleep 0.2
  done
  tail -12 host.log
  echo 'Standalone host failed to bind' >&2
  exit 1
}
start
for i in 0 1; do
  curl --noproxy '*' -fsS -X POST "$host/v1/identity" > "identity-$i.json"
done
owner=$(jq -r .identity identity-0.json)
[[ $owner =~ ^[0-9a-f]{64}$ ]]
cli="$bin/spacetimedb-cli"
"$cli" login --token "$(jq -r .token identity-0.json)" >login.log 2>&1
publish() {
  echo "Publishing $1"
  rm -rf "$work/packages"
  git -C "$root" archive "$1" package.json scripts/chunk-authority-live-rows.ts scripts/chunk-fixture-publication.ts scripts/materialize-world-chunks.ts \
    packages/{world,sim,lifecycle-authoring,world-bindings,studio,engine,ui}/{src,package.json} \
    packages/lifecycle-authoring/{generated,source} packages/world/tsconfig.json \
    packages/assets/{content,props/vehicle_orchard_sloop.ship.json} | tar -x
  find packages/world/src -name '*.test.ts' -delete
  auth=packages/world/src/auth-policy.ts
  index=packages/world/src/index.ts
  if ! grep -Fq "export const OIDC_CLIENT_IDS: readonly string[] = ['orchard-web', 'orchard-studio'];" "${auth}" \
    || [[ "$(grep -c "^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$" "${auth}")" != "1" ]] \
    || [[ "$(grep -c "^  if (productionAuthEnabled()$" "${index}")" != "1" ]]; then
    echo "freight_recovery_auth_seam_unexpected" >&2
    exit 1
  fi
  sed -i "s/export const OIDC_CLIENT_IDS: readonly string\[\] = \['orchard-web', 'orchard-studio'\];/export const OIDC_CLIENT_IDS: readonly string[] = [];/" "${auth}"
  sed -i "s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['${owner}',/" "${auth}"
  sed -i "s/^  if (productionAuthEnabled()$/  if (true/" "${index}"
  if ! "$cli" publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >publish.log 2>&1; then
    tail -25 publish.log
    exit 1
  fi
  if grep -E '(^Error: Uncaught|^Error: Errors occurred:|could not extract schema|Build failed)' publish.log >/dev/null; then
    tail -25 publish.log
    exit 1
  fi
  grep -E "Created new database|Updated database|Migrat|Updating database" publish.log || true
}
snapshot() {
  local phase=$1
  jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
    --data-binary "SELECT * FROM freight_lot" "$host/v1/database/$database/sql" > "${phase}-freight_lot.json"
  jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
    --data-binary "SELECT * FROM ship_hold" "$host/v1/database/$database/sql" > "${phase}-ship_hold.json"
  jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
    --data-binary "SELECT * FROM inventory_overflow" "$host/v1/database/$database/sql" > "${phase}-inventory_overflow.json"
  jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
    --data-binary "SELECT * FROM world_npc WHERE kind = 'orchard_sloop'" "$host/v1/database/$database/sql" > "${phase}-orchard_sloop.json"
}
run() {
  cp "$root"/scripts/freight-recovery-check.ts "$root"/scripts/freight-recovery-helpers.ts scripts/
  timeout 480 node node_modules/tsx/dist/cli.mjs scripts/freight-recovery-check.ts "$port" "$1" "$map"
}
publish "$target_ref"
run scenario
snapshot post-loss
run ledger-check
stop
start
snapshot post-restart
run restart

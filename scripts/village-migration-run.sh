#!/usr/bin/env bash
# Run from a checkout with dependencies installed. Only the soak auth seams
# change in the disposable module. The second identity is a regular player.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
map=$(realpath "${1:?Pass the local live-map.json archive path}")
test -f "$map"
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${STAGE_ONE_NODE_MODULES:-$root/node_modules}
test -x "$bin/spacetimedb-standalone"
test -f "$deps/tsx/dist/cli.mjs"
work=$(mktemp -d /tmp/orchard-village-migration.XXXXXXXX)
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
baseline=${VILLAGE_MIGRATION_BASELINE:-6be9665d8240f477f3d882a7099e67bcebf8e278}
candidate=${VILLAGE_MIGRATION_CANDIDATE:-$(git -C "$root" rev-parse HEAD)}
for name in world sim lifecycle-authoring world-bindings studio engine ui; do
  ln -s "$work/packages/$name" node_modules/@orchard/
done
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(( port > 3000 ))
host="http://127.0.0.1:$port"
database="orchard-chunk-soak-stage-one-$port"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out private.pem
openssl ec -in private.pem -pubout -out public.pem
start() {
  "$bin/spacetimedb-standalone" start --listen-addr "127.0.0.1:$port" --data-dir "$work/data" --jwt-pub-key-path "$work/public.pem" --jwt-priv-key-path "$work/private.pem" --non-interactive >>host.log 2>&1 &
  pid=$!
  for _ in {1..150}; do
    kill -0 "$pid" || break
    if curl --noproxy '*' -fsS "$host/v1/ping" &>/dev/null && ss -ltnpH "sport = :$port" | grep -q "pid=$pid,"; then
      echo "Disposable host $pid on $host"
      return
    fi
    sleep 0.2
  done
  tail -8 host.log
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
# Private table readback requires the same disposable publisher for both builds.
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
    echo "migration_auth_seam_unexpected" >&2
    exit 1
  fi
  sed -i "s/export const OIDC_CLIENT_IDS: readonly string\[\] = \['orchard-web', 'orchard-studio'\];/export const OIDC_CLIENT_IDS: readonly string[] = [];/" "${auth}"
  sed -i "s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['${owner}',/" "${auth}"
  sed -i "s/^  if (productionAuthEnabled()$/  if (true/" "${index}"
  if ! "$bin/spacetimedb-cli" publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >publish.log 2>&1; then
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
  for table in town_routine player_appearance world_npc active_dialogue world_clock world_environment town_payroll; do
    jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
      --data-binary "SELECT * FROM $table" "$host/v1/database/$database/sql" > "$1-$table.json"
  done
}
run() {
  cp "$root"/scripts/village-migration-check.ts "$root"/scripts/village-migration-helpers.ts scripts/
  git -C "$root" show "$candidate:scripts/second-town.ts" > scripts/second-town.ts
  timeout 600 node node_modules/tsx/dist/cli.mjs scripts/village-migration-check.ts "$port" "$1" "$map"
}
publish "$baseline"
run seed
snapshot legacy
publish "$candidate"
snapshot migrated
run upgrade
stop
start
run restart
stop
start
run yarrow-restart

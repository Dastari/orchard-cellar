#!/usr/bin/env bash
# Two characters are half-way through their quests in the world of before; then that world is updated.
#
#   bash scripts/quest-upgrade-run.sh
#
# Starts a throwaway world host of its own on a free port, publishes the module of QUEST_UPGRADE_BASELINE, plays
# (`scripts/quest-upgrade-check.ts`), publishes QUEST_UPGRADE_CANDIDATE over it with deleting switched off, applies the
# content of the release, restarts, and plays the same quests to their end. Everything it makes is in one directory of its
# own and is deleted at the end. Only the sign-in of the module is opened, in a COPY of it.
#
# QUEST_UPGRADE_STUDIO=1 waits before the last part, so that Cellar Studio can publish to the world: it prints the address,
# goes on when `studio-done` is in its directory, and plays the quest that was made there.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${STAGE_ONE_NODE_MODULES:-$root/node_modules}
test -x "$bin/spacetimedb-standalone"
test -f "$deps/tsx/dist/cli.mjs"
baseline=$(git -C "$root" rev-parse "${QUEST_UPGRADE_BASELINE:-1d217ca6e}")
candidate=$(git -C "$root" rev-parse "${QUEST_UPGRADE_CANDIDATE:-HEAD}")
work=$(mktemp -d "${QUEST_UPGRADE_DIR:-/tmp}/orchard-quest-upgrade.XXXXXXXX")
pid=
stop() {
  if [[ -n $pid ]]; then
    kill -TERM "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}
cleanup() { stop; rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT TERM
cd "$work"
export HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/share" RAYON_NUM_THREADS=1
mkdir packages scripts node_modules node_modules/@orchard
for dep in "$deps"/*; do
  [[ ${dep##*/} == @orchard ]] || ln -s "$dep" node_modules/
done
for name in world sim lifecycle-authoring world-bindings studio engine ui terrain-painter; do
  ln -s "$work/packages/$name" node_modules/@orchard/
done
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(( port > 3000 ))
host="http://127.0.0.1:$port"
database="orchard-chunk-soak-quests-$port"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out private.pem 2>/dev/null
openssl ec -in private.pem -pubout -out public.pem 2>/dev/null
start() {
  "$bin/spacetimedb-standalone" start --listen-addr "127.0.0.1:$port" --data-dir "$work/data" --jwt-pub-key-path "$work/public.pem" --jwt-priv-key-path "$work/private.pem" --non-interactive >>host.log 2>&1 &
  pid=$!
  for _ in {1..300}; do
    kill -0 "$pid" || break
    if curl --noproxy '*' -fsS "$host/v1/ping" &>/dev/null && ss -ltnpH "sport = :$port" | grep -q "pid=$pid,"; then
      echo "Throwaway host $pid on $host"
      return
    fi
    sleep 0.2
  done
  tail -8 host.log
  echo 'quest_upgrade_host_failed' >&2
  exit 1
}
start
for i in 0 1; do curl --noproxy '*' -fsS -X POST "$host/v1/identity" > "identity-$i.json"; done
owner=$(jq -r .identity identity-0.json)
[[ $owner =~ ^[0-9a-f]{64}$ ]]
"$bin/spacetimedb-cli" login --token "$(jq -r .token identity-0.json)" >login.log 2>&1
publish() {
  echo "Publishing $1"
  rm -rf "$work/packages"
  # What the module of before may not have yet.
  local newer
  newer=$(git -C "$root" ls-tree --name-only "$1" -- scripts/quest-letters.ts scripts/quest-letters-world.ts packages/terrain-painter/src packages/terrain-painter/package.json)
  # shellcheck disable=SC2086
  git -C "$root" archive "$1" $newer package.json scripts/chunk-authority-live-rows.ts scripts/content-head-release.ts scripts/world-rejoin-credentials.ts scripts/cooking-content-continuity.ts \
    scripts/chunk-fixture-publication.ts scripts/materialize-world-chunks.ts \
    packages/{world,sim,lifecycle-authoring,world-bindings,studio,engine,ui}/{src,package.json} \
    packages/lifecycle-authoring/{generated,source} packages/world/tsconfig.json \
    packages/assets/{content,props/vehicle_orchard_sloop.ship.json} | tar -x
  find packages/world/src -name '*.test.ts' -delete
  local auth=packages/world/src/auth-policy.ts index=packages/world/src/index.ts
  if ! grep -Fq "export const OIDC_CLIENT_IDS: readonly string[] = ['orchard-web', 'orchard-studio'];" "$auth" \
    || [[ "$(grep -c "^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$" "$auth")" != 1 ]] \
    || [[ "$(grep -c "^  if (productionAuthEnabled()$" "$index")" != 1 ]]; then
    echo quest_upgrade_auth_seam_unexpected >&2
    exit 1
  fi
  sed -i "s/^export const OIDC_CLIENT_IDS: .*/export const OIDC_CLIENT_IDS: readonly string[] = [];/
    s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['$owner',/" "$auth"
  sed -i "s/^  if (productionAuthEnabled()$/  if (true/" "$index"
  if ! "$bin/spacetimedb-cli" publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >publish.log 2>&1 \
    || grep -qE '(^Error: Uncaught|^Error: Errors occurred:|could not extract schema|Build failed)' publish.log; then
    tail -25 publish.log
    exit 1
  fi
  grep -E "Created new database|Updated database|Migrat" publish.log || true
}
# What belongs to the characters, as the host has it, so that nothing between can make it look better.
snapshot() {
  for table in player_quest player_quest_baseline quest_world_item player_quest_flag player_quest_reach_presence player_wallet player_statistic player_skill_track player_container_cell $2; do
    jq -r '"Authorization: Bearer " + .token' identity-0.json | curl --noproxy '*' -fsS -H @- \
      --data-binary "SELECT * FROM $table" "$host/v1/database/$database/sql" > "$1-$table.json"
  done
}
run() {
  # With QUEST_UPGRADE_AGAIN=1 a part that failed is played again when `again` is in the directory, on the same world.
  until cp "$root/scripts/quest-upgrade-check.ts" scripts/ && timeout 600 node node_modules/tsx/dist/cli.mjs scripts/quest-upgrade-check.ts "$port" "$database" "$1"; do
    [[ ${QUEST_UPGRADE_AGAIN:-} == 1 ]] || exit 1
    echo "Waiting to play \"$1\" again: $work"
    until [[ -e again ]]; do kill -0 "$pid"; sleep 1; done
    rm again
  done
}
# The island as this checkout composes it: without ground nobody can stand anywhere.
(cd "$root" && node node_modules/tsx/dist/cli.mjs scripts/quest-upgrade-island.ts "$work/island.json")
publish "$baseline"
run before
# The runs themselves, when the world of before already keeps them.
if git -C "$root" grep -q player_quest_run "$baseline" -- packages/world/src; then snapshot before player_quest_run; else snapshot before ''; fi
publish "$candidate"
snapshot after player_quest_run
run updated
run content
stop
start
run restarted
if git -C "$root" cat-file -e "$candidate:scripts/quest-letters.ts" 2>/dev/null; then run letters; fi
if [[ ${QUEST_UPGRADE_STUDIO:-} == 1 ]]; then
  echo "Waiting for Studio: $host $database $work"
  until [[ -e studio-done ]]; do kill -0 "$pid"; sleep 1; done
  run published
fi
echo 'Quests kept through the update.'

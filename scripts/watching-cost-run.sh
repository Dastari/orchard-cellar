#!/usr/bin/env bash
# What seeing and hearing costs the world: a throwaway host of its own on a free port, the module of this checkout's HEAD
# with timers round the two steps of the watching (in a COPY of it), and people who sneak through the town at night.
#
#   bash scripts/watching-cost-run.sh            1, then 8, then 24 people
#   WATCHING_PEOPLE="1 40" bash scripts/watching-cost-run.sh
#
# Never touches port 3000. Everything it makes is in one directory of its own and is deleted at the end; the report goes to
# standard output. Hold the Agent Mail reservation `.locks/full-check` while it runs: a busy machine spoils the numbers.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${STAGE_ONE_NODE_MODULES:-$root/node_modules}
people=${WATCHING_PEOPLE:-1 8 24}
test -x "$bin/spacetimedb-standalone"
test -f "$deps/tsx/dist/cli.mjs"
work=$(mktemp -d /tmp/orchard-watching-cost.XXXXXXXX)
pid=
cleanup() {
  if [[ -n $pid ]]; then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
# The island as this checkout composes it: without ground nobody can stand anywhere.
(cd "$root" && node node_modules/tsx/dist/cli.mjs scripts/quest-upgrade-island.ts "$work/island.json")
cd "$work"
export HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/share" RAYON_NUM_THREADS=1
mkdir packages scripts node_modules node_modules/@orchard
for dep in "$deps"/*; do [[ ${dep##*/} == @orchard ]] || ln -s "$dep" node_modules/; done
for name in world sim lifecycle-authoring world-bindings studio engine ui terrain-painter; do ln -s "$work/packages/$name" node_modules/@orchard/; done
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(( port > 3000 ))
host="http://127.0.0.1:$port"
database="orchard-chunk-soak-watching-$port"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out private.pem 2>/dev/null
openssl ec -in private.pem -pubout -out public.pem 2>/dev/null
"$bin/spacetimedb-standalone" start --listen-addr "127.0.0.1:$port" --data-dir "$work/data" --jwt-pub-key-path "$work/public.pem" --jwt-priv-key-path "$work/private.pem" --non-interactive >host.log 2>&1 &
pid=$!
for _ in {1..300}; do
  kill -0 "$pid"
  if curl --noproxy '*' -fsS "$host/v1/ping" &>/dev/null; then break; fi
  sleep 0.2
done
most=0; for count in $people; do (( count > most )) && most=$count; done
for (( i = 0; i < most; i++ )); do curl --noproxy '*' -fsS -X POST "$host/v1/identity" >"identity-$i.json"; done
owner=$(jq -r .identity identity-0.json)
[[ $owner =~ ^[0-9a-f]{64}$ ]]
"$bin/spacetimedb-cli" login --token "$(jq -r .token identity-0.json)" >login.log 2>&1
git -C "$root" archive HEAD package.json \
  scripts/{chunk-authority-live-rows,chunk-fixture-publication,content-head-release,cooking-content-continuity,materialize-world-chunks,world-rejoin-credentials}.ts \
  packages/{world,sim,lifecycle-authoring,world-bindings,studio,engine,ui,terrain-painter}/{src,package.json} \
  packages/lifecycle-authoring/{generated,source} packages/world/tsconfig.json \
  packages/assets/{content,props/vehicle_orchard_sloop.ship.json} | tar -x
find packages/world/src -name '*.test.ts' -delete
node "$root/scripts/watching-cost-timers.mjs" packages/world/src "$owner"
if ! timeout 300 "$bin/spacetimedb-cli" publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >publish.log 2>&1 \
  || grep -qE '(^Error: Uncaught|^Error: Errors occurred:|could not extract schema|Build failed)' publish.log; then
  tail -25 publish.log; exit 1
fi
cp "$root/scripts/watching-cost-people.ts" scripts/
echo "load before: $(cut -d' ' -f1-3 /proc/loadavg)"
# shellcheck disable=SC2086
timeout 500 node node_modules/tsx/dist/cli.mjs scripts/watching-cost-people.ts "$port" "$database" $people >phases || { tail -20 host.log; exit 1; }
echo "load after: $(cut -d' ' -f1-3 /proc/loadavg)"
node "$root/scripts/watching-cost-report.mjs" phases data/replicas/*/module_logs/*.log

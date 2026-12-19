#!/usr/bin/env bash
# Linux with installed dependencies and SpacetimeDB. Run from a checkout:
# bash scripts/magic-connected-run.sh
# The local module is built from HEAD. Only its disposable copy gets test
# authentication and first-connect inventory/XP. No map or server data needed.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${STAGE_ONE_NODE_MODULES:-$root/node_modules}
test -x "$bin/spacetimedb-standalone"
test -f "$deps/tsx/dist/cli.mjs"
work=$(mktemp -d /tmp/orchard-magic-connected.XXXXXXXX)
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
export HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/share" RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1
mkdir packages scripts node_modules node_modules/@orchard
for dep in "$deps"/*; do
  [[ ${dep##*/} == @orchard ]] || ln -s "$dep" node_modules/
done
for name in world sim lifecycle-authoring world-bindings studio engine ui; do
  ln -s "$work/packages/$name" node_modules/@orchard/
done
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(( port > 3000 ))
host="http://127.0.0.1:$port"
database="orchard-magic-$port"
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
caster=$(jq -r .identity identity-0.json)
[[ $caster =~ ^[0-9a-f]{64}$ ]]
publish() {
  echo "Publishing $1"
  git -C "$root" archive "$1" package.json scripts/chunk-authority-live-rows.ts \
    packages/{world,sim,lifecycle-authoring,world-bindings,studio,engine,ui}/{src,package.json} \
    packages/lifecycle-authoring/{generated,source} packages/world/tsconfig.json \
    packages/assets/{content,props/vehicle_orchard_sloop.ship.json} | tar -x
  find packages/world/src -name '*.test.ts' -delete
  auth=packages/world/src/auth-policy.ts
  index=packages/world/src/index.ts
  [[ $(grep -Fc "export const OIDC_CLIENT_IDS: readonly string[] = ['orchard-web', 'orchard-studio'];" "$auth") == 1 ]]
  [[ $(grep -c '^    const currentMigration = {$' "$index") == 1 ]]
  sed -i '/^export const OIDC_CLIENT_IDS:/c export const OIDC_CLIENT_IDS: readonly string[] = [];' "$auth"
  cat >starter.ts <<EOF
    if (ctx.sender.toHexString() === '$caster') {
      putPlayerCell(ctx.db, ctx.sender, 'hotbar', 0, { itemKind: 'aether_primer', quantity: 1, durability: 0, lit: false });
      putPlayerCell(ctx.db, ctx.sender, 'equipment', 3, { itemKind: 'ash_wand', quantity: 1, durability: 120, lit: false });
      grantSkillExperience(ctx, ctx.sender, 'magic', 80n);
    }
EOF
  sed -i '/^    const currentMigration = {$/e cat starter.ts' "$index"
  if ! timeout 180 "$bin/spacetimedb-cli" publish "$database" --anonymous --no-config --server "$host" \
      --module-path "$work/packages/world" --delete-data=never --yes=remote >publish.log 2>&1; then
    tail -25 publish.log
    exit 1
  fi
}
publish HEAD
cp "$root/scripts/magic-connected.ts" scripts/
timeout 90 node node_modules/tsx/dist/cli.mjs scripts/magic-connected.ts "$port"

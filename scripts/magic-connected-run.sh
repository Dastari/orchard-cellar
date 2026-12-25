#!/usr/bin/env bash
# Linux with installed dependencies and SpacetimeDB. Run from a checkout:
# bash scripts/magic-connected-run.sh [--touch | --charms]
# The local module is built from HEAD. Only its disposable copy gets test
# authentication, starter gear, progress, crops and flat encounter terrain. No map or server data needed.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
bin=${SPACETIME_BIN_DIR:-$HOME/.local/share/spacetime/bin/current}
deps=${STAGE_ONE_NODE_MODULES:-$root/node_modules}
test -x "$bin/spacetimedb-standalone"
test -f "$deps/tsx/dist/cli.mjs"
# shellcheck source=scripts/trial-checkout.sh
source "$root/scripts/trial-checkout.sh"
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
# --charms: the seven books of charms, what the spells use up, and a Magic level that may read them all.
charms_starter() {
  cat >starter.ts <<EOF
    if (ctx.sender.toHexString() === '$caster') {
      ['wayfarer_charms', 'lamp_charms', 'river_charms', 'shelter_charms', 'mirror_charms', 'ground_charms', 'starfall_book'].forEach((itemKind, index) =>
        putPlayerCell(ctx.db, ctx.sender, 'hotbar', index, { itemKind, quantity: 1, durability: 0, lit: false }));
      ['moon_powder', 'charged_dust', 'storm_glass', 'moon_oil', 'cinder_heart', 'full_moon_draught'].forEach((itemKind, index) =>
        putPlayerCell(ctx.db, ctx.sender, 'backpack', index, { itemKind, quantity: 5, durability: 0, lit: false }));
      putPlayerCell(ctx.db, ctx.sender, 'equipment', 3, { itemKind: 'ash_wand', quantity: 1, durability: 120, lit: false });
      grantSkillExperience(ctx, ctx.sender, 'magic', 100_000_000n);
      dropWorldItemStack(ctx, { itemKind: 'wood', quantity: 9, x: 413.5 * TILE_SIZE_FIXED, y: 410.5 * TILE_SIZE_FIXED, droppedAtTick: 0n, durability: 0, lit: true, spaceId: TOPSIDE_SPACE_ID });
    }
EOF
}
# Every login brings full Mana and half the Health. With a skill point spent it is at the Ash Shore camp.
charms_arrival() {
  cat >arrival.ts <<EOF
  if (ctx.sender.toHexString() === '$caster') {
    const shore = ensurePlayerSkillTrack(ctx, ctx.sender, 'magic').spentPoints > 0;
    teleportPlayer(ctx, ctx.db.player_position.identity.find(ctx.sender)!, TOPSIDE_SPACE_ID,
      (shore ? 675.5 : 410.5) * TILE_SIZE_FIXED, (shore ? 203.5 : 410.5) * TILE_SIZE_FIXED);
    const vitals = advancePlayerStats(ctx, ctx.sender, ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n);
    ctx.db.player_stats.identity.update({ ...vitals, manaCenti: 10_000, healthCenti: shore ? 10_000 : 5_000 });
  }
EOF
}
start
for i in 0 1; do
  curl --noproxy '*' -fsS -X POST "$host/v1/identity" > "identity-$i.json"
done
caster=$(jq -r .identity identity-0.json)
[[ $caster =~ ^[0-9a-f]{64}$ ]]
publish() {
  echo "Publishing $1"
  trial_checkout "$1"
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
      const track = ensurePlayerSkillTrack(ctx, ctx.sender, 'magic');
      ctx.db.player_skill_track.id.update({ ...track, bonusPoints: 4 });
      // Two dry crops, one outside the initial 3x3 reach.
      for (const offset of [0, 2]) {
        const tileX = 410 + offset, tileY = 410, spaceId = TOPSIDE_SPACE_ID;
        const cell = { id: worldSoilId(spaceId, tileX, tileY), tileX, tileY, spaceId,
          chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES) };
        ctx.db.world_soil.insert({ ...cell, watered: false, tilledAtTick: 0n, wateredAtTick: 0n });
        ctx.db.world_crop.insert({ ...cell, owner: ctx.sender, cropKind: LEGACY_CROP_KIND,
          plantedAtTick: 0n, growthTicks: 0n, growthUpdatedAtTick: 0n, composted: false });
      }
    }
EOF
  [[ $mode != --charms ]] || charms_starter
  sed -i '/^    const currentMigration = {$/e cat starter.ts' "$index"
  # Travel from the crop plot to Ash Shore on the final login.
  cat >arrival.ts <<EOF
  if (ctx.sender.toHexString() === '$caster') {
    const trained = ensurePlayerSkillTrack(ctx, ctx.sender, 'magic').spentPoints === 5;
    teleportPlayer(ctx, ctx.db.player_position.identity.find(ctx.sender)!, TOPSIDE_SPACE_ID,
      (trained ? 675.5 : 410.5) * TILE_SIZE_FIXED, (trained ? 203.5 : 410.5) * TILE_SIZE_FIXED);
  }
EOF
  [[ $mode != --charms ]] || charms_arrival
  # Install the authored region policy and a level, open Cinderwake test arena.
  # Keep encounter spawning, AI, target checks, damage and rewards intact.
  sed -i '
    s/HEARTH_ISLANDS, OUTDOOR_SIGHT_PADDING_TILES/HEARTH_ISLANDS, HEARTH_COMBAT_REGIONS, OUTDOOR_SIGHT_PADDING_TILES/
    s/return liveIslandCollisionRuntime(ctx)?.combatPolicy;/return liveIslandCollisionRuntime(ctx)?.combatPolicy ?? new CombatRegionPolicy(HEARTH_COMBAT_REGIONS);/
    /stepOutdoorEncounters(ctx, authorityTick/s/tickLiveMapRuntime?.combatPolicy/liveIslandCombatPolicy(ctx)/
    /function collisionForSpace(/,/^)/ { /^)/a\  if (spaceId === TOPSIDE_SPACE_ID) return { width: SURVIVAL_WORLD_SIZE, height: SURVIVAL_WORLD_SIZE, blocked: new Uint8Array(SURVIVAL_WORLD_SIZE ** 2) };
    }
    /const statisticsTick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;/e cat arrival.ts
  ' "$index"
  if ! timeout 180 "$bin/spacetimedb-cli" publish "$database" --anonymous --no-config --server "$host" \
      --module-path "$work/packages/world" --delete-data=never --yes=remote >publish.log 2>&1; then
    tail -25 publish.log
    exit 1
  fi
}
mode=${1:-}
publish HEAD
if [[ $mode == --charms ]]; then
  cp "$root/scripts/magic-charms.ts" scripts/
  timeout 420 node node_modules/tsx/dist/cli.mjs scripts/magic-charms.ts "$port"
  exit
fi
if [[ $mode == --touch ]]; then
  timeout 120 node "$root/scripts/magic-touch.mjs" "$port"
  exit
fi
cp "$root/scripts/magic-connected.ts" scripts/
timeout 90 node node_modules/tsx/dist/cli.mjs scripts/magic-connected.ts "$port"

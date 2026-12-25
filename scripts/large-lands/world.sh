#!/usr/bin/env bash
# A private world for a land of any size: own host on a loopback port, a copy of this checkout's module without production sign-in, and a content
# pack with one more space, `space:trial_land` (id 1). Three trial-only reducers are added to the copy: `trialGo` (stand somewhere), `trialBoat`
# (a boat under one's feet) and `trialFill` (animals all over a space). Stays up until TERM or INT, then stops what it started and deletes its directory.
#   LAND_WORLD_PORT=39230 bash scripts/large-lands/world.sh <state directory> [size of the land in tiles] [its height, if not square]
# LAND_WORLD_DISK=1 keeps the world on disk instead of in memory; USR1 then stops the host and starts it again (target.json gets the new pid).
# <state directory>/work is this world's tree; run the scripts of it with `npx tsx <state directory>/work/scripts/large-lands/...`.
# Never the production host or database.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd); state=$(mkdir -p "${1:?state directory}" && cd "$1" && pwd); size=${2:-896} high=${3:-${2:-896}}
port=${LAND_WORLD_PORT:-39230} database=orchard-chunk-soak-land work=$state/work
[[ $port =~ ^[0-9]+$ ]] && (( port > 39000 )) || { echo "bad port $port" >&2; exit 64; }
if ss -ltnH "sport = :$port" | grep -q .; then echo "port $port is in use" >&2; exit 69; fi
[[ ! -e $work && ! -e $state/data ]] || { echo "$state is in use or was not cleaned" >&2; exit 73; }
pids=()
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; done; rm -rf -- "$work" "$state/data"; rm -f "$state/owner-token" "$state/target.json"; }
trap cleanup EXIT; trap 'exit 130' INT TERM
mkdir -p "$work/packages/assets" "$work/node_modules/@orchard"
for entry in "$root"/node_modules/* "$root"/node_modules/.bin; do [[ $(basename "$entry") == @orchard ]] || ln -s "$(realpath "$entry")" "$work/node_modules/$(basename "$entry")"; done
for dir in "$root"/packages/*; do
  name=$(basename "$dir"); ln -s "$work/packages/$name" "$work/node_modules/@orchard/$name"
  case $name in
    assets) for entry in "$dir"/*; do [[ $(basename "$entry") == content ]] && cp -a "$entry" "$work/packages/assets/content" || ln -s "$entry" "$work/packages/assets/$(basename "$entry")"; done ;;
    client | studio) ln -s "$dir" "$work/packages/$name" ;;
    *) cp -a "$dir" "$work/packages/$name"; rm -rf "$work/packages/$name/node_modules" ;;
  esac
done
cp -a "$root/scripts" "$work/scripts"; for file in package.json tsconfig.json tsconfig.base.json; do [[ ! -e $root/$file ]] || cp "$root/$file" "$work/$file"; done
find "$work/packages/world/src" -name '*.test.ts' -delete
node -e '
  const fs = require("fs"), [file, size, high] = process.argv.slice(1), tall = Math.ceil(high / 64) * 64, spaces = JSON.parse(fs.readFileSync(file));
  spaces.push({ id: "space:trial_land", kind: "space", schemaVersion: 1, spaceId: 1, name: "Trial Land", sizeTiles: Math.ceil(size / 64) * 64, generator: "land", environment: "outdoor", ambient: "clock", weather: true, audioBed: spaces.find(s => s.spaceId === 0).audioBed, seaJoin: [0, "south", tall - 36, 0, 64 - tall] });
  fs.writeFileSync(file, JSON.stringify(spaces.sort((a, b) => a.id < b.id ? -1 : 1)));' "$work/packages/assets/content/spaces.json" "$size" "$high"
host="http://127.0.0.1:$port"
host_up() {
  spacetime start --listen-addr "127.0.0.1:$port" --data-dir "$state/data" $([[ -n ${LAND_WORLD_DISK:-} ]] || echo --in-memory) --non-interactive >>"$state/host.log" 2>&1 & pids=("$!")
  for _ in $(seq 1500); do curl -fsS "$host/v1/ping" >/dev/null 2>&1 && return; kill -0 "${pids[0]}" || { tail -20 "$state/host.log"; exit 1; }; sleep 0.1; done
}
target() { echo "{\"host\":\"$host\",\"database\":\"$database\",\"hostPid\":${pids[0]},\"pid\":$$}" >"$state/target.json"; }
host_up
curl -fsS -X POST "$host/v1/identity" >"$state/identity.json"; owner=$(jq -r .identity "$state/identity.json"); jq -r .token "$state/identity.json" >"$state/owner-token"; rm -f "$state/identity.json"
[[ $owner =~ ^[0-9a-f]{64}$ ]]
auth=$work/packages/world/src/auth-policy.ts index=$work/packages/world/src/index.ts
sed -i "s/^export const OIDC_CLIENT_IDS: readonly string\[\] = \[.*\];/export const OIDC_CLIENT_IDS: readonly string[] = [];/; s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/&'$owner',/" "$auth"
sed -i 's/^  if (productionAuthEnabled()$/  if (true/' "$index"
# Room for a land of twice the size in one go: the real limits are 64 MiB handed in ahead of a publication and 128 MiB in one.
sed -i 's/^export const CHUNK_STAGE_QUOTA_BYTES = 64 /export const CHUNK_STAGE_QUOTA_BYTES = 512 /' "$work/packages/world/src/content/chunk-shadow-runtime.ts"
sed -i 's/total > 128 \* 1024/total > 512 * 1024/' "$work/packages/world/src/content/chunk-shadow-runtime.ts"; grep -q 'total > 512' "$work/packages/world/src/content/chunk-shadow-runtime.ts"
grep -q "'$owner'," "$auth"; grep -q '^  if (true$' "$index"
cat >>"$index" <<'TS'

export const trialGo = spacetimedb.reducer({ spaceId: t.u16(), tileX: t.u16(), tileY: t.u16() }, (ctx, { spaceId, tileX, tileY }) => {
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  teleportPlayer(ctx, position, spaceId, tileX * TILE_SIZE_FIXED + 128, tileY * TILE_SIZE_FIXED + 200);
});
/** A boat under one's feet, on the water where one stands. */
export const trialBoat = spacetimedb.reducer({ kind: t.string() }, (ctx, { kind }) => {
  const position = ctx.db.player_position.identity.find(ctx.sender)!, id = nextBoatNpcId(ctx);
  launchBoatAt(ctx, position, id, Math.floor(position.x / TILE_SIZE_FIXED), Math.floor(position.y / TILE_SIZE_FIXED), contentRegistry(ctx).npcs.get(kind)!);
  updateWorldNpc(ctx, { ...ctx.db.world_npc.id.find(id)!, x: position.x, y: position.y, chunkX: position.chunkX, chunkY: position.chunkY, rider: ctx.sender });
});
/** Copies of the animals of the island, spread evenly over a square of a space, with their homes there. */
export const trialFill = spacetimedb.reducer({ spaceId: t.u16(), first: t.u32(), count: t.u32(), size: t.u16() }, (ctx, { spaceId, first, count, size }) => {
  const kinds = [...ctx.db.world_npc.by_chunk.filter(0)].flatMap(npc => { const profile = ctx.db.world_wildlife_profile.npcId.find(npc.id); return profile === null || npc.id < BigInt(WILDLIFE_FIRST_NPC_ID) ? [] : [{ npc, profile }]; });
  const across = Math.ceil(Math.sqrt(count));
  for (let n = 0; n < count; n += 1) {
    const { npc, profile } = kinds[n % kinds.length]!, id = 1_000_000_000_000n + BigInt(first + n), x = Math.floor((n % across + .5) * size / across) * TILE_SIZE_FIXED, y = Math.floor((Math.floor(n / across) + .5) * size / across) * TILE_SIZE_FIXED;
    ctx.db.world_npc.insert({ ...npc, id, spaceId, x, y, homeX: x, homeY: y, chunkX: chunkAt(x), chunkY: chunkAt(y) });
    ctx.db.world_wildlife_profile.insert({ ...profile, npcId: id });
  }
});
TS
(cd "$work/packages/world" && spacetime generate --lang typescript --out-dir ../world-bindings/src --module-path . --yes) >"$state/generate.log" 2>&1 || { tail -40 "$state/generate.log"; exit 1; }
spacetime publish "$database" --no-config --server "$host" --module-path "$work/packages/world" --delete-data=never --yes=remote,migrate,break-clients >"$state/publish.log" 2>&1 || { tail -40 "$state/publish.log"; exit 1; }
target; again=; trap "again=1" USR1
echo "land world ready: $host"
while kill -0 "${pids[@]}" 2>/dev/null; do
  if [[ -n $again ]]; then again=; kill "${pids[0]}"; wait "${pids[0]}" 2>/dev/null || true; rm -f "$state/target.json"; host_up; target; fi
  sleep 0.5 & wait $! || true
done

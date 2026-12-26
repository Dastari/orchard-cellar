#!/usr/bin/env bash
# The real client on a land in a private world (scripts/travel-world.sh): a copy of this checkout whose content has one more space, `space:northern_lands`.
#   bash scripts/large-lands/look.sh make <folder of the land>   the copy; land.json of the folder says how the space is
#   bash scripts/large-lands/look.sh up|module|client|down       as travel-world.sh, in the copy
#   LAND_FOLDER=<folder> bash scripts/large-lands/look.sh play land-publish   puts the land up · land-look: pictures, LAND_PLACES="name,x,y[,facing] …" LAND_HOURS="12 19"
# LAND_LOOK_DIR is the copy (never the checkout), LAND_ART a folder with the built art when this checkout has none. Never the production host.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); copy=${LAND_LOOK_DIR:?an own directory for the copy}; [[ $copy == /* && $copy != "$root"* ]] || { echo "the copy lies elsewhere" >&2; exit 64; }
export TRAVEL_WORLD_DIR=${TRAVEL_WORLD_DIR:-/tmp/orchard-travel-land} TRAVEL_WORLD_PORT=${TRAVEL_WORLD_PORT:-39251} TRAVEL_CLIENT_PORT=${TRAVEL_CLIENT_PORT:-39252}
if [[ ${1:-} == make ]]; then
  land=${2:?folder of the land}; mkdir -p "$copy"
  rsync -a --delete --exclude /.git --exclude /output --exclude /packages/assets/generated --exclude '/packages/*/dist' --exclude /node_modules/.vite "$root/" "$copy/"
  art=${LAND_ART:-$root/packages/assets/generated}; [[ -f $art/atlas.packs.json ]] || { echo "no built art: npm run assets:build, or LAND_ART" >&2; exit 69; }
  rsync -a "$art/" "$copy/packages/assets/generated/"
  (cd "$copy" && npm run -s ui:assets -w @orchard/tools)
  node -e '
    const fs = require("fs"), [file, from] = process.argv.slice(1), spaces = JSON.parse(fs.readFileSync(file)).filter(({ id }) => id !== "space:northern_lands"), { width, height, knockoutPlaces, seaJoin, name, npcs, places } = JSON.parse(fs.readFileSync(from));
    spaces.push({ id: "space:northern_lands", kind: "space", schemaVersion: 1, spaceId: 1, name: name ?? "The Northern Lands", sizeTiles: Math.max(width, height), generator: "land", environment: "outdoor", ambient: "clock", weather: true, audioBed: spaces.find(s => s.spaceId === 0).audioBed, seaJoin, knockoutPlaces });
    for (const [kind, rows] of Object.entries({ npcs, places })) if (rows) {
      const path = file.replace(/spaces.json$/, kind + ".json");
      const all = JSON.parse(fs.readFileSync(path)).concat(rows);
      if (new Set(all.map(row => row.id)).size !== all.length) throw new Error("duplicate " + kind);
      fs.writeFileSync(path, JSON.stringify(all.sort((a,b) => a.id < b.id ? -1 : 1)));
    }
    fs.writeFileSync(file, JSON.stringify(spaces.sort((a, b) => a.id < b.id ? -1 : 1)));' "$copy/packages/assets/content/spaces.json" "$land/land.json"
  if [[ ${LAND_CROSSING:-0} == 1 ]]; then node --import tsx scripts/release-map/northern-packet.ts apply; fi
else cd "$copy"; exec bash scripts/travel-world.sh "$@"; fi

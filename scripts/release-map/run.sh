#!/usr/bin/env bash
# The map of a release from start to finish: every step of steps.ts as ONE map revision, then all painted ground, cliffs and sea.
# A stopped run goes on where it was: give the same words again. <folder>/times.tsv keeps how long each part took.
#
#   run.sh <folder> rehearse <live-state.json> <rows.json>   offline, from kept files: map, ways of the residents, pictures, chunks, <folder>/world
#   run.sh <folder> dry                                      against a world, writes nothing there: map from today's rows, all checks, its pictures
#   run.sh <folder> live                                     the same, and publishes: map, chunks, pictures, and looks again
#   run.sh <folder> undo                                     the map from before, with its pictures
#   run.sh <folder> check                                    chunks served as published, no square without its picture
#
# For dry, live, undo and check: RELEASE_MAP_HOST, RELEASE_MAP_DATABASE, RELEASE_MAP_ORIGIN, ORCHARD_WORLD_CHUNK_DIR, WORLD_CHUNKS_TOKEN_FILE and
# WORLD_CHUNKS_TOKEN_LABEL. With WORLD_REJOIN_TOKENS_FILE the token is refreshed before each part. Run it from the checkout of the release, with its art
# built, after its world module, content and chunks are live. <folder>/pictures may come from the rehearsal: then only what changed is painted.
# RELEASE_MAP_LEAVE_OUT=step,step leaves steps out. RELEASE_MAP_HEAVY=<command> goes before the long parts. RELEASE_MAP_SHARES and RELEASE_MAP_JOBS: painters.
set -euo pipefail
umask 077
[[ $# -ge 2 ]] || { sed -n 2,12p "$0"; exit 64; }
cd "$(dirname "$0")/../.."; mkdir -p "$1"; F=$(cd "$1" && pwd); mode=$2; P=$F/pictures
read -ra H <<<"${RELEASE_MAP_HEAVY:-}"
test -f packages/assets/generated/atlas.packs.json || { echo "build the art first: npm run assets:build" >&2; exit 69; }
commit=$(git rev-parse HEAD)
# A part runs where bash does not stop at a fault by itself: every line in it that may fail says so.
part() { # part <name> <command...>: says how long it took
  local name=$1 from=$SECONDS; shift; echo "== $name"; local rc=0; "$@" || rc=$?
  printf '%s\t%s\t%s\t%s s\texit %s\n' "$(date -u +%FT%TZ)" "$mode" "$name" $((SECONDS - from)) $rc >>"$F/times.tsv"; echo "== $name: $((SECONDS - from)) s, exit $rc"; return $rc; }
once() { # once <mark> <name> <command...>: not again after it went well for the same files
  local mark=$F/done-$1; shift; if [[ -f $mark && $(cat "$mark") == "$key" ]]; then echo "== $1: done before"; return 0; fi; part "$@" || return; echo "$key" >"$mark"; }
ts() { npx tsx "$@"; }
paint() { ts scripts/release-map/paint.ts --map "$1" --content-rows "$2" --out "$P" --shares "${RELEASE_MAP_SHARES:-2}" --jobs "${RELEASE_MAP_JOBS:-3}"; }

if [[ $mode == rehearse ]]; then
  state=$(realpath "${3:?live-state.json}") rows=$(realpath "${4:?rows.json}"); R=$F/run
  key="$commit $(git diff HEAD | sha256sum | cut -c1-16) $(cat "$state" "$rows" packages/assets/generated/atlas.packs.json | sha256sum | cut -c1-16) ${RELEASE_MAP_LEAVE_OUT:-}"
  once start "start" "${H[@]}" npx tsx scripts/release-map/start.ts "$R" --state "$state" --rows "$rows"
  once map "map steps" "${H[@]}" npx tsx scripts/release-map/make.ts "$R" --rows "$R/rows.json" --walkers-later
  # Both read the finished map and nothing of each other.
  once ways "ways of the residents" "${H[@]}" npx tsx scripts/resident-ways.ts "$R/candidate-map.json" & ways=$!
  once paint "pictures" paint "$R/candidate-map.json" "$R/content-rows.json" || { kill $ways 2>/dev/null; exit 1; }
  wait $ways
  once world "chunks and the private world" "${H[@]}" npx tsx scripts/release-map/world.ts "$R" --pictures "$P" --out "$F/world"
  cat "$F/world/world.json"; column -t -s $'\t' "$F/times.tsv" | tail -n 8; exit 0
fi

: "${RELEASE_MAP_HOST:?}" "${RELEASE_MAP_DATABASE:?}" "${RELEASE_MAP_ORIGIN:?}" "${ORCHARD_WORLD_CHUNK_DIR:?}" "${WORLD_CHUNKS_TOKEN_FILE:?}"
W=(--host "$RELEASE_MAP_HOST" --database "$RELEASE_MAP_DATABASE") T=("${W[@]}" --origin "$RELEASE_MAP_ORIGIN")
fresh() { [[ -z ${WORLD_REJOIN_TOKENS_FILE:-} ]] || WORLD_REJOIN_REQUIRE_REFRESH=1 npm run -s world:rejoin-smoke -- refresh | tail -n 1 | cut -c1-200; }
# Making the map takes longer than a key lives, and it reads the rows of the world again in between. So the key is kept fresh beside it. The refresh is
# locked and is never broken off: it hands out a new sign-in each time, and the old one is worth nothing then.
beside() { # beside <command...>: runs it with a fresh key all the while
  if [[ -z ${WORLD_REJOIN_TOKENS_FILE:-} ]]; then "$@"; return; fi
  local on; on=$(mktemp "$F/.fresh.XXXXXX") || return
  ( s=0; while [[ -e $on ]]; do sleep 1; s=$((s + 1)); if ((s >= ${RELEASE_MAP_FRESH_SECONDS:-240})); then s=0; fresh || echo "the key was not refreshed" >&2; fi; done ) & local keeper=$! rc=0
  "$@" || rc=$?; rm -f "$on"; wait $keeper || true; return $rc; }
publish() { fresh || return; beside "${H[@]}" npx tsx scripts/willowharbour-village/publish.ts "$F/day" --change release-map "${W[@]}" --token-file "$WORLD_CHUNKS_TOKEN_FILE" ${WORLD_CHUNKS_TOKEN_LABEL:+--token-label "$WORLD_CHUNKS_TOKEN_LABEL"} --tries 20 "$@"; }
chunks() { local command=$1; shift; fresh || return; ts scripts/world-chunks-publish.ts "$command" "${T[@]}" "$@"; }
# The tool writes no report over an old one. A second pass, such as the pictures of `undo` after `live`, keeps the earlier one beside it.
aside() { local report; for report in "$@"; do [[ ! -e $report ]] || mv "$report" "${report%.json}-$(date -u -r "$report" +%Y%m%dT%H%M%S)-$$.json" || return; done; }
install() { chunks install --chunk-dir "$ORCHARD_WORLD_CHUNK_DIR"; }
rowsOf() { node -e 'const f=require("fs"),s=JSON.parse(f.readFileSync(process.argv[1]));f.writeFileSync(process.argv[2],JSON.stringify(s.contentRows),{mode:0o600})' "$F/day/live-state.json" "$F/day/content-rows.json"; }
pictures() { # what the map of the world asks for and the folder lacks, then all of it on the map
  fresh || return; "${H[@]}" npx tsx scripts/ground-pictures/paint.ts "${T[@]}" --out "$P" --cliffs --sea --jobs "${RELEASE_MAP_JOBS:-3}" || return
  aside "$F/pictures-plan.json" "$F/pictures-publish.json" || return
  chunks plan --chunk-dir "$ORCHARD_WORLD_CHUNK_DIR" --ground-pictures "$P" --report "$F/pictures-plan.json" || return
  node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1])).pictures;console.log(JSON.stringify({squares:r.squares,older:r.older,files:r.files,bytes:r.bytes,stale:r.stale.length}));process.exit(r.stale.length===0?0:4)' "$F/pictures-plan.json" || { echo "some squares have no picture: not published" >&2; return 4; }
  WORLD_CHUNKS_PUBLISH_CONFIRM=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).confirmation' "$F/pictures-plan.json") chunks publish --chunk-dir "$ORCHARD_WORLD_CHUNK_DIR" --ground-pictures "$P" --report "$F/pictures-publish.json"; }
look() { aside "$F/check.json" || return; chunks check --report "$F/check.json" || return; fresh || return; "${H[@]}" npx tsx scripts/ground-pictures/paint.ts "${T[@]}" --out "$P" --cliffs --sea --list | tail -n 1; }
ready() { part "map, dry" publish --dry-run; rowsOf; part "pictures, ahead" paint "$F/day/candidate-map.json" "$F/day/content-rows.json"; }
case $mode in
  dry) ready ;;
  live)
    if [[ ! -f $F/day/published.json ]]; then ready; part "map" publish; fi
    # From here the cliffs and trees of the new map are walls without a picture: go on at once.
    part "install" install; part "pictures" pictures; part "look again" look ;;
  undo) # Broken off after the map: go on with the ground of it.
    if [[ ! -f $F/day/undone.json ]]; then part "map back" publish --undo; fi
    part "install" install; part "pictures" pictures; part "look again" look ;;
  check) part "look again" look ;;
  *) sed -n 2,12p "$0"; exit 64 ;;
esac
column -t -s $'\t' "$F/times.tsv" | tail -n 8

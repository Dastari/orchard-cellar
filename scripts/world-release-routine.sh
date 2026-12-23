#!/usr/bin/env bash
set -euo pipefail
umask 077

# Run only after the owner gives Go for this specific release in conversation.
# The owner manages Proxmox recovery snapshots. This lane makes no stored-data
# migration: any full private schema difference must use world-release.sh.
repository=/home/toby/projects/orchard-cellar
database=orchard-cellar-world
canonical_host=http://127.0.0.1:3000
[[ $# -eq 0 && "$(pwd -P)" = "$repository" ]] || exit 64
[[ "${SPACETIMEDB_SERVER:-local}" = local
  && "${SPACETIMEDB_DATABASE:-$database}" = "$database"
  && "${SPACETIMEDB_HOST:-$canonical_host}" = "$canonical_host" ]] || {
  printf 'Routine release requires the canonical existing production target.\n' >&2; exit 64;
}
evidence=${WORLD_ROUTINE_RELEASE_DIRECTORY:-}
content_candidate=${WORLD_RELEASE_CONTENT_CANDIDATE:-}
content_candidate_sha256=${WORLD_RELEASE_CONTENT_CANDIDATE_SHA256:-}
content_owner_label=${WORLD_RELEASE_CONTENT_OWNER_LABEL:-}
token_file=${WORLD_REJOIN_TOKENS_FILE:-}
studio_mode=${WORLD_RELEASE_STUDIO_MODE:-build}
[[ "$studio_mode" = build || "$studio_mode" = preserve-current ]] || {
  printf 'WORLD_RELEASE_STUDIO_MODE must be build or preserve-current.\n' >&2; exit 64;
}
# Static-world chunk heads (S5b). Off by default; the coordinator turns it on deliberately.
chunks_mode=${WORLD_RELEASE_CHUNKS:-off}
chunk_dir=
case "$chunks_mode" in
  off | check) ;;
  publish)
    # Install only where the frontend actually serves /world/ from.
    chunk_dir=$(systemctl show orchard-frontend.service --property=Environment --value | tr ' ' '\n' \
      | sed -n 's/^ORCHARD_WORLD_CHUNK_DIR=//p')
    [[ "$chunk_dir" = /* ]] || {
      printf 'WORLD_RELEASE_CHUNKS=publish needs ORCHARD_WORLD_CHUNK_DIR on orchard-frontend.service.\n' >&2; exit 64;
    } ;;
  *) printf 'WORLD_RELEASE_CHUNKS must be off, check or publish.\n' >&2; exit 64 ;;
esac
[[ "$evidence" = /* && ! -e "$evidence" && ! -L "$evidence"
  && "$content_candidate" = /* && -f "$content_candidate" && ! -L "$content_candidate"
  && "$content_candidate_sha256" =~ ^[a-f0-9]{64}$
  && "$content_owner_label" =~ ^[A-Za-z0-9._-]+$
  && "$token_file" = /* && -f "$token_file" && ! -L "$token_file" ]] || {
  printf 'Set a new WORLD_ROUTINE_RELEASE_DIRECTORY and the existing reviewed content candidate/owner/token inputs.\n' >&2; exit 64;
}
[[ "${WORLD_RELEASE_CONTENT_CONFIRM:-}" = "publish:$content_candidate_sha256:$database"
  && "$(stat -c '%a' "$token_file")" = 600 ]] || exit 77
export WORLD_REJOIN_REQUIRE_REFRESH=1 SPACETIMEDB_HOST="$canonical_host" SPACETIMEDB_DATABASE="$database"
helper=(node --import tsx scripts/world-release-routine.ts)
# Client chunk runtime (static world S5c, G3/G6): WORLD_RELEASE_CLIENT_CHUNK_RUNTIME=off|shadow|on,
# WORLD_RELEASE_CLIENT_CHUNK_ACTIVATION=<committed id> for on, and WORLD_RELEASE_CLIENT_CHUNK_ROLLBACK=1
# to build off/shadow once CHUNK_RUNTIME_ACTIVATION_RELEASE is committed. The raw
# VITE_CHUNK_RUNTIME_MODE / ORCHARD_CHUNK_RUNTIME_ACTIVATION_RELEASE are refused here and set only
# on the client build line, so tests and the Studio build never see them.
client_chunk_plan=$("${helper[@]}" client-chunk-plan) || {
  printf 'Client chunk runtime plan refused (see the error above and "Client chunk runtime in the routine lane" in PUBLISHING.md).\n' >&2; exit 64;
}
client_chunk_mode=$(jq -r '.mode' <<<"$client_chunk_plan")
client_chunk_activation=$(jq -r '.activationRelease // ""' <<<"$client_chunk_plan")
client_chunk_build_env=(VITE_CHUNK_RUNTIME_MODE="$client_chunk_mode")
[[ -z "$client_chunk_activation" ]] || client_chunk_build_env+=(ORCHARD_CHUNK_RUNTIME_ACTIVATION_RELEASE="$client_chunk_activation")
install -d -m 0700 "$evidence" "$evidence/rollback" "$evidence/staged/packages/client" "$evidence/staged/packages/studio"
printf '%s\n' "$client_chunk_plan" > "$evidence/client-chunk-runtime.json"
exec 9>"$repository/.git/orchard-release.lock"
flock -n 9 || { printf 'Another guarded release is running.\n' >&2; exit 75; }
printf 'candidate\n' > "$evidence/status"
published=false
traffic_stopped=false
complete=false
on_exit() {
  status=$?
  if [[ "$complete" != true && "$traffic_stopped" = true ]]; then
    sudo systemctl stop orchard-frontend.service orchard-studio.service || true
    if [[ "$published" = true ]]; then
      printf 'Release failed after publication began; web traffic remains stopped. Inspect %s. No automatic authority rollback.\n' "$evidence" >&2
      printf 'publication-started-review-required\n' > "$evidence/status"
    else
      printf 'failed-before-publication-recovery-required\n' > "$evidence/status"
      for app in client studio; do
        if [[ -d "$evidence/rollback/$app-dist" ]]; then
          if [[ -e "$repository/packages/$app/dist" ]]; then
            mv -T "$repository/packages/$app/dist" "$evidence/failed-$app-dist" || return "$status"
          fi
          cp -aT "$evidence/rollback/$app-dist" "$repository/packages/$app/dist" || return "$status"
          "${helper[@]}" manifest "$repository/packages/$app/dist" > "$evidence/$app-restored.sha256" || return "$status"
          cmp "$evidence/$app-static-before.sha256" "$evidence/$app-restored.sha256" || return "$status"
        fi
      done
      sudo systemctl start orchard-frontend.service orchard-studio.service || return "$status"
      systemctl is-active --quiet orchard-frontend.service || return "$status"
      systemctl is-active --quiet orchard-studio.service || return "$status"
      for attempt in $(seq 1 30); do
        if CLIENT_VALIDATE_ORIGIN=https://orchard.dastari.net ops/orchard-runtime/bin/validate-client-static.sh >/dev/null 2>&1 \
          && STUDIO_VALIDATE_ORIGIN=https://cellar.dastari.net ops/orchard-runtime/bin/validate-studio-static.sh >/dev/null 2>&1; then break; fi
        [[ "$attempt" -lt 30 ]] || return "$status"
        sleep 1
      done
      printf 'failed-before-publication-original-static-restored\n' > "$evidence/status"
    fi
  fi
  return "$status"
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

npm run world:rejoin-smoke -- refresh
npm run world:content-head -- verify "$content_candidate" "$content_candidate_sha256" "$content_owner_label"
npm run world:content-head -- assert-current "$content_candidate" "$content_candidate_sha256" "$content_owner_label"
systemctl is-active --quiet orchard-world.service
systemctl is-active --quiet orchard-frontend.service
systemctl is-active --quiet orchard-studio.service
"${helper[@]}" live-program "$evidence/rollback/world.js" > "$evidence/live-program-before.json"
for app in client studio; do
  "${helper[@]}" manifest "packages/$app/dist" > "$evidence/$app-static-before.sha256"
  cp -a "packages/$app/dist" "$evidence/rollback/$app-dist"
  "${helper[@]}" manifest "$evidence/rollback/$app-dist" > "$evidence/$app-rollback.sha256"
  cmp "$evidence/$app-static-before.sha256" "$evidence/$app-rollback.sha256"
done
assert_original_static() {
  for app in client studio; do
    "${helper[@]}" manifest "packages/$app/dist" > "$evidence/$app-static-current.sha256"
    cmp "$evidence/$app-static-before.sha256" "$evidence/$app-static-current.sha256"
  done
}
for unit in orchard-world orchard-frontend orchard-studio; do
  systemctl cat "$unit.service" > "$evidence/rollback/$unit.service"
done
"${helper[@]}" manifest "$evidence/rollback" > "$evidence/rollback.sha256"

# Pin before tests, including presentation source and generated bindings. No
# git checkout/stash is involved; every concurrent source edit fails the pin.
scripts/world-module-source-manifest.sh create "$evidence/world-source.sha256" "$repository"
source_manifest() {
  for tree in packages scripts ops/orchard-runtime; do
    printf 'TREE %s\n' "$tree"
    "${helper[@]}" manifest "$tree" source
  done
}
source_manifest > "$evidence/repository-source.sha256"
assert_source() {
  scripts/world-module-source-manifest.sh verify "$evidence/world-source.sha256" "$repository" >/dev/null
  source_manifest > "$evidence/current-source.sha256"
  cmp "$evidence/repository-source.sha256" "$evidence/current-source.sha256"
}
npm run lifecycle:integrity
node --import tsx scripts/legacy-cooking-release-gate.ts "$repository"
npm run typecheck
npm run world:release:typecheck
# The repository gate never sees the lane's own client chunk inputs; tests that exercise the lanes set them explicitly.
env -u WORLD_RELEASE_CLIENT_CHUNK_RUNTIME -u WORLD_RELEASE_CLIENT_CHUNK_ACTIVATION -u WORLD_RELEASE_CLIENT_CHUNK_ROLLBACK npm run test:release
npm run lint
npm run content:validate
npm run build --workspace @orchard/world
cp packages/world/dist/bundle.js "$evidence/candidate-world.js"
candidate_program_hash=$("${helper[@]}" keccak "$evidence/candidate-world.js")
printf '%s\n' "$candidate_program_hash" > "$evidence/candidate-program.keccak256"

# Extract both complete schemas from the actual immutable module bytes. This
# includes private escrow/receipt/container rows and rejects even additive DDL.
spacetime generate --lang typescript --include-private --js-path "$evidence/rollback/world.js" \
  --out-dir "$evidence/schema-before" --no-config --yes
spacetime generate --lang typescript --include-private --js-path "$evidence/candidate-world.js" \
  --out-dir "$evidence/schema-candidate" --no-config --yes
"${helper[@]}" same-schema "$evidence/schema-before" "$evidence/schema-candidate"
# Visibility is reflected by membership in the public binding surface, so pin
# that surface too; include-private alone intentionally includes both classes.
spacetime generate --lang typescript --js-path "$evidence/rollback/world.js" \
  --out-dir "$evidence/public-bindings-before" --no-config --yes
spacetime generate --lang typescript --js-path "$evidence/candidate-world.js" \
  --out-dir "$evidence/public-bindings" --no-config --yes
"${helper[@]}" same-schema "$evidence/public-bindings-before" "$evidence/public-bindings"
"${helper[@]}" same-schema "$evidence/public-bindings" packages/world-bindings/src
env "${client_chunk_build_env[@]}" npm run build --workspace @orchard/client -- --mode client-production --outDir "$evidence/staged/packages/client/dist"
cp "$evidence/staged/packages/client/dist/chunk-runtime-audit.json" "$evidence/client-chunk-runtime-audit.json"
"${helper[@]}" client-chunk-audit "$evidence/client-chunk-runtime-audit.json" "$evidence/client-chunk-runtime.json" || {
  printf 'Client chunk runtime audit check failed (staged): the build is not the planned %s client. Evidence: %s\n' "$client_chunk_mode" "$evidence" >&2
  exit 65
}
if [[ "$studio_mode" = preserve-current ]]; then
  # Same-schema publication retains the independently reviewed, installed UI.
  # Keep the source UI-kit guard and every static, source, CAS and parity gate.
  node packages/studio/scripts/verify-ui-kit.mjs
  "${helper[@]}" preserve-studio "$evidence/rollback/studio-dist" \
    "$evidence/staged/packages/studio/dist" "$evidence/studio-static-before.sha256"
else
  bash scripts/build-reviewed-studio.sh "$evidence/reviewed-studio-source" "$evidence/staged/packages/studio/dist"
fi
printf '%s\n' "$studio_mode" > "$evidence/studio-mode"
"${helper[@]}" static "$evidence/staged/packages/client/dist"
"${helper[@]}" static "$evidence/staged/packages/studio/dist"
(cd "$evidence/staged" && ORCHARD_REQUIRE_GENERATOR_FREE=1 "$repository/node_modules/.bin/tsx" "$repository/scripts/check-client-build-chunks.ts")
# Keep immutable URLs for already connected browsers loading old lazy chunks.
# Clean candidate chunk checks above run before this collision-checked union.
for app in client studio; do
  "${helper[@]}" retain-assets "$evidence/rollback/$app-dist" "$evidence/staged/packages/$app/dist"
done
"${helper[@]}" manifest "$evidence/staged" > "$evidence/staged.sha256"
assert_source
git diff --check
npm run world:rejoin-smoke -- refresh
"${helper[@]}" live-program > "$evidence/live-program-pre-publish.json"
cmp "$evidence/live-program-before.json" "$evidence/live-program-pre-publish.json"
npm run world:content-head -- assert-current "$content_candidate" "$content_candidate_sha256" "$content_owner_label"
assert_original_static

# Only web services stop. Never stop the authority, migrate chest custody, or
# close another player's frame to make this same-schema code update pass.
traffic_stopped=true
sudo systemctl stop orchard-frontend.service orchard-studio.service
npm run world:rejoin-smoke -- capture "$evidence/rejoin-before.json"
"${helper[@]}" expected-snapshot "$evidence/rejoin-before.json" "$content_candidate" "$evidence/rejoin-expected.json"
assert_source
"${helper[@]}" live-program > "$evidence/live-program-final-cas.json"
cmp "$evidence/live-program-before.json" "$evidence/live-program-final-cas.json"
npm run world:content-head -- assert-current "$content_candidate" "$content_candidate_sha256" "$content_owner_label"
"${helper[@]}" manifest "$evidence/rollback" > "$evidence/rollback-recheck.sha256"
cmp "$evidence/rollback.sha256" "$evidence/rollback-recheck.sha256"
[[ "$("${helper[@]}" keccak "$evidence/candidate-world.js")" = "$candidate_program_hash" ]]
assert_original_static
published=true
spacetime publish "$database" --server "$canonical_host" --js-path "$evidence/candidate-world.js" \
  --delete-data=never --yes=remote,migrate --no-config
"${helper[@]}" live-program > "$evidence/live-program-after.json"
node --input-type=module - "$evidence/live-program-before.json" "$evidence/live-program-after.json" "$candidate_program_hash" <<'JS'
import fs from 'node:fs';
const [beforePath,afterPath,hash]=process.argv.slice(2);
const before=JSON.parse(fs.readFileSync(beforePath));const after=JSON.parse(fs.readFileSync(afterPath));
if(before.identity!==after.identity||after.programHash!==hash)throw Error('routine_published_program_mismatch');
JS
assert_source
CONTENT_HEAD_RELEASE_CONFIRM="$WORLD_RELEASE_CONTENT_CONFIRM" \
  npm run world:content-head -- apply "$content_candidate" "$content_candidate_sha256" "$content_owner_label"
npm run world:rejoin-smoke -- verify "$evidence/rejoin-expected.json" "$evidence/rejoin-after.json"
"${helper[@]}" manifest "$evidence/staged" > "$evidence/staged-recheck.sha256"
cmp "$evidence/staged.sha256" "$evidence/staged-recheck.sha256"
assert_original_static
for app in client studio; do
  mv "packages/$app/dist" "$evidence/original-$app-dist"
  mv "$evidence/staged/packages/$app/dist" "packages/$app/dist"
done
CLIENT_STATIC_DRY_RUN=true CLIENT_STATIC_UNIT="$(systemctl show orchard-frontend.service --property=FragmentPath --value)" \
  ops/orchard-runtime/bin/validate-client-static.sh
STUDIO_STATIC_DRY_RUN=true STUDIO_STATIC_UNIT="$(systemctl show orchard-studio.service --property=FragmentPath --value)" \
  ops/orchard-runtime/bin/validate-studio-static.sh
sudo systemctl start orchard-frontend.service orchard-studio.service
for attempt in $(seq 1 30); do
  if CLIENT_VALIDATE_ORIGIN=https://orchard.dastari.net ops/orchard-runtime/bin/validate-client-static.sh >/dev/null 2>&1 \
    && STUDIO_VALIDATE_ORIGIN=https://cellar.dastari.net ops/orchard-runtime/bin/validate-studio-static.sh >/dev/null 2>&1; then break; fi
  [[ "$attempt" -lt 30 ]] || exit 1
  sleep 1
done
for app in client studio; do
  origin=https://orchard.dastari.net
  [[ "$app" != studio ]] || origin=https://cellar.dastari.net
  curl --max-time 20 -fsS "$origin/" -o "$evidence/$app-served.html"
  cmp "packages/$app/dist/index.html" "$evidence/$app-served.html"
  "${helper[@]}" static "$repository/packages/$app/dist" "$origin"
done
# The served client carries the planned chunk runtime (mode and activation release).
# The fetch retries a transient error (the lane has already published; a failure here leaves
# traffic stopped), but the comparison and the audit stay strict.
client_chunk_audit_failed() {
  printf 'Client chunk runtime audit check failed (%s): the served client is not the planned %s build. Evidence: %s\n' \
    "$1" "$client_chunk_mode" "$evidence" >&2
  exit 65
}
curl --max-time 20 --retry 5 --retry-all-errors --retry-delay 2 -fsS -H 'Cache-Control: no-cache' \
  "https://orchard.dastari.net/chunk-runtime-audit.json" -o "$evidence/client-chunk-runtime-audit-served.json" \
  || client_chunk_audit_failed served-fetch
cmp "$evidence/client-chunk-runtime-audit.json" "$evidence/client-chunk-runtime-audit-served.json" \
  || client_chunk_audit_failed served-differs-from-staged
"${helper[@]}" client-chunk-audit "$evidence/client-chunk-runtime-audit-served.json" "$evidence/client-chunk-runtime.json" \
  || client_chunk_audit_failed served
complete=true
traffic_stopped=false
# After the content CAS and with the new build served: the chunk heads must describe
# the live map, content and assets. Stale heads fail the release check but never lock
# players out (the client falls back), so the deployment itself stays in place. The
# pending status keeps an interrupted chunk step honest.
if [[ "$chunks_mode" != off ]]; then
  printf 'deployed-chunk-publish-pending\n' > "$evidence/status"
  if ! WORLD_RELEASE_CHUNKS="$chunks_mode" WORLD_CHUNKS_HOST="$canonical_host" WORLD_CHUNKS_DATABASE="$database" \
    WORLD_CHUNKS_ORIGIN=https://orchard.dastari.net WORLD_CHUNKS_TOKEN_FILE="$token_file" \
    WORLD_CHUNKS_TOKEN_LABEL="$content_owner_label" WORLD_CHUNKS_REFRESH=rejoin ORCHARD_WORLD_CHUNK_DIR="$chunk_dir" \
    bash scripts/world-release-chunks.sh "$evidence/chunks"; then
    printf 'deployed-chunk-heads-stale\n' > "$evidence/status"
    printf 'Release deployed, but the chunk step did not finish (stale heads, a publication awaiting its confirmation, or an error); players are unaffected. Inspect %s/chunks (publish.json has the confirmation) and see "Publishing chunk heads (S5b)" in ops/orchard-runtime/README.md.\n' "$evidence" >&2
    exit 1
  fi
fi
printf 'deployed\n' > "$evidence/status"
printf 'Routine same-schema release completed; verified code rollback and durable-state parity evidence: %s\n' "$evidence"

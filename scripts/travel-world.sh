#!/usr/bin/env bash
set -euo pipefail
umask 077

# A disposable world for looking at the travel magic with real clients.
#
#   bash scripts/travel-world.sh up        start an in-memory host, publish the module, build the
#                                          client, serve it and publish the island with its chunks
#   bash scripts/travel-world.sh module    publish the module of this checkout again (data is kept)
#   bash scripts/travel-world.sh client    build the client of this checkout again
#   bash scripts/travel-world.sh play ...  run scripts/travel-connected.ts with the given scenes
#   bash scripts/travel-world.sh down      stop only what `up` started and delete its directory
#
# Everything lives in TRAVEL_WORLD_DIR (an own directory under /tmp by default). The host listens on
# loopback only, never on port 3000, with production sign-in switched off in a COPY of the module and
# a fresh local identity as the owner. Needs `npm run assets:build` and a cached playwright-core.
# TRAVEL_WORLD_PORT (3481) and TRAVEL_CLIENT_PORT (4481) choose the ports.
# TRAVEL_MAP names a map document (JSON) to use in place of the made-up island, TRAVEL_GROUND_PICTURES the folder where its ground was painted. TRAVEL_SHIP_STEERING=false: ships with the old keys.

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work_dir="${TRAVEL_WORLD_DIR:-/tmp/orchard-travel-world}"
world_port="${TRAVEL_WORLD_PORT:-3481}"
client_port="${TRAVEL_CLIENT_PORT:-4481}"
host="http://127.0.0.1:${world_port}"
database="orchard-chunk-soak-travel"
playwright_module="${S4G_PLAYWRIGHT_MODULE:-$(ls -d "${HOME}"/.npm/_npx/*/node_modules/playwright-core 2>/dev/null | head -1 || true)}"
[[ "${work_dir}" == /tmp/*orchard-travel* ]] || { echo "travel_world_dir_must_be_an_own_tmp_directory" >&2; exit 64; }
for port in "${world_port}" "${client_port}"; do
  [[ "${port}" =~ ^[0-9]+$ ]] && (( port > 3000 && port < 65536 && port != 5173 )) || { echo "travel_port_invalid: ${port}" >&2; exit 64; }
done

# Stops a process only if its command line still names this directory.
stop_own() {
  local file="${work_dir}/$1.pid" pid
  [[ -f "${file}" ]] || return 0
  pid="$(cat "${file}")"
  if [[ "${pid}" =~ ^[0-9]+$ ]] && tr '\0' ' ' <"/proc/${pid}/cmdline" 2>/dev/null | grep -Fq -- "$2"; then
    kill "${pid}" 2>/dev/null || true
    for _ in $(seq 1 50); do kill -0 "${pid}" 2>/dev/null || break; sleep 0.1; done
  fi
  rm -f "${file}"
}

publish_module() {
  local module="${work_dir}/packages/world" owner
  owner="$(cat "${work_dir}/owner-identity")"
  mkdir -p "${work_dir}/packages"
  rm -rf "${module}"
  cp -a "${repo_root}/packages/world" "${module}"
  rm -rf "${module}/node_modules"
  ln -s "${repo_root}/packages/world/node_modules" "${module}/node_modules"
  for package_dir in "${repo_root}"/packages/*; do
    [[ "${package_dir##*/}" == world ]] || ln -sfn "${package_dir}" "${work_dir}/packages/${package_dir##*/}"
  done
  ln -sfn "${repo_root}/node_modules" "${work_dir}/node_modules"
  find "${module}/src" -type f -name '*.test.ts' -delete
  local auth="${module}/src/auth-policy.ts" index="${module}/src/index.ts"
  [[ "$(grep -c "^export const OIDC_CLIENT_IDS: readonly string\[\] = \[" "${auth}")" == 1 \
    && "$(grep -c "^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$" "${auth}")" == 1 \
    && "$(grep -c "^  if (productionAuthEnabled()$" "${index}")" == 1 ]] || { echo "travel_auth_seam_unexpected" >&2; exit 1; }
  sed -i "s/^export const OIDC_CLIENT_IDS: .*/export const OIDC_CLIENT_IDS: readonly string[] = [];/
    s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['${owner}',/" "${auth}"
  sed -i "s/^  if (productionAuthEnabled()$/  if (true/" "${index}"
  # Levers for the scenes, in the copy only: goods, magic levels and rests without playing for them.
  cat "${repo_root}/scripts/travel-world-levers.txt" >>"${index}"
  spacetime publish "${database}" --no-config --server "${host}" --module-path "${module}" --delete-data=never \
    --yes=remote,migrate,break-clients >"${work_dir}/publish.log" 2>&1 || { tail -40 "${work_dir}/publish.log" >&2; exit 1; }
}

with_client() {
  env -u VITE_SPACETIMEDB_URI -u VITE_OIDC_CLIENT_ID -u ORCHARD_CHUNK_RUNTIME_ACTIVATION_RELEASE \
    S4G_OUT_DIR="${work_dir}/dist" S4G_PREVIEW_PORT="${client_port}" S4G_WORLD_HOST="${host}" S4G_CHUNK_AUTHORITY=on \
    VITE_CHUNK_RUNTIME_MODE=on VITE_SPACETIMEDB_DATABASE="${database}" VITE_ENABLE_LOCAL_PROFILES=true \
    ORCHARD_WORLD_CHUNK_DIR="${work_dir}/world-chunks" "$@"
}
vite=(node "${repo_root}/node_modules/vite/bin/vite.js")
config="${repo_root}/scripts/chunk-runtime-acceptance.vite.config.ts"
build_client() {
  (cd "${repo_root}" && with_client "${vite[@]}" build --config "${config}" --mode chunk-runtime-preview) \
    >"${work_dir}/build.log" 2>&1 || { tail -40 "${work_dir}/build.log" >&2; exit 1; }
}
play() {
  (cd "${repo_root}" && node node_modules/tsx/dist/cli.mjs scripts/travel-connected.ts --host "${host}" --database "${database}" \
    --token-file "${work_dir}/owner-token" --url "http://127.0.0.1:${client_port}" --chunk-dir "${work_dir}/world-chunks" \
    --playwright "${playwright_module}" --out "${TRAVEL_OUT:-${work_dir}/pictures}" "$@")
}

case "${1:-}" in
  up)
    [[ ! -e "${work_dir}" ]] || { echo "travel_world_exists: run down first (${work_dir})" >&2; exit 69; }
    for port in "${world_port}" "${client_port}"; do
      if ss -ltnH "sport = :${port}" | grep -q .; then echo "travel_port_in_use: ${port}" >&2; exit 69; fi
    done
    mkdir -p "${work_dir}"
    nohup spacetime start --listen-addr "127.0.0.1:${world_port}" --data-dir "${work_dir}/data" --in-memory --non-interactive >"${work_dir}/host.log" 2>&1 &
    echo "$!" >"${work_dir}/host.pid"
    for _ in $(seq 1 150); do curl -fsS "${host}/v1/ping" >/dev/null 2>&1 && break; sleep 0.2; done
    curl -fsS -X POST "${host}/v1/identity" >"${work_dir}/identity.json"
    jq -r .identity "${work_dir}/identity.json" >"${work_dir}/owner-identity"
    jq -r .token "${work_dir}/identity.json" >"${work_dir}/owner-token"
    rm -f "${work_dir}/identity.json"
    [[ "$(cat "${work_dir}/owner-identity")" =~ ^[0-9a-f]{64}$ ]] || { echo "travel_identity_unexpected" >&2; exit 1; }
    publish_module & module_job=$!
    build_client & client_job=$!
    wait "${module_job}"; wait "${client_job}"
    (cd "${repo_root}" && with_client nohup "${vite[@]}" preview --config "${config}" --mode chunk-runtime-preview --outDir "${work_dir}/dist" >"${work_dir}/preview.log" 2>&1 & echo "$!" >"${work_dir}/preview.pid")
    for _ in $(seq 1 100); do curl -fsS "http://127.0.0.1:${client_port}/chunk-runtime-audit.json" >/dev/null 2>&1 && break; sleep 0.2; done
    # The server itself, not the shell round it: `down` stops only what names this directory.
    wrapper="$(cat "${work_dir}/preview.pid")"; server="$(pgrep -P "${wrapper}" | head -1 || true)"
    if [[ -n "${server}" ]]; then echo "${server}" >"${work_dir}/preview.pid"; fi
    play setup ;;
  module) publish_module ;;
  client) build_client ;;
  play) shift; play "$@" ;;
  down)
    stop_own preview "${work_dir}/dist"
    stop_own host "${work_dir}/data"
    rm -rf -- "${work_dir}" ;;
  *) sed -n 5,18p "${BASH_SOURCE[0]}"; exit 64 ;;
esac

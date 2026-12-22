#!/usr/bin/env bash
set -euo pipefail

# One workshop, its owner and a visitor, on a DISPOSABLE local world (BUG-139): scripts/workshop-visitors-check.ts
# builds the workshop, plays the visitor and takes the screenshots. The host, the preview and the temporary directory
# are this script's own and go with it. Needs `npm run assets:build` and playwright-core, like
# scripts/run-chunk-runtime-browser-acceptance.sh, whose client build it uses.
#   VISITORS_SHOTS   where the screenshots go (default output/workshop-visitors)
#   VISITORS_HOLD=1  only start everything, print where it is, and stay until stopped

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
shots="${VISITORS_SHOTS:-${root}/output/workshop-visitors}"
bin="${SPACETIME_BIN_DIR:-${HOME}/.local/share/spacetime/bin/current}"
playwright="${S4G_PLAYWRIGHT_MODULE:-$(ls -d "${HOME}"/.npm/_npx/*/node_modules/playwright-core 2>/dev/null | head -1 || true)}"
[[ -f "${playwright}/package.json" ]] || { echo "playwright-core is missing: set S4G_PLAYWRIGHT_MODULE" >&2; exit 64; }
[[ -f "${root}/packages/assets/generated/atlas.packs.json" ]] || { echo "run npm run assets:build first" >&2; exit 64; }
umask 077
work="$(mktemp -d /tmp/orchard-visitors.XXXXXXXX)"
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "${pid}" 2>/dev/null || true; wait "${pid}" 2>/dev/null || true; done
  [[ "${work}" == /tmp/orchard-visitors.* ]] && rm -rf -- "${work}"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
world_port="$(free_port)"; page_port="$(free_port)"
(( world_port > 3000 && page_port > 3000 && page_port != 5173 ))
host="http://127.0.0.1:${world_port}"; database="orchard-visitors-${world_port}"

mkdir -p "${work}/packages" "${work}/evidence" "${work}/home" "${shots}"
cp -a "${root}/packages/world" "${work}/packages/world"
find "${work}/packages/world/src" -name '*.test.ts' -delete
for package in "${root}"/packages/*; do [[ "${package##*/}" == world ]] || ln -s "${package}" "${work}/packages/"; done
ln -s "${root}/node_modules" "${work}/node_modules"

openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out "${work}/private.pem" >/dev/null 2>&1
openssl ec -in "${work}/private.pem" -pubout -out "${work}/public.pem" >/dev/null 2>&1
HOME="${work}/home" "${bin}/spacetimedb-standalone" start --listen-addr "127.0.0.1:${world_port}" --data-dir "${work}/data" \
  --jwt-pub-key-path "${work}/public.pem" --jwt-priv-key-path "${work}/private.pem" --in-memory --non-interactive >"${work}/host.log" 2>&1 &
pids+=("$!")
for _ in $(seq 1 150); do curl --noproxy '*' -fsS "${host}/v1/ping" >/dev/null 2>&1 && break; kill -0 "${pids[0]}" || { tail -20 "${work}/host.log" >&2; exit 1; }; sleep 0.2; done
for who in admin owner visitor; do
  curl --noproxy '*' -fsS -X POST "${host}/v1/identity" >"${work}/${who}.json"
  jq -r .token "${work}/${who}.json" >"${work}/${who}-token"
done
admin="$(jq -r .identity "${work}/admin.json")"
[[ "${admin}" =~ ^[0-9a-f]{64}$ ]]

# Disposable only: no production sign-in, and one identity more to hand out goods.
auth="${work}/packages/world/src/auth-policy.ts"; index="${work}/packages/world/src/index.ts"
grep -Fq "export const OIDC_CLIENT_IDS: readonly string[] = ['orchard-web', 'orchard-studio'];" "${auth}"
[[ "$(grep -c '^  if (productionAuthEnabled()$' "${index}")" == 1 ]]
sed -i "s/export const OIDC_CLIENT_IDS: readonly string\[\] = \['orchard-web', 'orchard-studio'\];/export const OIDC_CLIENT_IDS: readonly string[] = [];/
s/^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['${admin}',/" "${auth}"
sed -i 's/^  if (productionAuthEnabled()$/  if (true/' "${index}"

# Always called in the background, so that its process is the one to stop.
vite() {
  cd "${root}" && exec env -u VITE_SPACETIMEDB_URI -u VITE_OIDC_CLIENT_ID -u ORCHARD_CHUNK_RUNTIME_ACTIVATION_RELEASE \
    S4G_OUT_DIR="${work}/dist" S4G_PREVIEW_PORT="${page_port}" S4G_WORLD_HOST="${host}" S4G_CHUNK_AUTHORITY=on \
    VITE_CHUNK_RUNTIME_MODE=on VITE_SPACETIMEDB_DATABASE="${database}" VITE_ENABLE_LOCAL_PROFILES=true ORCHARD_WORLD_CHUNK_DIR="${work}/chunks" \
    node node_modules/vite/bin/vite.js "$1" --config scripts/chunk-runtime-acceptance.vite.config.ts --mode chunk-runtime-preview
}
vite build >"${work}/build.log" 2>&1 & build=$!
HOME="${work}/home" "${bin}/spacetimedb-cli" login --token "$(cat "${work}/admin-token")" >/dev/null 2>&1
HOME="${work}/home" "${bin}/spacetimedb-cli" publish "${database}" --no-config --server "${host}" --module-path "${work}/packages/world" \
  --delete-data=never --yes=remote,migrate,break-clients >"${work}/publish.log" 2>&1 || { tail -40 "${work}/publish.log" >&2; exit 1; }
wait "${build}" || { tail -40 "${work}/build.log" >&2; exit 1; }
vite preview >"${work}/preview.log" 2>&1 &
pids+=("$!")
for _ in $(seq 1 150); do curl --noproxy '*' -fsS "http://127.0.0.1:${page_port}/index.html" >/dev/null 2>&1 && break; sleep 0.2; done

check=(node "${root}/node_modules/tsx/dist/cli.mjs" "${root}/scripts/workshop-visitors-check.ts" "${host}" "${database}" "http://127.0.0.1:${page_port}" "${work}" "${playwright}" "${shots}")
if [[ -n "${VISITORS_HOLD:-}" ]]; then
  printf '%q ' "${check[@]}" >"${VISITORS_HOLD}"
  echo "held: ${work} ${host}"
  wait "${pids[0]}"
else
  (cd "${root}" && "${check[@]}")
fi

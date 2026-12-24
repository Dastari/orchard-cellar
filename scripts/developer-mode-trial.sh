#!/usr/bin/env bash
# Prepare a throwaway module, without starting a host, publishing or touching sign-in in this checkout.
# Supply only the public identity of a new private-world owner. The caller owns cleanup of the returned directory.
set -euo pipefail
umask 077
[[ $# == 1 && $1 =~ ^[0-9a-f]{64}$ ]] || { echo 'Expected a disposable public identity' >&2; exit 64; }
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d /tmp/orchard-developer-mode.XXXXXXXX)
trap 'rm -rf -- "$work"' ERR
module=$work/packages/world
mkdir -p "$module"
cp -R "$root/packages/world/src" "$root/packages/world/tsconfig.json" "$root/packages/world/package.json" "$module/"
find "$module/src" -name '*.test.ts' -delete
for package in "$root"/packages/*; do
  [[ ${package##*/} == world ]] || ln -s "$package" "$work/packages/"
done
ln -s "$root/node_modules" "$work/node_modules"
index=$module/src/index.ts
auth=$module/src/auth-policy.ts
grep -q '^export const OIDC_CLIENT_IDS: readonly string\[\] = \[' "$auth"
grep -q '^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$' "$auth"
[[ $(grep -c '^  if (productionAuthEnabled()$' "$index") == 1 ]]
sed -i "s/^export const OIDC_CLIENT_IDS: .*/export const OIDC_CLIENT_IDS: readonly string[] = [];/;
  /^export const BOOTSTRAP_OWNER_IDENTITIES: readonly string\[\] = \[$/,/^\];$/c export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['$1'];" "$auth"
sed -i 's/^  if (productionAuthEnabled()$/  if (true/' "$index"
cat "$root/scripts/developer-mode-world.txt" >> "$index"
printf '%s\n' "$work"

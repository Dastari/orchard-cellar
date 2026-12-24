#!/usr/bin/env bash
# Prepare a throwaway module, without starting a host, publishing or touching sign-in in this checkout.
# Pass the disposable owner's public identity and optionally the public identities of an admin
# and ordinary player. The caller owns cleanup of the returned directory.
set -euo pipefail
umask 077
[[ $# == 1 || $# == 3 ]] || exit 64
for identity in "$@"; do [[ $identity =~ ^[0-9a-f]{64}$ ]] || exit 64; done
if [[ $# == 3 ]]; then [[ $1 != "$2" && $1 != "$3" && $2 != "$3" ]] || exit 64; fi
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
if [[ $# == 3 ]]; then
  grep -q '^  const registrationRole = automaticRegistrationRole(ctx.senderAuth.jwt, member !== null);$' "$index"
  sed -i "s/^  const registrationRole = automaticRegistrationRole(ctx.senderAuth.jwt, member !== null);$/  const registrationRole = member ? null : account.toHexString() === '$2' ? 'admin' : account.toHexString() === '$3' ? 'friend' : null;/" "$index"
fi
printf '%s\n' "$work"

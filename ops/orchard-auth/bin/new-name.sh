#!/usr/bin/env bash
# Gives the running account server the name of the game as this repository has it (wiki: Operations/Auth Ops).
# It changes exactly this:
#   1. the theme's files, letters included (its name stays "orchard"), with one restart of Keycloak
#   2. the name of the realm as people read it, the sender's name of the letters, the name of the game's client
# Realm, client ids, addresses and the mail address stay. It saves what was there before, may be run again at any
# time, and `--undo` puts everything back. Run it after the game is live: the letters fetch their picture from there.
set -euo pipefail
# shellcheck source=ops/orchard-auth/bin/camp-sign-in-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/camp-sign-in-lib.sh"
usage() { printf 'Usage: %s [--undo] [--dry-run] [--password-file FILE] <named-keycloak-admin>\n' "$0" >&2; }
UNDO=false; if [[ ${1:-} == --undo ]]; then UNDO=true; shift; fi
read_arguments "$@"
prepare
readonly SAVED=$SERVICE_DIR/saved/new-name CLIENT=orchard-web

# The three names of this change, and nothing else.
names() {
  node - "$1" "$2" "$CLIENT" <<'NODE'
const fs = require('node:fs'), [realmFile, clientFile, client] = process.argv.slice(2), read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const realm = read(realmFile);
process.stdout.write(`${JSON.stringify({ realm: realm.displayName ?? '', sender: realm.smtpServer?.fromDisplayName ?? '', client: read(clientFile).find(row => row.clientId === client)?.name ?? '' }, null, 2)}\n`);
NODE
}
read_names() {
  read_live "$1"
  kcadm get clients -r "$REALM" --fields 'id,clientId,name' > "$WORK/names-$1.json" 2>/dev/null || stop 'the clients could not be read'
  names "$WORK/realm-$1.json" "$WORK/names-$1.json" > "$WORK/now-$1.json"
}
# The mail settings go along as the server shows them: it hides the password and keeps the one it has when it gets the
# hidden one back. The passkey rules go along too, because the server would set them to its defaults.
write_names() {
  local id
  node - "$1" "$WORK/realm-before.json" > "$WORK/request.json" <<'NODE'
const fs = require('node:fs'), [names, realm] = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
const body = { displayName: names.realm, smtpServer: { ...realm.smtpServer, fromDisplayName: names.sender } };
if (body.smtpServer.password && !/^\*+$/u.test(body.smtpServer.password)) throw new Error('the server shows its mail password; this script does not handle that');
for (const [name, value] of Object.entries(realm)) if (name.startsWith('webAuthnPolicy')) body[name] = value;
process.stdout.write(JSON.stringify(body));
NODE
  kcadm update "realms/$REALM" -f - < "$WORK/request.json" >/dev/null 2>"$WORK/update.log" || stop 'the realm did not take the names'
  id=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).find(row => row.clientId === process.argv[2])?.id ?? ""' "$WORK/names-before.json" "$CLIENT")
  [[ -n $id ]] || stop "there is no client $CLIENT"
  kcadm update "clients/$id" -r "$REALM" -s "name=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).client' "$1")" >/dev/null 2>"$WORK/update.log" || stop "the client $CLIENT did not take its name"
}
only_the_names_changed() {
  node - "$WORK" "$CLIENT" <<'NODE' || stop 'something else in the realm is different now; look at it before going on'
const fs = require('node:fs'), [folder, client] = process.argv.slice(2), read = name => JSON.parse(fs.readFileSync(`${folder}/${name}.json`, 'utf8'));
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const text = value => JSON.stringify(sorted(value)), byName = list => [...list].sort((x, y) => x.clientId.localeCompare(y.clientId));
const [a, b] = ['before', 'after'].map(when => { const realm = read(`realm-${when}`); delete realm.displayName; delete realm.smtpServer?.fromDisplayName; return realm; });
const different = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(name => text(a[name]) !== text(b[name]));
if (text(byName(read('clients-before'))) !== text(byName(read('clients-after')))) different.push('clients');
const others = when => byName(read(`names-${when}`)).map(row => row.clientId === client ? { ...row, name: '' } : row);
if (text(others('before')) !== text(others('after'))) different.push('names of other clients');
if (different.length > 0) { console.error(`different: ${different.join(', ')}`); process.exit(1); }
NODE
}

sign_in_as_admin
read_names before
if $UNDO; then
  [[ -f $SAVED/current ]] || { say 'Nothing to undo: no saved state is in use.'; exit 0; }
  saved=$SAVED/$(<"$SAVED/current"); wanted=$saved/names.json theme=$saved/theme
  [[ -f $wanted && -f $theme/email/theme.properties ]] || stop "the saved state in $saved is not complete"
else
  theme=$NEW_THEME wanted=$WORK/wanted.json
  node - "$SOURCE_DIR/realm/orchard-realm.json" "$CLIENT" > "$wanted" <<'NODE'
const [file, client] = process.argv.slice(2), realm = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
console.log(JSON.stringify({ realm: realm.displayName, sender: realm.displayName, client: realm.clients.find(row => row.clientId === client).name }, null, 2));
NODE
fi
[[ -s $theme/email/html/template.ftl && -s $theme/login/theme.properties ]] || stop 'the theme is not complete'

live_sum=$(theme_sum "$SERVICE_DIR/themes/orchard") next_sum=$(theme_sum "$theme")
say "Account server: $AUTH_ORIGIN   realm: $REALM"
show_difference "$WORK/now-before.json" "$wanted"
if [[ $live_sum == "$next_sum" ]]; then say "  same     theme files: $next_sum"
else say "  change   theme files: $live_sum  ->  $next_sum  (one restart)"; { diff -rq "$SERVICE_DIR/themes/orchard" "$theme" || true; } | sed -E "s#^Files .* and $theme/(.*) differ#             \\1#"; fi
if $DRY_RUN; then say 'Dry run: nothing was changed.'; exit 0; fi

if ! $UNDO && ! [[ -f $SAVED/current ]] && ! { same_settings "$WORK/now-before.json" "$wanted" && [[ $live_sum == "$next_sum" ]]; }; then
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  (umask 077; mkdir -p "$SAVED/$stamp"; cp -R -- "$SERVICE_DIR/themes/orchard" "$SAVED/$stamp/theme"; cp -- "$WORK/now-before.json" "$SAVED/$stamp/names.json")
  [[ $(theme_sum "$SAVED/$stamp/theme") == "$live_sum" ]] || stop 'the old theme could not be saved; nothing was changed'
  printf '%s\n' "$stamp" > "$SAVED/current"
  say "Saved: $SAVED/$stamp"
fi

if ! same_settings "$WORK/now-before.json" "$wanted"; then write_names "$wanted"; fi
read_names after
same_settings "$WORK/now-after.json" "$wanted" || stop 'the server shows other names than it was given'
only_the_names_changed
say 'The names are in place, and nothing else in the realm or its clients is different.'
if [[ $live_sum != "$next_sum" ]]; then
  install_theme "$theme"
  restart_server || stop "the account server did not become healthy; run $0 with the other direction (--undo or without)"
fi
[[ $(fetch_form "$CLIENT" "$GAME_ORIGIN/") == 200 ]] || stop 'the form does not open'
if $UNDO; then rm -f -- "$SAVED/current"; say "Done: everything is as it was. The saved copy stays in $saved"
else say "Done: the account server says $(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).realm' "$wanted")."; fi

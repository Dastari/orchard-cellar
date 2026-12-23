#!/usr/bin/env bash
# Lets the game show the account server's own form at the camp (wiki: Operations/Auth Ops). It changes exactly this:
#   1. the login theme's files (its name stays "orchard"), with one restart of Keycloak
#   2. who may show the form in a frame: the game, and nobody else
#   3. "Stay signed in": a session of 30 days for whoever ticks it
# It saves what was there before, may be run again at any time, and camp-sign-in-undo.sh puts everything back.
set -euo pipefail
# shellcheck source=ops/orchard-auth/bin/camp-sign-in-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/camp-sign-in-lib.sh"
usage() { printf 'Usage: %s [--dry-run] [--password-file FILE] <named-keycloak-admin>\n' "$0" >&2; }
read_arguments "$@"
prepare

for file in theme.properties messages/messages_en.properties resources/css/kit-1.css resources/js/camp-1.js resources/img/camp.png; do
  [[ -s $NEW_THEME/login/$file ]] || stop "the new theme has no login/$file"
done
diff -rq "$NEW_THEME/email" "$SERVICE_DIR/themes/orchard/email" >/dev/null || stop 'the letters (email theme) differ too; that is not part of this change'

sign_in_as_admin
read_live before
settings "$WORK/realm-before.json" > "$WORK/now.json"
node - "$WORK/now.json" "$GAME_ORIGIN" "$MONTH" > "$WORK/wanted.json" <<'NODE' || stop 'the live settings are not the reviewed ones; nothing was changed'
const fs = require('node:fs'), [file, game, month] = process.argv.slice(2), now = JSON.parse(fs.readFileSync(file, 'utf8'));
const csp = now['browserSecurityHeaders.contentSecurityPolicy'], rule = /frame-ancestors ([^;]*)/u, who = rule.exec(csp)?.[1]?.trim();
if (who !== "'self'" && who !== game) { console.error(`frame-ancestors is ${who ?? 'missing'}`); process.exit(1); }
console.log(JSON.stringify({ rememberMe: true, ssoSessionIdleTimeoutRememberMe: Number(month), ssoSessionMaxLifespanRememberMe: Number(month),
  'browserSecurityHeaders.contentSecurityPolicy': csp.replace(rule, `frame-ancestors ${game}`),
  // the older header knows no "only this address"; browsers that know the rule above ignore it anyway
  'browserSecurityHeaders.xFrameOptions': '' }, null, 2));
NODE

old_theme=$(theme_sum "$SERVICE_DIR/themes/orchard") new_theme=$(theme_sum "$NEW_THEME")
say "Account server: $AUTH_ORIGIN   realm: $REALM"
show_difference "$WORK/now.json" "$WORK/wanted.json"
if [[ $old_theme == "$new_theme" ]]; then say "  same     theme files: $new_theme"; else say "  change   theme files: $old_theme  ->  $new_theme  (one restart)"; fi
if $DRY_RUN; then say 'Dry run: nothing was changed.'; exit 0; fi

if [[ -f $SAVED_ROOT/current ]]; then say "Saved before: $SAVED_ROOT/$(<"$SAVED_ROOT/current") (kept)"
elif same_settings "$WORK/now.json" "$WORK/wanted.json" && [[ $old_theme == "$new_theme" ]]; then say 'Everything is in place already.'
else
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  (umask 077; mkdir -p "$SAVED_ROOT/$stamp"; cp -R -- "$SERVICE_DIR/themes/orchard" "$SAVED_ROOT/$stamp/theme"
    cp -- "$WORK/now.json" "$SAVED_ROOT/$stamp/settings.json"; cp -- "$WORK/clients-before.json" "$SAVED_ROOT/$stamp/clients.json")
  [[ $(theme_sum "$SAVED_ROOT/$stamp/theme") == "$old_theme" ]] || stop 'the old theme could not be saved; nothing was changed'
  printf '%s\n' "$stamp" > "$SAVED_ROOT/current"
  say "Saved: $SAVED_ROOT/$stamp"
fi

if ! same_settings "$WORK/now.json" "$WORK/wanted.json"; then write_settings "$WORK/wanted.json"; fi
read_live after
settings "$WORK/realm-after.json" > "$WORK/then.json"
same_settings "$WORK/then.json" "$WORK/wanted.json" || stop 'the realm shows other settings than it was given; run camp-sign-in-undo.sh'
nothing_else_changed
say 'Settings are in place, and nothing else in the realm or its clients is different.'

if [[ $old_theme != "$new_theme" ]]; then
  install_theme "$NEW_THEME"
  restart_server || stop 'the account server did not become healthy; run camp-sign-in-undo.sh'
fi

for client in "orchard-web $GAME_ORIGIN/" "orchard-studio https://cellar.dastari.net/"; do
  read -r id address <<< "$client"
  [[ $(fetch_form "$id" "$address") == 200 ]] || stop "the form for $id does not open; run camp-sign-in-undo.sh"
  { grep -q 'css/kit-1.css' "$WORK/page" && grep -q 'js/camp-1.js' "$WORK/page"; } || stop "the form for $id has the old look; run camp-sign-in-undo.sh"
  grep -q 'name="rememberMe"' "$WORK/page" || stop "the form for $id has no \"Stay signed in\"; run camp-sign-in-undo.sh"
  [[ -z $(header x-frame-options) && $(header content-security-policy) == *"frame-ancestors $GAME_ORIGIN;"* ]] || stop "the form for $id has other headers; run camp-sign-in-undo.sh"
done
[[ $(fetch_form orchard-web https://example.com/) == 400 ]] || stop 'a foreign address is accepted; run camp-sign-in-undo.sh'
say 'Done: the form opens with the new look, only the game may frame it, and "Stay signed in" lasts 30 days.'

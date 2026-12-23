#!/usr/bin/env bash
# Puts back what camp-sign-in-apply.sh has saved: the old login theme and the five settings (wiki: Operations/Auth Ops).
# Players who ticked "Stay signed in" have to sign in again afterwards. The game goes on working: its card then offers
# the account server's own page.
set -euo pipefail
# shellcheck source=ops/orchard-auth/bin/camp-sign-in-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/camp-sign-in-lib.sh"
usage() { printf 'Usage: %s [--dry-run] [--password-file FILE] <named-keycloak-admin>\n' "$0" >&2; }
read_arguments "$@"
prepare
[[ -f $SAVED_ROOT/current ]] || { say 'Nothing to undo: no saved state is in use.'; exit 0; }
saved=$SAVED_ROOT/$(<"$SAVED_ROOT/current")
[[ -f $saved/settings.json && -f $saved/theme/login/theme.properties ]] || stop "the saved state in $saved is not complete"

sign_in_as_admin
read_live before
settings "$WORK/realm-before.json" > "$WORK/now.json"
live_theme=$(theme_sum "$SERVICE_DIR/themes/orchard") old_theme=$(theme_sum "$saved/theme")
say "Account server: $AUTH_ORIGIN   realm: $REALM   from: $saved"
show_difference "$WORK/now.json" "$saved/settings.json"
if [[ $live_theme == "$old_theme" ]]; then say "  same     theme files: $old_theme"; else say "  change   theme files: $live_theme  ->  $old_theme  (one restart)"; fi
if $DRY_RUN; then say 'Dry run: nothing was changed.'; exit 0; fi

if ! same_settings "$WORK/now.json" "$saved/settings.json"; then write_settings "$saved/settings.json"; fi
read_live after
settings "$WORK/realm-after.json" > "$WORK/then.json"
same_settings "$WORK/then.json" "$saved/settings.json" || stop 'the realm shows other settings than it was given'
nothing_else_changed
if [[ $live_theme != "$old_theme" ]]; then
  install_theme "$saved/theme"
  restart_server || stop 'the account server did not become healthy'
fi
[[ $(fetch_form orchard-web "$GAME_ORIGIN/") == 200 ]] || stop 'the form does not open'
[[ $(header content-security-policy) == "$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))["browserSecurityHeaders.contentSecurityPolicy"]' "$saved/settings.json")" ]] || stop 'the form has other headers than before'
rm -f -- "$SAVED_ROOT/current"
say "Done: everything is as it was. The saved copy stays in $saved"

#!/usr/bin/env bash
# Shared by camp-sign-in-apply.sh and camp-sign-in-undo.sh; it does nothing on its own.
# Never prints a password, a token or a mail setting: only names and values that every visitor could see anyway.
# shellcheck disable=SC2016,SC2034

readonly REALM=orchard MONTH=2592000
SOURCE_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
SERVICE_DIR=${ORCHARD_AUTH_SERVICE_DIR:-/home/toby/services/orchard-auth}
AUTH_ORIGIN=${ORCHARD_AUTH_ORIGIN:-https://auth.orchard.dastari.net}
GAME_ORIGIN=${ORCHARD_GAME_ORIGIN:-https://orchard.dastari.net}
PRIVATE_ADDRESS=${ORCHARD_AUTH_PRIVATE_ADDRESS:-10.0.1.150:8443}
NEW_THEME=$SOURCE_DIR/themes/orchard
DRY_RUN=false PASSWORD_FILE='' ADMIN=''
KCADM_CONFIG=/tmp/orchard-camp-sign-in.config KCADM_TRUST=/tmp/orchard-camp-sign-in.p12

say() { printf '%s\n' "$*"; }
stop() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

read_arguments() {
  while (($#)); do
    case $1 in
      --dry-run) DRY_RUN=true ;;
      --password-file) [[ $# -ge 2 && -f $2 ]] || stop 'the password file does not exist'; PASSWORD_FILE=$2; shift ;;
      -*) usage; exit 64 ;;
      *) [[ -z $ADMIN ]] || { usage; exit 64; }; ADMIN=$1 ;;
    esac
    shift
  done
  [[ -n $ADMIN ]] || { usage; exit 64; }
}

prepare() {
  [[ -f $SERVICE_DIR/compose.yaml && -f $SERVICE_DIR/.env && -d $SERVICE_DIR/themes/orchard/login ]] \
    || stop "no account server is installed in $SERVICE_DIR"
  SAVED_ROOT=$SERVICE_DIR/saved/camp-sign-in
  WORK=$(mktemp -d "${TMPDIR:-/tmp}/camp-sign-in.XXXXXX"); chmod 0700 "$WORK"
  trap cleanup EXIT
  trap 'exit 130' INT TERM
  healthy || stop 'the account server is not healthy; nothing was changed'
}
cleanup() {
  compose exec -T keycloak rm -f "$KCADM_CONFIG" "$KCADM_TRUST" >/dev/null 2>&1 || true
  [[ -n ${WORK:-} && -d $WORK ]] && rm -rf -- "$WORK"
}
compose() { (cd "$SERVICE_DIR" && docker compose "$@"); }
healthy() {
  local container; container=$(compose ps -q keycloak)
  [[ -n $container && $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]]
}
kcadm() { compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config "$KCADM_CONFIG"; }

sign_in_as_admin() {
  local password
  if [[ -n $PASSWORD_FILE ]]; then password=$(head -n 1 "$PASSWORD_FILE")
  else read -rsp "Password for Keycloak administrator $ADMIN: " password; printf '\n' >&2; fi
  # the truststore lives in the container's own temporary memory
  compose exec -T keycloak sh -c "rm -f $KCADM_TRUST; keytool -importcert -noprompt -alias orchard-auth-ca -file /run/orchard-tls/ca.crt -keystore $KCADM_TRUST -storetype PKCS12 -storepass changeit" >/dev/null 2>&1 \
    || stop 'the certificate of the account server could not be read'
  kcadm config truststore "$KCADM_TRUST" --trustpass changeit >/dev/null 2>&1
  # through a pipe, so the password never stands in a list of running commands
  # shellcheck disable=SC2016
  printf '%s\n' "$password" | compose exec -T keycloak sh -c 'IFS= read -r KC_CLI_PASSWORD; export KC_CLI_PASSWORD
    exec /opt/keycloak/bin/kcadm.sh config credentials --server https://keycloak:8443 --realm master --user "$1" --config "$2"' sh "$ADMIN" "$KCADM_CONFIG" >/dev/null 2>&1 \
    || stop 'the administrator could not sign in; nothing was changed'
  unset password
}

# The whole realm and both clients, for comparing only. The file stays in a private folder and goes when the script ends.
read_live() {
  kcadm get "realms/$REALM" > "$WORK/realm-$1.json" 2>/dev/null || stop 'the realm could not be read'
  kcadm get clients -r "$REALM" --fields 'clientId,enabled,publicClient,redirectUris,webOrigins,attributes,frontchannelLogout,standardFlowEnabled,directAccessGrantsEnabled,implicitFlowEnabled' \
    > "$WORK/clients-$1.json" 2>/dev/null || stop 'the clients could not be read'
}

# settings <realm.json> : the five values of this change, and nothing else
settings() {
  node - "$1" <<'NODE'
const realm = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8')), headers = realm.browserSecurityHeaders ?? {};
process.stdout.write(`${JSON.stringify({
  rememberMe: realm.rememberMe === true,
  ssoSessionIdleTimeoutRememberMe: realm.ssoSessionIdleTimeoutRememberMe ?? 0,
  ssoSessionMaxLifespanRememberMe: realm.ssoSessionMaxLifespanRememberMe ?? 0,
  'browserSecurityHeaders.contentSecurityPolicy': headers.contentSecurityPolicy ?? '',
  'browserSecurityHeaders.xFrameOptions': headers.xFrameOptions ?? '',
}, null, 2)}\n`);
NODE
}
show_difference() {
  node - "$1" "$2" <<'NODE'
const fs = require('node:fs'), [from, to] = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
const word = value => value === '' ? '(empty: the header is not sent)' : String(value);
for (const name of Object.keys(to)) console.log(from[name] === to[name] ? `  same     ${name}: ${word(to[name])}` : `  change   ${name}: ${word(from[name])}  ->  ${word(to[name])}`);
NODE
}
same_settings() { node -e 'const [a,b]=process.argv.slice(1).map(f=>JSON.stringify(JSON.parse(require("node:fs").readFileSync(f,"utf8")))); process.exit(a===b?0:1)' "$1" "$2"; }
# Sends the five values alone. The mail settings, and everything else the server keeps when it is not named, stay out of
# the request; the passkey rules go along unchanged, because the server would set them to its defaults.
write_settings() {
  node - "$1" "$WORK/realm-before.json" > "$WORK/request.json" <<'NODE'
const fs = require('node:fs'), [values, realm] = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
const body = { browserSecurityHeaders: { ...realm.browserSecurityHeaders } };
for (const [name, value] of Object.entries(realm)) if (name.startsWith('webAuthnPolicy')) body[name] = value;
for (const [name, value] of Object.entries(values)) { const [group, key] = name.split('.'); if (key) body[group][key] = value; else body[group] = value; }
process.stdout.write(JSON.stringify(body));
NODE
  kcadm update "realms/$REALM" -f - < "$WORK/request.json" >/dev/null 2>"$WORK/update.log" || stop 'the realm did not take the settings'
}
# Everything the realm and its clients say, apart from the five values, must be the same as before.
nothing_else_changed() {
  node - "$WORK/realm-before.json" "$WORK/realm-after.json" "$WORK/clients-before.json" "$WORK/clients-after.json" <<'NODE' || stop 'something else in the realm is different now; look at it before going on'
const fs = require('node:fs'), [a, b, c, d] = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
for (const realm of [a, b]) {
  for (const name of ['rememberMe', 'ssoSessionIdleTimeoutRememberMe', 'ssoSessionMaxLifespanRememberMe']) delete realm[name];
  delete realm.browserSecurityHeaders?.contentSecurityPolicy; delete realm.browserSecurityHeaders?.xFrameOptions;
}
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const text = value => JSON.stringify(sorted(value)), byName = list => [...list].sort((x, y) => x.clientId.localeCompare(y.clientId));
const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(name => text(a[name]) !== text(b[name]));
if (text(byName(c)) !== text(byName(d))) names.push('clients');
if (names.length > 0) { console.error(`different: ${names.join(', ')}`); process.exit(1); }
NODE
}

theme_sum() { (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16); }
# The running server keeps the old folder until it starts again, so nobody ever sees half a theme.
install_theme() {
  local from=$1 next=$SERVICE_DIR/themes/.orchard-next old=$SERVICE_DIR/themes/.orchard-old
  rm -rf -- "$next" "$old"
  cp -R -- "$from" "$next"; find "$next" -type d -exec chmod 0755 {} +; find "$next" -type f -exec chmod 0644 {} +
  [[ $(theme_sum "$next") == $(theme_sum "$from") ]] || stop 'the copy of the theme is not complete; the old one is still in place'
  mv -- "$SERVICE_DIR/themes/orchard" "$old"; mv -- "$next" "$SERVICE_DIR/themes/orchard"; rm -rf -- "$old"
}
restart_server() {
  say 'Starting the account server again (about a minute; signing in waits, games go on) ...'
  compose restart keycloak >/dev/null 2>&1
  for _ in $(seq 90); do healthy && return 0; sleep 2; done
  return 1
}

# fetch_form <client> <redirect> : the sign-in page as a browser gets it, straight from the server behind the proxy
fetch_form() {
  local host=${AUTH_ORIGIN#https://} port=443
  [[ $host == *:* ]] && { port=${host##*:}; host=${host%%:*}; }
  curl --silent --show-error --max-time 20 --cacert "$SERVICE_DIR/tls/ca.crt" --connect-to "$host:$port:$PRIVATE_ADDRESS" --dump-header "$WORK/headers" --output "$WORK/page" --write-out '%{http_code}' --get \
    --data-urlencode "client_id=$1" --data-urlencode "redirect_uri=$2" --data response_type=code --data scope=openid --data code_challenge_method=S256 \
    --data code_challenge=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA "$AUTH_ORIGIN/realms/$REALM/protocol/openid-connect/auth"
}
header() { tr -d '\r' < "$WORK/headers" | grep -i "^$1:" | cut -d: -f2- | sed 's/^ //' || true; }

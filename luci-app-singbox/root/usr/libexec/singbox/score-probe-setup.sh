#!/bin/sh
set -u
umask 077
BASE=${SB_BASE:-/etc/singbox}
CONFIGS=$BASE/configs
STATE=${SB_STATE:-/var/run/singbox}
PROBE_DIR=$STATE/score-probe
PROBE_API=$STATE/score-probe.api
PROBE_PENDING=$STATE/score-probe.pending
PROBE_PORT=${SB_PROBE_PORT:-19090}
CORE=${SB_CORE:-/usr/bin/sing-box}
UC=${SB_UC:-/usr/bin/ucode}
PROBE_UC=${SB_PROBE_UC:-/usr/libexec/singbox/score-probe.uc}
PROBE_API_UC=${SB_PROBE_API_UC:-/usr/libexec/singbox/score-probe-api.uc}
UCI=${SB_UCI:-uci}
DEFAULT_URL='http://www.gstatic.com/generate_204'

mode=prepare
case "${1:-}" in
 ready) mode=ready; shift;;
 prepare) mode=prepare; shift;;
esac
id=${1:-}

if [ "$mode" = ready ]; then
 [ -f "$PROBE_PENDING" ] && [ ! -L "$PROBE_PENDING" ] || exit 1
 purl=''; psecret=''
 while IFS='=' read -r p_key p_value; do
  case "$p_key" in
   url) purl=$p_value;;
   secret) psecret=$p_value;;
  esac
 done < "$PROBE_PENDING"
 case "$purl" in http://127.0.0.1:[0-9]*) :;; *) rm -f "$PROBE_PENDING" 2>/dev/null || :; exit 1;; esac
 [ -n "$psecret" ] || { rm -f "$PROBE_PENDING" 2>/dev/null || :; exit 1; }
 pending_matches() {
  [ -f "$PROBE_PENDING" ] && [ ! -L "$PROBE_PENDING" ] || return 1
  cur_url=''; cur_secret=''
  while IFS='=' read -r cur_key cur_value; do
   case "$cur_key" in
    url) cur_url=$cur_value;;
    secret) cur_secret=$cur_value;;
   esac
  done < "$PROBE_PENDING"
  [ "$cur_url" = "$purl" ] && [ "$cur_secret" = "$psecret" ]
 }
 pi=0
 while [ "$pi" -lt 15 ]; do
  pending_matches || exit 1
  if "$UC" "$PROBE_API_UC" ready "$purl" "$psecret" >/dev/null 2>&1; then
   pending_matches || exit 1
   chmod 600 "$PROBE_PENDING" 2>/dev/null || :
   mv -f "$PROBE_PENDING" "$PROBE_API" && exit 0
   exit 1
  fi
  sleep 1
  pi=$((pi+1))
 done
 pending_matches && rm -f "$PROBE_PENDING" 2>/dev/null || :
 exit 1
fi

case "$id" in ''|*[!a-zA-Z0-9_-]*) exit 1;; esac
cfg=$CONFIGS/$id.json
rm -f "$PROBE_API" "$PROBE_API.tmp" "$PROBE_PENDING" "$PROBE_PENDING.tmp" "$PROBE_DIR/config.json" "$PROBE_DIR/config.json.tmp" 2>/dev/null || :
[ -x "$CORE" ] && [ -x "$UC" ] && [ -r "$PROBE_UC" ] && [ -r "$PROBE_API_UC" ] && [ -f "$cfg" ] && [ ! -L "$cfg" ] || exit 1
case "$PROBE_PORT" in ''|*[!0-9]*) exit 1;; esac
mkdir -p "$STATE" "$PROBE_DIR" 2>/dev/null || exit 1
chmod 700 "$STATE" "$PROBE_DIR" 2>/dev/null || :

secret=''
if [ -r /proc/sys/kernel/random/uuid ]; then
 secret=$(tr -d '-' < /proc/sys/kernel/random/uuid)
fi
case "$secret" in
 ''|*[!a-f0-9]*) secret=$(printf '%s-%s-%s' "$$" "$(date +%s)" "$(cat /proc/sys/kernel/random/boot_id 2>/dev/null || :)" | sha256sum | cut -c1-32);;
esac
[ -n "$secret" ] || exit 1

listen="127.0.0.1:$PROBE_PORT"
probe_url=$("$UCI" -q get singbox.score.url 2>/dev/null || :)
case "$probe_url" in
 http://?*|https://?*) :;;
 *) probe_url=$DEFAULT_URL;;
esac
if [ ${#probe_url} -gt 512 ] || printf '%s' "$probe_url" | LC_ALL=C grep -q '[[:space:][:cntrl:]]'; then
 probe_url=$DEFAULT_URL
fi
probe_host=${probe_url#*://}
probe_host=${probe_host%%[/?#]*}
[ -n "$probe_host" ] || probe_url=$DEFAULT_URL

tmpcfg="$PROBE_DIR/config.json.tmp"
if ! "$UC" "$PROBE_UC" "$cfg" "$tmpcfg" "$secret" "$listen" "$probe_url" "$PROBE_PORT" >/dev/null 2>&1; then
 rm -f "$tmpcfg" 2>/dev/null || :
 exit 1
fi
chmod 600 "$tmpcfg" 2>/dev/null || :
if ! ( cd "$BASE" && "$CORE" check -c "$tmpcfg" >/dev/null 2>&1 ); then
 rm -f "$tmpcfg" 2>/dev/null || :
 exit 1
fi
mv -f "$tmpcfg" "$PROBE_DIR/config.json" || { rm -f "$tmpcfg" 2>/dev/null || :; exit 1; }

tmppending="$PROBE_PENDING.tmp"
if ! printf 'url=http://%s\nsecret=%s\n' "$listen" "$secret" > "$tmppending"; then
 rm -f "$tmppending" "$PROBE_DIR/config.json" 2>/dev/null || :
 exit 1
fi
chmod 600 "$tmppending" 2>/dev/null || :
mv -f "$tmppending" "$PROBE_PENDING" || { rm -f "$tmppending" "$PROBE_DIR/config.json" 2>/dev/null || :; exit 1; }

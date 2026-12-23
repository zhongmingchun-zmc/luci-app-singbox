#!/bin/sh
# Node scoring: probe unique servers through an isolated sing-box instance and keep local history.
set -u
umask 077
BASE=${SB_BASE:-/etc/singbox}
CONFIGS=$BASE/configs
STATE=${SB_STATE:-/var/run/singbox}
SCORE_DIR=${SB_SCORE_DIR:-$BASE/score}
HIST_DIR=$SCORE_DIR/history
NODES=$SCORE_DIR/nodes.tsv
META=$SCORE_DIR/meta.tsv
META_SIG=$SCORE_DIR/meta.sig
RUNTIME=$STATE/score.json
LOCK=$STATE/score.lock
STORE_LOCK=$STATE/score.store.lock
ACTIVE_DIR=$STATE/score.active
LIVE_DIR=$STATE/score.live
UCI=${SB_UCI:-uci}
CRON=${SB_CRON:-/etc/crontabs/root}
UC=${SB_UC:-/usr/bin/ucode}
PROBE_API_UC=${SB_PROBE_API_UC:-/usr/libexec/singbox/score-probe-api.uc}
PROBE_API_FILE=${SB_PROBE_API_FILE:-$STATE/score-probe.api}
ACTION=${1:-}
shift || :

DEFAULT_URL='http://www.gstatic.com/generate_204'
DEFAULT_TIMEOUT=2000
DEFAULT_INTERVAL_SEC=60
DEFAULT_THREADS=1
DEFAULT_START_TIME='19:00'
DEFAULT_END_TIME='23:00'
RETENTION_DAYS=30
RANGE_DEFAULT=86400
BEST_MIN_ROUNDS=3
BEST_MIN_PROBES=9
BEST_COUNT=3

OWN_LOCK=0
STORE_LOCKED=0
CTL_LOCKED=0
ROUND_ACTIVE=0
ROUND_STARTED=0
ROUND_TOTAL=0
TMP_RUN=''
CHILD_PIDS=''
PROBE_API_BASE=${SB_PROBE_API:-}
PROBE_API_SECRET=${SB_PROBE_SECRET:-}

json_quote() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\r/\\r/g; s/\t/\\t/g' | tr -d '\n'; }
now_epoch() { if [ -n "${SB_NOW:-}" ]; then printf '%s' "$SB_NOW"; else date +%s; fi; }
ok() { printf '{"ok":true,"message":"%s"}\n' "$(json_quote "$1")"; }
fail() { printf '{"ok":false,"error":"%s"}\n' "$(json_quote "$1")"; exit 1; }

profile_name() {
 pn=''
 [ -n "${1:-}" ] && pn=$("$UCI" -q get "singbox.$1.name" 2>/dev/null || :)
 [ -n "$pn" ] || pn=${1:-}
 printf '%s' "$pn"
}

tsv_safe() {
 printf '%s' "$1" | awk 'BEGIN { ORS="" } {
  gsub(/\r/, " "); gsub(/\t/, " ");
  if (NR > 1) printf " ";
  printf "%s", $0
 }'
}

json_tsv_escape() {
 printf '%s' "$1" | awk 'BEGIN { ORS="" } {
  gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\r/, "\\r"); gsub(/\t/, "\\t");
  if (NR > 1) printf "\\n";
  printf "%s", $0
 }'
}

valid_url() {
 case "$1" in http://?*|https://?*) ;; *) return 1;; esac
 [ ${#1} -le 512 ] || return 1
 ! printf '%s' "$1" | LC_ALL=C grep -q '[[:space:][:cntrl:]]' || return 1
 host=${1#*://}; host=${host%%[/?#]*}
 [ -n "$host" ]
}
valid_bool() { [ "$1" = 0 ] || [ "$1" = 1 ]; }
valid_timeout() { case "$1" in ''|*[!0-9]*) return 1;; esac; [ "$1" -ge 500 ] && [ "$1" -le 30000 ]; }
valid_interval() { case "$1" in 15|30|60|300|600|900|1800|3600) return 0;; *) return 1;; esac; }
valid_threads() { case "$1" in 1|2|3|4) return 0;; *) return 1;; esac; }
valid_clock() { case "$1" in [01][0-9]:[0-5][0-9]|2[0-3]:[0-5][0-9]) return 0;; *) return 1;; esac; }
clock_minutes() {
 cm_time=${1:-}
 cm_h=${cm_time%%:*}; cm_m=${cm_time#*:}
 cm_h=${cm_h#0}; [ -n "$cm_h" ] || cm_h=0
 cm_m=${cm_m#0}; [ -n "$cm_m" ] || cm_m=0
 case "$cm_h$cm_m" in *[!0-9]*) return 1;; esac
 printf '%s' $((cm_h * 60 + cm_m))
}
clock_hm() {
 if [ -n "${SB_CLOCK_HM:-}" ]; then
  printf '%s' "$SB_CLOCK_HM"
 else
  date '+%H:%M'
 fi
}

sget() { "$UCI" -q get "singbox.score.$1" 2>/dev/null || :; }
score_enabled() { case "$(sget enabled)" in 0) printf '0';; *) printf '1';; esac; }
score_url() { v=$(sget url); valid_url "$v" || v=$DEFAULT_URL; printf '%s' "$v"; }
score_timeout() { v=$(sget timeout_ms); valid_timeout "$v" || v=$DEFAULT_TIMEOUT; printf '%s' "$v"; }
score_interval_sec() {
 v=$(sget interval_sec)
 if valid_interval "$v"; then printf '%s' "$v"; return; fi
 m=$(sget interval_min)
 case "$m" in
  1) v=60;;
  5) v=300;;
  10) v=600;;
  15) v=900;;
  30) v=1800;;
  60) v=3600;;
  *) v=$DEFAULT_INTERVAL_SEC;;
 esac
 printf '%s' "$v"
}
score_threads() { v=$(sget threads); valid_threads "$v" || v=$DEFAULT_THREADS; printf '%s' "$v"; }
score_start_time() { v=$(sget start_time); valid_clock "$v" || v=$DEFAULT_START_TIME; printf '%s' "$v"; }
score_end_time() { v=$(sget end_time); valid_clock "$v" || v=$DEFAULT_END_TIME; printf '%s' "$v"; }
score_in_window() {
 sw_start=$(score_start_time); sw_end=$(score_end_time)
 sw_sm=$(clock_minutes "$sw_start"); sw_em=$(clock_minutes "$sw_end")
 [ "$sw_sm" -eq "$sw_em" ] && return 0
 sw_now=$(clock_minutes "$(clock_hm)")
 if [ "$sw_sm" -lt "$sw_em" ]; then
  [ "$sw_now" -ge "$sw_sm" ] && [ "$sw_now" -lt "$sw_em" ]
 else
  [ "$sw_now" -ge "$sw_sm" ] || [ "$sw_now" -lt "$sw_em" ]
 fi
}

ensure_dirs() {
 mkdir -p "$SCORE_DIR" "$HIST_DIR" "$STATE" "$ACTIVE_DIR" "$LIVE_DIR" 2>/dev/null || :
 chmod 700 "$SCORE_DIR" "$HIST_DIR" "$ACTIVE_DIR" "$LIVE_DIR" 2>/dev/null || :
}

running_pid() {
 ubus -S call service list '{"name":"singbox"}' 2>/dev/null |
  jsonfilter -e '@.singbox.instances.main.pid' 2>/dev/null | head -n 1
}
running_id() {
 if [ -f "$STATE/running" ]; then cat "$STATE/running"
 else "$UCI" -q get singbox.main.active_config 2>/dev/null || :
 fi
}

probe_health() {
 [ -n "$PROBE_API_BASE" ] || return 1
 "$UC" "$PROBE_API_UC" ready "$PROBE_API_BASE" "$PROBE_API_SECRET" >/dev/null 2>&1
}

load_probe_api() {
 if [ -n "${SB_PROBE_API:-}" ]; then
  PROBE_API_BASE=$SB_PROBE_API
  PROBE_API_SECRET=${SB_PROBE_SECRET:-}
  probe_health && return 0
  PROBE_API_BASE=''; PROBE_API_SECRET=''
  return 1
 fi
 [ -f "$PROBE_API_FILE" ] && [ ! -L "$PROBE_API_FILE" ] || return 1
 PROBE_API_BASE=''; PROBE_API_SECRET=''
 while IFS='=' read -r lp_key lp_value; do
  case "$lp_key" in
   url) PROBE_API_BASE=$lp_value;;
   secret) PROBE_API_SECRET=$lp_value;;
  esac
 done < "$PROBE_API_FILE"
 case "$PROBE_API_BASE" in
  http://127.0.0.1:[0-9]*)
   probe_health && return 0
   PROBE_API_BASE=''; PROBE_API_SECRET=''
   return 1;;
  *) PROBE_API_BASE=''; PROBE_API_SECRET=''; return 1;;
 esac
}

file_sig() {
 s=$(stat -c '%Y:%s' "$1" 2>/dev/null) || s=$(stat -f '%m:%z' "$1" 2>/dev/null) || s=$(wc -c < "$1" 2>/dev/null || :)
 printf '%s' "$s"
}

file_digest() {
 if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$1" 2>/dev/null | awk '{print $1}'
 elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$1" 2>/dev/null | awk '{print $1}'
 else
  cksum "$1" 2>/dev/null | awk '{print $1 ":" $2}'
 fi
}

epoch_date() {
 date -d "@$1" '+%Y-%m-%d' 2>/dev/null || date -r "$1" '+%Y-%m-%d' 2>/dev/null || date '+%Y-%m-%d'
}

urlencode() {
 printf '%s' "$1" | hexdump -v -e '/1 "%02X"' 2>/dev/null | sed 's/../%&/g'
}

last_round_ts() {
 last=''
 for f in "$HIST_DIR"/20*.tsv; do
  [ -f "$f" ] && last=$f
 done
 [ -n "$last" ] || { printf '0'; return; }
 tail -n 1 "$last" 2>/dev/null | cut -f1 | tr -dc '0-9'
}

write_state() {
 ws_r=${1:-0}; ws_s=${2:-0}; ws_f=${3:-0}; ws_d=${4:-0}; ws_t=${5:-0}; ws_e=${6:-}
 case "$ws_r$ws_s$ws_f$ws_d$ws_t" in *[!0-9]*) return 1;; esac
 mkdir -p "$STATE" 2>/dev/null || :
 tmp=$(mktemp "$STATE/.score-state.XXXXXX" 2>/dev/null) || return 1
 if printf '{"running":%s,"started_at":%s,"finished_at":%s,"done":%s,"total":%s,"error":"%s"}\n' \
  "$ws_r" "$ws_s" "$ws_f" "$ws_d" "$ws_t" "$(json_quote "$ws_e")" > "$tmp" 2>/dev/null && mv -f "$tmp" "$RUNTIME" 2>/dev/null; then
  return 0
 fi
 rm -f "$tmp" 2>/dev/null || :
 return 1
}

round_progress_done() {
 pg_done=$(cat "$TMP_RUN/progress.done" 2>/dev/null || :)
 case "$pg_done" in ''|*[!0-9]*) pg_done=0;; esac
 printf '%s' "$pg_done"
}

bump_progress() {
 [ -n "$TMP_RUN" ] && [ -d "$TMP_RUN" ] || return 1
 bp_i=0
 while ! mkdir "$TMP_RUN/progress.lock" 2>/dev/null; do
  bp_i=$((bp_i + 1))
  [ "$bp_i" -lt 30 ] || return 1
  sleep 0.1 2>/dev/null || sleep 1
 done
 bp_done=$(round_progress_done)
 bp_done=$((bp_done + 1))
 [ "$bp_done" -le "$ROUND_TOTAL" ] || bp_done=$ROUND_TOTAL
 if printf '%s\n' "$bp_done" > "$TMP_RUN/progress.done.tmp" 2>/dev/null &&
  mv -f "$TMP_RUN/progress.done.tmp" "$TMP_RUN/progress.done" 2>/dev/null; then
  write_state 1 "$ROUND_STARTED" 0 "$bp_done" "$ROUND_TOTAL" ''
 fi
 rmdir "$TMP_RUN/progress.lock" 2>/dev/null || :
}

lock_busy() {
 [ -d "$LOCK" ] || return 1
 lp=$(cat "$LOCK/pid" 2>/dev/null || :)
 case "$lp" in
  '')
   lm=$(ctl_path_mtime "$LOCK"); ln=$(date +%s)
   case "$lm" in ''|*[!0-9]*) return 0;; esac
   [ $((ln - lm)) -lt 2 ] && return 0
   rm -f "$LOCK/pid" 2>/dev/null || :; rmdir "$LOCK" 2>/dev/null || :; return 1
   ;;
  *[!0-9]*) rm -f "$LOCK/pid" 2>/dev/null || :; rmdir "$LOCK" 2>/dev/null || :; return 1;;
 esac
 kill -0 "$lp" 2>/dev/null && return 0
 rm -f "$LOCK/pid" 2>/dev/null || :; rmdir "$LOCK" 2>/dev/null || :; return 1
}

acquire_lock() {
 mkdir -p "$STATE" 2>/dev/null || :
 if mkdir "$LOCK" 2>/dev/null; then
  printf '%s\n' "$$" > "$LOCK/pid"
  OWN_LOCK=1
  return 0
 fi
 lock_busy && return 1
 mkdir "$LOCK" 2>/dev/null || return 1
 printf '%s\n' "$$" > "$LOCK/pid"
 OWN_LOCK=1
 return 0
}

release_lock() {
 if [ "$OWN_LOCK" = 1 ]; then
  rm -f "$LOCK/pid" 2>/dev/null || :
  rmdir "$LOCK" 2>/dev/null || :
  OWN_LOCK=0
 fi
}

acquire_store_lock() {
 mkdir -p "$STATE" 2>/dev/null || :
 sl_i=0
 while [ "$sl_i" -lt 6 ]; do
  if mkdir "$STORE_LOCK" 2>/dev/null; then
   printf '%s\n' "$$" > "$STORE_LOCK/pid"
   STORE_LOCKED=1
   return 0
  fi
  sl_pid=$(cat "$STORE_LOCK/pid" 2>/dev/null || :)
  case "$sl_pid" in
   ''|*[!0-9]*) rm -f "$STORE_LOCK/pid" 2>/dev/null || :; rmdir "$STORE_LOCK" 2>/dev/null || :; continue;;
  esac
  if ! kill -0 "$sl_pid" 2>/dev/null; then
   rm -f "$STORE_LOCK/pid" 2>/dev/null || :; rmdir "$STORE_LOCK" 2>/dev/null || :; continue
  fi
  sleep 1
  sl_i=$((sl_i + 1))
 done
 return 1
}

release_store_lock() {
 if [ "$STORE_LOCKED" = 1 ]; then
  rm -f "$STORE_LOCK/pid" 2>/dev/null || :
  rmdir "$STORE_LOCK" 2>/dev/null || :
  STORE_LOCKED=0
 fi
}

ctl_path_mtime() {
 stat -c '%Y' "$1" 2>/dev/null || stat -f '%m' "$1" 2>/dev/null || :
}
ctl_lock_release() {
 rm -f "$STATE/lock/pid" 2>/dev/null || :
 rmdir "$STATE/lock" 2>/dev/null || :
}
ctl_lock_fresh_empty() {
 [ -d "$STATE/lock" ] && [ ! -s "$STATE/lock/pid" ] || return 1
 clm=$(ctl_path_mtime "$STATE/lock"); cln=$(date +%s)
 case "$clm" in
  ''|*[!0-9]*) return 0;;
  *) [ $((cln - clm)) -lt 2 ];;
 esac
}
ctl_lock_active() {
 [ -d "$STATE/lock" ] || return 1
 clp=$(cat "$STATE/lock/pid" 2>/dev/null || :)
 case "$clp" in
  ''|*[!0-9]*)
   [ -z "$clp" ] && ctl_lock_fresh_empty && return 0
   return 1;;
 esac
 kill -0 "$clp" 2>/dev/null && return 0
 return 1
}
ctl_lock_reap() {
 [ -d "$STATE/lock" ] || return 1
 ctl_lock_guard=$STATE/.lock-reap
 if ! mkdir "$ctl_lock_guard" 2>/dev/null; then
  ctl_gr_pid=$(cat "$ctl_lock_guard/pid" 2>/dev/null || :)
  ctl_gr_stale=0
  case "$ctl_gr_pid" in ''|*[!0-9]*) ctl_gr_stale=1;; *) kill -0 "$ctl_gr_pid" 2>/dev/null || ctl_gr_stale=1;; esac
  if [ "$ctl_gr_stale" = 1 ]; then
   ctl_gr_m=$(ctl_path_mtime "$ctl_lock_guard"); ctl_gr_n=$(date +%s)
   case "$ctl_gr_m" in
    ''|*[!0-9]*) :;;
    *) [ $((ctl_gr_n - ctl_gr_m)) -lt 2 ] || { rm -f "$ctl_lock_guard/pid" 2>/dev/null || :; rmdir "$ctl_lock_guard" 2>/dev/null || :; };;
   esac
  fi
  return 1
 fi
 printf '%s\n' "$$" > "$ctl_lock_guard/pid"
 if ctl_lock_busy; then
  rm -f "$ctl_lock_guard/pid" 2>/dev/null || :
  rmdir "$ctl_lock_guard" 2>/dev/null || :
  return 1
 fi
 [ ! -d "$STATE/lock" ] || ctl_lock_release
 rm -f "$ctl_lock_guard/pid" 2>/dev/null || :
 rmdir "$ctl_lock_guard" 2>/dev/null || :
 return 0
}
ctl_lock_busy() {
 ctl_lock_active && return 0
 [ -d "$STATE/lock" ] || return 1
 ctl_lock_reap >/dev/null 2>&1 || :
 ctl_lock_active
}
acquire_ctl_lock() {
 mkdir -p "$STATE" 2>/dev/null || :
 if mkdir "$STATE/lock" 2>/dev/null; then
  printf '%s\n' "$$" > "$STATE/lock/pid"
  CTL_LOCKED=1
  return 0
 fi
 ctl_lock_busy && return 1
 mkdir "$STATE/lock" 2>/dev/null || return 1
 printf '%s\n' "$$" > "$STATE/lock/pid"
 CTL_LOCKED=1
 return 0
}
release_ctl_lock() {
 if [ "$CTL_LOCKED" = 1 ]; then
  ctl_lock_release
  CTL_LOCKED=0
 fi
}

cleanup_round_runtime() {
 rm -f "$ACTIVE_DIR"/round.* "$LIVE_DIR"/round.* 2>/dev/null || :
}

cleanup_run() {
 if [ -n "$CHILD_PIDS" ]; then
  for cp in $CHILD_PIDS; do kill "$cp" 2>/dev/null || :; done
  CHILD_PIDS=''
 fi
 if [ -n "$TMP_RUN" ]; then
  rm -f "$TMP_RUN"/* 2>/dev/null || :
  rmdir "$TMP_RUN" 2>/dev/null || :
  TMP_RUN=''
 fi
 if [ "$ROUND_ACTIVE" = 1 ]; then
  cleanup_round_runtime
  write_state 0 "$ROUND_STARTED" "$(now_epoch)" 0 "$ROUND_TOTAL" '测速中断'
  ROUND_ACTIVE=0
 fi
 release_store_lock
 release_lock
}

on_signal() {
 trap '' HUP INT TERM
 cleanup_run
 exit 1
}

install_run_traps() {
 trap cleanup_run EXIT
 trap on_signal HUP INT TERM
}

prune_runtime_files() {
 pr_now=$(date +%s)
 for af in "$ACTIVE_DIR"/single.*; do
  [ -f "$af" ] || continue
  ap=${af##*.}
  case "$ap" in ''|*[!0-9]*) rm -f "$af" 2>/dev/null || :; continue;; esac
  kill -0 "$ap" 2>/dev/null || rm -f "$af" 2>/dev/null || :
 done
 if ! lock_busy; then
  for rf in "$ACTIVE_DIR"/round.* "$LIVE_DIR"/round.*; do
   [ -f "$rf" ] || continue
   rm_ts=$(stat -c '%Y' "$rf" 2>/dev/null) || rm_ts=$(stat -f '%m' "$rf" 2>/dev/null) || rm_ts=$pr_now
   case "$rm_ts" in ''|*[!0-9]*) rm_ts=$pr_now;; esac
   [ $((pr_now - rm_ts)) -lt 5 ] || rm -f "$rf" 2>/dev/null || :
  done
 fi
 for lf in "$LIVE_DIR"/single.*; do
  [ -f "$lf" ] || continue
  lp=${lf##*.}
  case "$lp" in ''|*[!0-9]*) rm -f "$lf" 2>/dev/null || :; continue;; esac
  kill -0 "$lp" 2>/dev/null && continue
  lm=$(stat -c '%Y' "$lf" 2>/dev/null) || lm=$(stat -f '%m' "$lf" 2>/dev/null) || lm=$pr_now
  case "$lm" in ''|*[!0-9]*) lm=$pr_now;; esac
  [ $((pr_now - lm)) -lt 5 ] || rm -f "$lf" 2>/dev/null || :
 done
}

write_cron() {
 wc_enabled=$(score_enabled); wc_sec=$(score_interval_sec)
 tmp=$(mktemp "${CRON}.XXXXXX") || return 1
 if [ -f "$CRON" ]; then
  sed '/# singbox-score-managed$/d' "$CRON" > "$tmp" || return 1
 else
  : > "$tmp"
 fi
 if [ "$wc_enabled" = 1 ]; then
  case "$wc_sec" in
   15)
    printf '* * * * * /usr/libexec/singbox/score.sh scheduled >/dev/null 2>&1 # singbox-score-managed\n' >> "$tmp"
    for wc_off in 15 30 45; do
     printf '* * * * * sleep %s; /usr/libexec/singbox/score.sh scheduled >/dev/null 2>&1 # singbox-score-managed\n' "$wc_off" >> "$tmp"
    done;;
   30)
    printf '* * * * * /usr/libexec/singbox/score.sh scheduled >/dev/null 2>&1 # singbox-score-managed\n' >> "$tmp"
    printf '* * * * * sleep 30; /usr/libexec/singbox/score.sh scheduled >/dev/null 2>&1 # singbox-score-managed\n' >> "$tmp";;
   60) wc_expr='* * * * *';;
   300) wc_expr='*/5 * * * *';;
   600) wc_expr='*/10 * * * *';;
   900) wc_expr='*/15 * * * *';;
   1800) wc_expr='*/30 * * * *';;
   3600) wc_expr='0 * * * *';;
   *) wc_expr='* * * * *';;
  esac
  case "$wc_sec" in
   15|30) :;;
   *) printf '%s /usr/libexec/singbox/score.sh scheduled >/dev/null 2>&1 # singbox-score-managed\n' "$wc_expr" >> "$tmp";;
  esac
 fi
 chmod 600 "$tmp" 2>/dev/null || :
 mv -f "$tmp" "$CRON" || return 1
 /etc/init.d/cron reload >/dev/null 2>&1 || :
 return 0
}

cmd_init() {
 ensure_dirs
 acquire_ctl_lock || exit 0
 trap release_ctl_lock EXIT
 trap 'release_ctl_lock; exit 1' HUP INT TERM
 "$UCI" -q get singbox.score >/dev/null 2>&1 || "$UCI" set singbox.score=score 2>/dev/null || :
 [ -n "$(sget enabled)" ] || "$UCI" set singbox.score.enabled=0 2>/dev/null || :
 if [ ! -f "$SCORE_DIR/.master-default-off" ]; then
  "$UCI" set singbox.score.enabled=0 2>/dev/null || :
  : > "$SCORE_DIR/.master-default-off" 2>/dev/null || :
  chmod 600 "$SCORE_DIR/.master-default-off" 2>/dev/null || :
 fi
 [ -n "$(sget url)" ] || "$UCI" set "singbox.score.url=$DEFAULT_URL" 2>/dev/null || :
 [ -n "$(sget timeout_ms)" ] || "$UCI" set singbox.score.timeout_ms=$DEFAULT_TIMEOUT 2>/dev/null || :
 valid_clock "$(sget start_time)" || "$UCI" set "singbox.score.start_time=$DEFAULT_START_TIME" 2>/dev/null || :
 valid_clock "$(sget end_time)" || "$UCI" set "singbox.score.end_time=$DEFAULT_END_TIME" 2>/dev/null || :
 if ! valid_interval "$(sget interval_sec)"; then
  iv=$DEFAULT_INTERVAL_SEC
  case "$(sget interval_min)" in
   1) iv=60;;
   5) iv=300;;
   10) iv=600;;
   15) iv=900;;
   30) iv=1800;;
   60) iv=3600;;
  esac
  "$UCI" set singbox.score.interval_sec=$iv 2>/dev/null || :
 fi
 if [ ! -f "$SCORE_DIR/.threads-default-1" ]; then
  [ "$(sget threads)" = 2 ] && "$UCI" set singbox.score.threads=1 2>/dev/null || :
  : > "$SCORE_DIR/.threads-default-1" 2>/dev/null || :
  chmod 600 "$SCORE_DIR/.threads-default-1" 2>/dev/null || :
 fi
 [ -n "$(sget threads)" ] || "$UCI" set singbox.score.threads=$DEFAULT_THREADS 2>/dev/null || :
 "$UCI" commit singbox >/dev/null 2>&1 || :
 chmod 600 /etc/config/singbox 2>/dev/null || :
 write_cron || :
 release_ctl_lock
}

emit_meta() {
 em_out=$1; em_tag=$2; em_srv=$3; em_port=$4; em_uid=$5; em_type=$6
 em_name=$(json_tsv_escape "$em_tag")
 em_srv=$(tsv_safe "$em_srv")
 em_port=$(tsv_safe "$em_port")
 em_uid=$(tsv_safe "$em_uid")
 em_type=$(tsv_safe "$em_type")
 em_probe=$(urlencode "$em_tag")
 printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$em_name" "$em_srv" "$em_port" "$em_uid" "$em_type" "$em_probe" >> "$em_out"
}

build_meta() {
 rid=$(running_id)
 [ -n "$rid" ] || return 1
 cfg=$CONFIGS/$rid.json
 [ -f "$cfg" ] && [ ! -L "$cfg" ] || return 1
 sig="v4:$rid:$(file_sig "$cfg"):$(file_digest "$cfg")"
 old=$(cat "$META_SIG" 2>/dev/null || :)
 if [ -f "$META" ] && [ "$old" = "$sig" ]; then return 0; fi
 tmp="$SCORE_DIR/.meta.$$"
 : > "$tmp" || return 1
 i=0
 while [ "$i" -lt 1000 ]; do
  tag=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].tag" 2>/dev/null) || break
  [ -n "$tag" ] || break
  typ=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].type" 2>/dev/null || :)
  case "$typ" in
   ''|selector|urltest|direct|block|dns) i=$((i+1)); continue;;
  esac
  srv=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].server" 2>/dev/null || :)
  port=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].server_port" 2>/dev/null || :)
  if [ -n "$srv" ] && [ -n "$port" ]; then
   uid=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].uuid" 2>/dev/null || :)
   [ -n "$uid" ] || uid=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].password" 2>/dev/null || :)
   [ -n "$uid" ] || uid=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].peer_public_key" 2>/dev/null || :)
   [ -n "$uid" ] || uid=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].auth_str" 2>/dev/null || :)
   [ -n "$uid" ] || uid=$(jsonfilter -i "$cfg" -e "@.outbounds[$i].username" 2>/dev/null || :)
   [ -n "$uid" ] || uid="$typ:$srv:$port"
   emit_meta "$tmp" "$tag" "$srv" "$port" "$uid" "$typ"
  fi
  i=$((i+1))
 done
 j=0
 while [ "$j" -lt 256 ]; do
  tag=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].tag" 2>/dev/null) || break
  [ -n "$tag" ] || break
  typ=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].type" 2>/dev/null || :)
  case "$typ" in
   ''|direct|block|dns) j=$((j+1)); continue;;
  esac
  srv=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].peers[0].address" 2>/dev/null || :)
  [ -n "$srv" ] || srv=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].server" 2>/dev/null || :)
  [ -n "$srv" ] || srv=$tag
  port=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].peers[0].port" 2>/dev/null || :)
  [ -n "$port" ] || port=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].server_port" 2>/dev/null || :)
  [ -n "$port" ] || port=0
  uid=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].peers[0].public_key" 2>/dev/null || :)
  [ -n "$uid" ] || uid=$(jsonfilter -i "$cfg" -e "@.endpoints[$j].public_key" 2>/dev/null || :)
  [ -n "$uid" ] || uid="$typ:$srv:$port"
  emit_meta "$tmp" "$tag" "$srv" "$port" "$uid" "$typ"
  j=$((j+1))
 done
 mv -f "$tmp" "$META" || return 1
 printf '%s\n' "$sig" > "$META_SIG"
 return 0
}

refresh_nodes() {
 acquire_store_lock || return 1
 refresh_nodes_inner "$@"
 rn_rc=$?
 release_store_lock
 return "$rn_rc"
}

refresh_nodes_inner() {
 rn_api=$1
 rn_tmp=$2
 rn_cid=$(running_id)
 [ -n "$rn_cid" ] || return 1
 rn_cname=$(tsv_safe "$(profile_name "$rn_cid")")
 build_meta || return 1
 : > "$rn_tmp/api.tsv"
 rn_i=0
 while [ "$rn_i" -lt 2000 ]; do
  rn_tag=$(jsonfilter -i "$rn_api" -e "@.outbounds[$rn_i].tag" 2>/dev/null) || break
  [ -n "$rn_tag" ] || break
  rn_type=$(jsonfilter -i "$rn_api" -e "@.outbounds[$rn_i].type" 2>/dev/null || :)
  case "$rn_type" in
   ''|selector|urltest|direct|block|dns) rn_i=$((rn_i+1)); continue;;
  esac
  printf '%s\t%s\t%s\n' "$(json_tsv_escape "$rn_tag")" "$(json_tsv_escape "$rn_type")" "$(urlencode "$rn_tag")" >> "$rn_tmp/api.tsv"
  rn_i=$((rn_i+1))
 done
 [ -s "$rn_tmp/api.tsv" ] || return 1
 if [ ! -f "$SCORE_DIR/.history-keyed" ]; then
  {
   printf 'MAP\n'
   [ -f "$NODES" ] && cat "$NODES"
   printf 'ENDMAP\n'
  } > "$rn_tmp/hmap.in"
  for hf in "$HIST_DIR"/20*.tsv; do
   [ -f "$hf" ] || continue
   awk -F '\t' -v cur_cid="$rn_cid" '
    BEGIN { OFS = "\t" }
    $0 == "MAP" { mode = 1; next }
    $0 == "ENDMAP" { mode = 0; next }
    mode == 1 {
     if (NF == 12) { key = $1; srv = $3; cid = $10 }
     else if (NF == 11) { key = $1; srv = $3; cid = $9 }
     else if (NF >= 4) { key = $1; srv = $3; cid = cur_cid }
     else next
     if (key != "" && srv != "" && cid != "") hmap[cid SUBSEP srv] = key
     next
    }
    {
     if (NF < 6) next
     srv = $2; hcid = (NF >= 7 && $7 != "") ? $7 : cur_cid
     if ((hcid SUBSEP srv) in hmap) $2 = hmap[hcid SUBSEP srv]
     if (NF < 7) { $7 = hcid; NF = 7 }
     print
    }
   ' "$rn_tmp/hmap.in" "$hf" > "$rn_tmp/hist.new" || return 1
   if [ -s "$rn_tmp/hist.new" ]; then
    mv -f "$rn_tmp/hist.new" "$hf" || return 1
   else
    rm -f "$hf" "$rn_tmp/hist.new" || return 1
   fi
  done
  : > "$SCORE_DIR/.history-keyed" 2>/dev/null || :
  chmod 600 "$SCORE_DIR/.history-keyed" 2>/dev/null || :
 fi
 {
  printf 'OLD\n'
  [ -f "$NODES" ] && cat "$NODES"
  printf 'API\n'
  cat "$rn_tmp/api.tsv"
  printf 'META\n'
  cat "$META"
 } > "$rn_tmp/sync.in"
 RN_CNAME="$rn_cname" RN_CID="$rn_cid" awk -F '\t' -v now="$(now_epoch)" -v outnodes="$rn_tmp/nodes.new" -v outpresent="$rn_tmp/present.tsv" '
  function jesc(s) { gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); gsub(/\r/, "\\r", s); gsub(/\t/, "\\t", s); return s }
  function pick_old(uuid, srv, probe,   n, i, k, best) {
   n = ocnt[uuid] + 0
   for (i = 1; i <= n; i++) {
    k = olist[uuid, i]
    if (o_used[k]) continue
    if (o_probe[k] == probe && o_srv[k] == srv) return k
    if (o_srv[k] == srv && !best) best = k
   }
   if (best) return best
   for (i = 1; i <= n; i++) {
    k = olist[uuid, i]
    if (!o_used[k]) return k
   }
   return 0
  }
  BEGIN { cur_cname = ENVIRON["RN_CNAME"]; cur_cid = ENVIRON["RN_CID"] }
  $0 == "OLD" { mode = 1; next }
  $0 == "API" { mode = 2; next }
  $0 == "META" { mode = 3; next }
  NF == 0 { next }
  mode == 1 {
   if (NF == 11) {
    key = $1; uuid = $2; srv = $3; port = $4; name = $5; seen = $7; type = $8; cid = $9; cname = $10; probe = $11
   } else if (NF == 12) {
    key = $1; uuid = $2; srv = $3; port = $4; name = $5; seen = $8; type = $9; cid = $10; cname = $11; probe = $12
   } else next
   old_n++
   if (cid == "") cid = cur_cid
   if (cname == "") cname = cur_cname
   o_key[old_n] = key; o_uuid[old_n] = uuid; o_srv[old_n] = srv; o_port[old_n] = port
   o_name[old_n] = name; o_seen[old_n] = seen; o_type[old_n] = type
   o_cid[old_n] = cid; o_cname[old_n] = cname; o_probe[old_n] = probe
   usedkey[key] = 1
   if (cid == cur_cid && uuid != "") {
    ocnt[uuid]++
    olist[uuid, ocnt[uuid]] = old_n
   }
   next
  }
  mode == 2 {
   api_n++
   a_name[api_n] = $1; a_type[api_n] = $2; a_probe[api_n] = $3
   next
  }
  mode == 3 {
   if ($1 == "" || ($1 in m_seen)) next
   m_seen[$1] = 1; m_srv[$1] = $2; m_port[$1] = $3; m_uuid[$1] = jesc($4)
   next
  }
  END {
   for (i = 1; i <= api_n; i++) {
    name = a_name[i]; probe = a_probe[i]
    if (name == "" || probe == "") continue
    if (!(name in m_seen)) continue
    uuid = (m_uuid[name] != "") ? m_uuid[name] : probe
    srv = m_srv[name]
    port = m_port[name]
    oi = pick_old(uuid, srv, probe)
    if (oi) {
     key = o_key[oi]; o_used[oi] = 1
    } else {
     key = uuid
     if (key in usedkey) {
      suf = (srv != "") ? srv : probe
      key = uuid "@" suf
      if (key in usedkey) key = uuid "#" suf
      if (key in usedkey) key = uuid "#" probe
      if (key in usedkey) {
       base = uuid "#" suf; suffix = 2
       key = base "#" suffix
       while (key in usedkey) { suffix++; key = base "#" suffix }
      }
     }
     usedkey[key] = 1
    }
    printf "%s\t%s\t%s\t%s\t%s\t1\t%s\t%s\t%s\t%s\t%s\n", key, uuid, srv, port, name, now, a_type[i], cur_cid, cur_cname, probe > outnodes
    printf "%s\t%s\n", key, probe > outpresent
   }
   for (i = 1; i <= old_n; i++) {
    if (o_used[i]) continue
    printf "%s\t%s\t%s\t%s\t%s\t0\t%s\t%s\t%s\t%s\t%s\n", o_key[i], o_uuid[i], o_srv[i], o_port[i], o_name[i], o_seen[i], o_type[i], o_cid[i], o_cname[i], o_probe[i] > outnodes
   }
   close(outnodes); close(outpresent)
  }' "$rn_tmp/sync.in" || return 1
 mv -f "$rn_tmp/nodes.new" "$NODES" || return 1
 return 0
}

fetch_outbounds() {
 fo_out=$1
 "$UC" "$PROBE_API_UC" outbounds "$PROBE_API_BASE" "$PROBE_API_SECRET" > "$fo_out" 2>/dev/null || return 1
 [ -s "$fo_out" ] || return 1
 grep -q '"outbounds"' "$fo_out" 2>/dev/null || return 1
 return 0
}

probe_node() {
 p_key=$1; p_probe=$2
 p_ok=0; p_ff=0; p_to=0; p_delays=''
 if [ -n "${PROBE_STOP_FILE:-}" ] && [ -f "$PROBE_STOP_FILE" ]; then
  return 3
 fi
 p_res=$("$UC" "$PROBE_API_UC" await "$PROBE_API_BASE" "$PROBE_API_SECRET" "$p_probe" "$TEST_TIMEOUT" 2>/dev/null)
 p_rc=$?
 [ "$p_rc" -eq 0 ] || return 2
 for p_tok in $p_res; do
  case "$p_tok" in
   F) p_ff=$((p_ff + 1));;
   T) p_to=$((p_to + 1));;
   ''|*[!0-9]*) return 2;;
   0) p_ff=$((p_ff + 1));;
   *) p_ok=$((p_ok + 1)); p_delays="$p_delays $p_tok";;
  esac
 done
 if [ "$p_ok" -gt 0 ]; then
  p_median=$(printf '%s\n' $p_delays | sort -n | awk '{ a[NR] = $1 } END { if (NR % 2 == 1) print a[(NR + 1) / 2]; else printf "%d", (a[NR / 2] + a[NR / 2 + 1]) / 2 + 0.5 }')
 else
  p_median='-'
 fi
 printf '%s\t%s\t%s\t%s\t%s\n' "$p_key" "$p_ok" "$p_median" "$p_ff" "$p_to"
}

prune_history() {
 ph_cutoff=$(epoch_date "$(( $(now_epoch) - RETENTION_DAYS * 86400 ))")
 for f in "$HIST_DIR"/20*.tsv; do
  [ -f "$f" ] || continue
  base=${f##*/}
  d=${base%.tsv}
  case "$d" in 20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]) :;; *) continue;; esac
  if awk -v d="$d" -v c="$ph_cutoff" 'BEGIN { exit !(d < c) }'; then rm -f "$f"; fi
 done
}

fail_round() {
 cleanup_round_runtime
 write_state 0 "${ROUND_STARTED:-0}" "$(now_epoch)" 0 "${ROUND_TOTAL:-0}" "$1"
 ROUND_ACTIVE=0
 fail "$1"
}

run_round() {
 rr_mode=${1:-manual}
 ensure_dirs
 if ! acquire_lock; then
  [ "$rr_mode" = scheduled ] && exit 0
  fail '测速正在进行中'
 fi
 install_run_traps
 if ctl_lock_busy; then
  [ "$rr_mode" = scheduled ] && exit 0
  fail_round '配置操作进行中，请稍后重试'
 fi
 [ -n "$(running_pid)" ] || fail_round '内核未运行'
 load_probe_api || fail_round '测速实例未就绪，请重启 SingBox 服务'
 TEST_TIMEOUT=$(score_timeout)
 TMP_RUN="$STATE/score.tmp.$$"
 mkdir "$TMP_RUN" 2>/dev/null || fail_round '创建临时目录失败'
 PROBE_STOP_FILE="$TMP_RUN/abort"
 fetch_outbounds "$TMP_RUN/outbounds.json" || fail_round '获取内核节点列表失败'
 refresh_nodes "$TMP_RUN/outbounds.json" "$TMP_RUN" || fail_round '同步节点失败'
 rr_cid=$(running_id)
 ROUND_STARTED=$(now_epoch)
 ROUND_TOTAL=$(wc -l < "$TMP_RUN/present.tsv" | tr -d ' ')
 [ -n "$ROUND_TOTAL" ] || ROUND_TOTAL=0
 if [ "$ROUND_TOTAL" -le 0 ]; then
  write_state 0 "$ROUND_STARTED" "$ROUND_STARTED" 0 0 '暂无可测速节点'
  ROUND_ACTIVE=0
  exit 0
 fi
 ROUND_ACTIVE=1
 mkdir -p "$ACTIVE_DIR" "$LIVE_DIR" 2>/dev/null || :
 rm -f "$ACTIVE_DIR"/round.* "$LIVE_DIR"/round.* "$LIVE_DIR"/single.* 2>/dev/null || :
 prune_runtime_files
 write_state 1 "$ROUND_STARTED" 0 0 "$ROUND_TOTAL" ''
 rr_threads=$(score_threads)
 rr_w=1
 while [ "$rr_w" -le "$rr_threads" ]; do
  : > "$TMP_RUN/work.$rr_w.tsv"
  rr_w=$((rr_w + 1))
 done
 rr_idx=0
 while IFS="$(printf '\t')" read -r rr_key rr_probe; do
  [ -n "$rr_key" ] && [ -n "$rr_probe" ] || continue
  rr_idx=$((rr_idx + 1))
  rr_w=$(( (rr_idx - 1) % rr_threads + 1 ))
  printf '%s\t%s\t%s\n' "$rr_idx" "$rr_key" "$rr_probe" >> "$TMP_RUN/work.$rr_w.tsv"
 done < "$TMP_RUN/present.tsv"
 rr_worker_pids=''
 rr_w=1
 while [ "$rr_w" -le "$rr_threads" ]; do
  (
   w_out="$TMP_RUN/worker.$rr_w.out"
   w_live="$LIVE_DIR/round.$rr_w"
   : > "$w_out"
   : > "$w_live"
   while IFS="$(printf '\t')" read -r w_seq w_key w_probe; do
    [ -n "$w_key" ] && [ -n "$w_probe" ] || continue
    [ ! -f "$TMP_RUN/abort" ] || break
    printf '%s\n' "$w_key" > "$ACTIVE_DIR/round.$rr_w"
    w_line=$(probe_node "$w_key" "$w_probe")
    w_rc=$?
    if [ "$w_rc" -ne 0 ]; then
     if [ "$w_rc" -eq 2 ]; then
      printf '%s\n' '测速实例不可达或鉴权失败，已中止本轮测速' > "$TMP_RUN/worker.$rr_w.err"
      : > "$TMP_RUN/abort"
     fi
     break
    fi
    w_ts=$(now_epoch)
    printf '%s\t%s\t%s\n' "$w_ts" "$w_line" "$rr_cid" >> "$w_live"
    : > "$ACTIVE_DIR/round.$rr_w"
    printf '%s\t%s\n' "$w_seq" "$w_line" >> "$w_out"
    bump_progress
   done < "$TMP_RUN/work.$rr_w.tsv"
  ) &
  rr_worker_pids="$rr_worker_pids $!"
  rr_w=$((rr_w + 1))
 done
 CHILD_PIDS="$CHILD_PIDS$rr_worker_pids"
 for rr_pid in $rr_worker_pids; do
  wait "$rr_pid" 2>/dev/null || :
 done
 if [ -f "$TMP_RUN/abort" ]; then
  rr_err=$(cat "$TMP_RUN"/worker.*.err 2>/dev/null | head -n 1)
  [ -n "$rr_err" ] || rr_err='测速实例异常，已中止本轮测速'
  fail_round "$rr_err"
 fi
 CHILD_PIDS=''
 cat "$TMP_RUN"/worker.*.out 2>/dev/null | sort -n -k1,1 > "$TMP_RUN/results.seq.tsv"
 acquire_store_lock || fail_round '存储繁忙，请稍后重试'
 rr_ts=$(now_epoch)
 rr_day=$(epoch_date "$rr_ts")
 rr_hist="$HIST_DIR/$rr_day.tsv"
 while IFS="$(printf '\t')" read -r _ rr_key rr_ok rr_med rr_ff rr_to; do
  [ -n "$rr_key" ] || continue
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$rr_ts" "$rr_key" "$rr_ok" "$rr_med" "$rr_ff" "$rr_to" "$rr_cid" >> "$rr_hist"
 done < "$TMP_RUN/results.seq.tsv"
 prune_history
 release_store_lock
 ROUND_ACTIVE=0
 write_state 0 "$ROUND_STARTED" "$(now_epoch)" "$ROUND_TOTAL" "$ROUND_TOTAL" ''
 rm -f "$LIVE_DIR"/round.* "$ACTIVE_DIR"/round.* 2>/dev/null || :
 exit 0
}

cmd_run_async() {
 ensure_dirs
 [ "$(score_enabled)" = 1 ] || fail '节点评分已关闭，请先开启总开关'
 [ -n "$(running_pid)" ] || fail '内核未运行'
 ctl_lock_busy && fail '配置操作进行中，请稍后重试'
 lock_busy && fail '测速正在进行中'
 load_probe_api || fail '测速实例未就绪，请重启 SingBox 服务'
 ( "$0" run >"$STATE/score.worker.log" 2>&1 </dev/null & )
 printf '{"ok":true,"started":true}\n'
}

count_nodes() {
 if [ -f "$NODES" ] && [ -s "$NODES" ]; then
  read -r COUNT_TOTAL COUNT_PRESENT COUNT_MISSING <<EOF
$(awk -F '\t' '
  NF == 11 { t++; if ($6 + 0 == 1) p++; else m++; next }
  NF == 12 { t++; if ($7 + 0 == 1) p++; else m++ }
  END { printf "%d %d %d", t, p, m }
 ' "$NODES")
EOF
 else
  COUNT_TOTAL=0; COUNT_PRESENT=0; COUNT_MISSING=0
 fi
}

cmd_sync() {
 ensure_dirs
 [ -n "$(running_pid)" ] || fail '内核未运行'
 ctl_lock_busy && fail '配置操作进行中，请稍后重试'
 load_probe_api || fail '测速实例未就绪，请重启 SingBox 服务'
 acquire_store_lock || fail '存储繁忙，请稍后重试'
 install_run_traps
 TMP_RUN="$STATE/score.tmp.$$"
 mkdir "$TMP_RUN" 2>/dev/null || fail '创建临时目录失败'
 fetch_outbounds "$TMP_RUN/outbounds.json" || fail '获取内核节点列表失败'
 refresh_nodes_inner "$TMP_RUN/outbounds.json" "$TMP_RUN" || fail '同步节点失败'
 count_nodes
 printf '{"ok":true,"total":%s,"present":%s,"missing":%s}\n' "$COUNT_TOTAL" "$COUNT_PRESENT" "$COUNT_MISSING"
}

cmd_delete_missing() {
 ensure_dirs
 ctl_lock_busy && fail '配置操作进行中，请稍后重试'
 if [ ! -f "$NODES" ] || [ ! -s "$NODES" ]; then
  printf '{"ok":true,"deleted":0}\n'
  return 0
 fi
 acquire_store_lock || fail '存储繁忙，请稍后重试'
 install_run_traps
 TMP_RUN="$SCORE_DIR/.delete.$$"
 mkdir "$TMP_RUN" 2>/dev/null || fail '创建临时目录失败'
 awk -F '\t' '
  function node_present() { return (NF == 11) ? $6 : ((NF == 12) ? $7 : 1) }
  (NF == 11 || NF == 12) && node_present() + 0 == 0 { print $1 }
 ' "$NODES" > "$TMP_RUN/del.keys"
 dm_n=$(wc -l < "$TMP_RUN/del.keys" | tr -d ' ')
 [ -n "$dm_n" ] || dm_n=0
 if [ "$dm_n" -gt 0 ]; then
  awk -F '\t' '
   function node_present() { return (NF == 11) ? $6 : ((NF == 12) ? $7 : 1) }
   NF != 11 && NF != 12 { print; next }
   node_present() + 0 == 1 { print }
  ' "$NODES" > "$TMP_RUN/nodes.new" || fail '清理失败'
  for f in "$HIST_DIR"/20*.tsv; do
   [ -f "$f" ] || continue
   awk -F '\t' 'NR == FNR { del[$1] = 1; next } !(NF >= 2 && ($2 in del)) { print }' "$TMP_RUN/del.keys" "$f" > "$TMP_RUN/hist.new" 2>/dev/null || fail '清理失败'
   if [ -s "$TMP_RUN/hist.new" ]; then
    mv -f "$TMP_RUN/hist.new" "$f" || fail '清理失败'
   else
    rm -f "$f" "$TMP_RUN/hist.new" || fail '清理失败'
   fi
  done
  mv -f "$TMP_RUN/nodes.new" "$NODES" || fail '清理失败'
  rm -f "$STATE"/score.cache.* 2>/dev/null || :
 fi
 printf '{"ok":true,"deleted":%s}\n' "$dm_n"
}

cmd_test_node() {
 tn_arg=${1:-}
 [ -n "$tn_arg" ] && [ ${#tn_arg} -le 2048 ] || fail '节点无效'
 ! printf '%s' "$tn_arg" | LC_ALL=C grep -q '[[:cntrl:]]' || fail '节点无效'
 ensure_dirs
 [ "$(score_enabled)" = 1 ] || fail '节点评分已关闭，请先开启总开关'
 [ -n "$(running_pid)" ] || fail '内核未运行'
 ctl_lock_busy && fail '配置操作进行中，请稍后重试'
 load_probe_api || fail '测速实例未就绪，请重启 SingBox 服务'
 [ -f "$NODES" ] && [ -s "$NODES" ] || fail '节点不存在或已失效'
 if awk -F '\t' 'NF && NF != 11 && NF != 12 { bad = 1; exit } END { exit !bad }' "$NODES"; then
  fail '节点数据已过期，请先同步节点'
 fi
 tn_key=$(TN_ARG="$tn_arg" awk -F '\t' '
  BEGIN { s = ENVIRON["TN_ARG"]; hit = ""; srvhit = ""; cnt = 0 }
  NF == 11 { k = $1; srv = $3; pr = $6 }
  NF == 12 { k = $1; srv = $3; pr = $7 }
  NF != 11 && NF != 12 { next }
  k == s { if (pr + 0 != 1) { cnt = -2; exit } hit = k; cnt = -1; exit }
  pr + 0 != 1 { next }
  srv == s { srvhit = k; cnt++ }
  END {
   if (cnt == -1) print hit
   else if (cnt == 1) print srvhit
  }' "$NODES" 2>/dev/null || :)
 [ -n "$tn_key" ] || fail '节点不存在或已失效'
 tn_probe=$(TN_KEY="$tn_key" awk -F '\t' '
  BEGIN { s = ENVIRON["TN_KEY"] }
  NF == 11 && $1 == s && $6 + 0 == 1 { print $11; exit }
  NF == 12 && $1 == s && $7 + 0 == 1 { print $12; exit }
 ' "$NODES" 2>/dev/null || :)
 [ -n "$tn_probe" ] || fail '节点数据已过期，请先同步节点'
 prune_runtime_files
 if grep -F -x -q "$tn_key" "$ACTIVE_DIR"/* 2>/dev/null; then
  printf '{"ok":true,"started":false}\n'
  return 0
 fi
 ( "$0" test-one "$tn_key" >/dev/null 2>&1 </dev/null & )
 printf '{"ok":true,"started":true}\n'
}

cmd_test_one() {
 to_key=${1:-}
 [ -n "$to_key" ] || exit 0
 ensure_dirs
 ctl_lock_busy && exit 0
 to_info=$(TO_KEY="$to_key" awk -F '\t' '
  BEGIN { s = ENVIRON["TO_KEY"] }
  NF == 11 && $1 == s && $6 + 0 == 1 { print $9 "|" $11; exit }
  NF == 12 && $1 == s && $7 + 0 == 1 { print $10 "|" $12; exit }
 ' "$NODES" 2>/dev/null || :)
 to_cid=${to_info%%|*}
 to_probe=${to_info#*|}
 [ "$to_info" != "$to_cid" ] && [ -n "$to_probe" ] || exit 0
 [ -n "$to_cid" ] || to_cid=$(running_id)
 TEST_TIMEOUT=$(score_timeout)
 mkdir -p "$ACTIVE_DIR" "$LIVE_DIR" 2>/dev/null || exit 0
 to_act="$ACTIVE_DIR/single.$$"
 TO_ACT=$to_act
 cleanup_test_one() {
  [ -z "${TO_ACT:-}" ] || rm -f "$TO_ACT" 2>/dev/null || :
  release_store_lock
 }
 trap cleanup_test_one EXIT
 trap 'cleanup_test_one; exit 1' HUP INT TERM
 printf '%s\n' "$to_key" > "$to_act"
 PROBE_STOP_FILE=''
 load_probe_api || exit 1
 to_line=$(probe_node "$to_key" "$to_probe")
 [ "$?" -eq 0 ] || exit 1
 ctl_lock_busy && exit 1
 to_ts=$(now_epoch)
 if acquire_store_lock; then
  to_day=$(epoch_date "$to_ts")
  printf '%s\t%s\t%s\n' "$to_ts" "$to_line" "$to_cid" >> "$HIST_DIR/$to_day.tsv"
  prune_history
  rm -f "$STATE"/score.cache.* 2>/dev/null || :
  release_store_lock
 fi
 printf '%s\t%s\t%s\n' "$to_ts" "$to_line" "$to_cid" >> "$LIVE_DIR/single.$$"
 exit 0
}

cmd_save_settings() {
 ss_enabled=${1:-}; ss_url=${2:-}; ss_timeout=${3:-}; ss_interval=${4:-}; ss_threads=${5:-}; ss_start=${6:-}; ss_end=${7:-}
 [ -n "$ss_threads" ] || ss_threads=$(score_threads)
 [ -n "$ss_start" ] || ss_start=$(score_start_time)
 [ -n "$ss_end" ] || ss_end=$(score_end_time)
 valid_bool "$ss_enabled" && valid_url "$ss_url" && valid_timeout "$ss_timeout" && valid_interval "$ss_interval" && valid_threads "$ss_threads" && valid_clock "$ss_start" && valid_clock "$ss_end" || fail '评分设置参数无效'
 acquire_ctl_lock || fail '操作繁忙，请稍后重试'
 trap release_ctl_lock EXIT
 trap 'release_ctl_lock; exit 1' HUP INT TERM
 ensure_dirs
 "$UCI" -q get singbox.score >/dev/null 2>&1 || "$UCI" set singbox.score=score 2>/dev/null || fail '无法保存评分设置'
 "$UCI" set "singbox.score.enabled=$ss_enabled"
 "$UCI" set "singbox.score.url=$ss_url"
 "$UCI" set "singbox.score.timeout_ms=$ss_timeout"
 "$UCI" set "singbox.score.interval_sec=$ss_interval"
 "$UCI" set "singbox.score.threads=$ss_threads"
 "$UCI" set "singbox.score.start_time=$ss_start"
 "$UCI" set "singbox.score.end_time=$ss_end"
 "$UCI" commit singbox || fail '无法保存评分设置'
 chmod 600 /etc/config/singbox 2>/dev/null || :
 write_cron || fail '更新定时任务失败'
 ok '评分设置已保存'
}

cmd_status() {
 st_now=$(now_epoch)
 st_start_time=$(score_start_time); st_end_time=$(score_end_time)
 st_in_window=false; score_in_window && st_in_window=true
 st_avail=false; st_probe=false; st_msg=''
 if [ -z "$(running_pid)" ]; then
  st_msg='内核未运行'
 elif load_probe_api; then
  st_avail=true; st_probe=true
 else
  st_msg='测速实例未就绪，请重启 SingBox 服务'
 fi
 st_running=0; st_started=0; st_finished=0; st_done=0; st_total=0; st_error=''
 if [ -f "$RUNTIME" ] && [ ! -L "$RUNTIME" ]; then
  st_running=$(jsonfilter -i "$RUNTIME" -e '@.running' 2>/dev/null || echo 0)
  st_started=$(jsonfilter -i "$RUNTIME" -e '@.started_at' 2>/dev/null || echo 0)
  st_finished=$(jsonfilter -i "$RUNTIME" -e '@.finished_at' 2>/dev/null || echo 0)
  st_done=$(jsonfilter -i "$RUNTIME" -e '@.done' 2>/dev/null || echo 0)
  st_total=$(jsonfilter -i "$RUNTIME" -e '@.total' 2>/dev/null || echo 0)
  st_error=$(jsonfilter -i "$RUNTIME" -e '@.error' 2>/dev/null || :)
 fi
 for v in st_running st_started st_finished st_done st_total; do
  eval "case \"\$$v\" in ''|*[!0-9]*) $v=0;; esac"
 done
 if [ "$st_running" = 1 ] && ! lock_busy; then
  st_finished=$(now_epoch); st_error='测速中断'; st_running=0
  write_state 0 "$st_started" "$st_finished" "$st_done" "$st_total" "$st_error"
 fi
 st_lr=$(last_round_ts); [ -n "$st_lr" ] || st_lr=0
 count_nodes
 prune_runtime_files
 st_active=$(for f in "$ACTIVE_DIR"/*; do
  [ -f "$f" ] || continue
  v=$(cat "$f" 2>/dev/null || :)
  [ -n "$v" ] && printf '%s\n' "$v"
 done | awk 'BEGIN { printf "[" } { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); if (n++) printf ","; printf "\"%s\"", $0 } END { printf "]" }')
 st_live=$(cat "$LIVE_DIR"/* 2>/dev/null | awk -F '\t' '
  function jesc(s) { gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); gsub(/\r/, "\\r", s); gsub(/\t/, "\\t", s); return s }
  BEGIN { printf "[" }
  NF >= 6 {
   if (n++) printf ","
   med = $4; if (med == "-" || med == "") med = "-1"
   if (NF >= 7 && $7 != "") printf "[\"%s\",%d,%d,%d,%d,%d,\"%s\"]", jesc($2), $3 + 0, med + 0, $5 + 0, $6 + 0, $1 + 0, jesc($7)
   else printf "[\"%s\",%d,%d,%d,%d,%d]", jesc($2), $3 + 0, med + 0, $5 + 0, $6 + 0, $1 + 0
  }
  END { printf "]" }')
 printf '{"ok":true,"now":%s,"available":%s,"probe_available":%s,"message":"%s","running":%s,"started_at":%s,"finished_at":%s,"done":%s,"total":%s,"error":"%s","last_round":%s,"enabled":%s,"url":"%s","timeout_ms":%s,"interval_sec":%s,"threads":%s,"start_time":"%s","end_time":"%s","in_window":%s,"total_nodes":%s,"present_nodes":%s,"missing_nodes":%s,"active":%s,"live":%s}\n' \
  "$st_now" "$st_avail" "$st_probe" "$(json_quote "$st_msg")" "$st_running" "$st_started" "$st_finished" "$st_done" "$st_total" \
  "$(json_quote "$st_error")" "$st_lr" "$(score_enabled)" "$(json_quote "$(score_url)")" "$(score_timeout)" "$(score_interval_sec)" "$(score_threads)" "$st_start_time" "$st_end_time" "$st_in_window" "$COUNT_TOTAL" "$COUNT_PRESENT" "$COUNT_MISSING" "$st_active" "$st_live"
}

cmd_data() {
 ensure_dirs
 dt_range=${1:-$RANGE_DEFAULT}
 case "$dt_range" in 3600|21600|86400|604800|2592000) :;; *) dt_range=$RANGE_DEFAULT;; esac
 case "$dt_range" in
  3600) dt_bucket=60;;
  21600) dt_bucket=180;;
  86400) dt_bucket=900;;
  604800) dt_bucket=3600;;
  *) dt_bucket=14400;;
 esac
 dt_now=$(now_epoch)
 dt_last=$(last_round_ts); [ -n "$dt_last" ] || dt_last=0
 if [ ! -f "$NODES" ] || [ ! -s "$NODES" ]; then
  printf '{"ok":true,"generated_at":%s,"range":%s,"bucket":%s,"last_round":0,"best_ready":false,"best_count":%s,"best_min_rounds":%s,"best_min_probes":%s,"best_keys":[],"nodes":[]}\n' "$dt_now" "$dt_range" "$dt_bucket" "$BEST_COUNT" "$BEST_MIN_ROUNDS" "$BEST_MIN_PROBES"
  return 0
 fi
 dt_rid=$(running_id)
 dt_cfg=''
 [ -z "$dt_rid" ] || dt_cfg=$(profile_name "$dt_rid")
 [ -n "$dt_cfg" ] || dt_cfg=$dt_rid
 dt_hsig=''
 for f in "$HIST_DIR"/20*.tsv; do
  [ -f "$f" ] && dt_hsig="$dt_hsig:${f##*/}:$(file_sig "$f")"
 done
 dt_tb=$((dt_now / 5))
 dt_sig="data-v5-$dt_range-$dt_tb-$(file_sig "$NODES")-$dt_last-$dt_hsig-$dt_rid-$dt_cfg"
 cache="$STATE/score.cache.$dt_range"
 if [ -f "$cache" ] && [ ! -L "$cache" ] && [ "$(head -n 1 "$cache" 2>/dev/null)" = "SIG $dt_sig" ]; then
  tail -n +2 "$cache"
  return 0
 fi
 set -- "$NODES"
 for f in "$HIST_DIR"/20*.tsv; do
  [ -f "$f" ] && set -- "$@" "$f"
 done
 out="$STATE/score.data.$$"
 DT_CFG="$dt_cfg" awk -F '\t' -v now="$dt_now" -v range="$dt_range" -v bucket="$dt_bucket" -v cur_cid="$dt_rid" -v best_min_rounds="$BEST_MIN_ROUNDS" -v best_min_probes="$BEST_MIN_PROBES" -v best_count="$BEST_COUNT" '
  function jesc(s) { gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); gsub(/\r/, "\\r", s); gsub(/\t/, "\\t", s); return s }
  function best_before(a, b) {
   if (na_scint[a] != na_scint[b]) return na_scint[a] > na_scint[b]
   if (na_avail[a] != na_avail[b]) return na_avail[a] > na_avail[b]
   if (na_avg[a] != na_avg[b]) {
    if (na_avg[a] < 0) return 0
    if (na_avg[b] < 0) return 1
    return na_avg[a] < na_avg[b]
   }
   if (nk[a] == nk[b]) return 0
   return nk[a] < nk[b]
  }
  BEGIN { cur_cfg = ENVIRON["DT_CFG"] }
  FNR == NR {
   if (NF != 11 && NF != 12) next
   n++
   if (NF == 11) {
    nk[n] = $1; nu[n] = $2; ns[n] = $3; np[n] = $4; nnm[n] = $5; npr[n] = $6; nls[n] = $7; nty[n] = $8; ncid[n] = $9; ncname[n] = $10; nprobe[n] = $11
   } else {
    nk[n] = $1; nu[n] = $2; ns[n] = $3; np[n] = $4; nnm[n] = $5; npr[n] = $7; nls[n] = $8; nty[n] = $9; ncid[n] = $10; ncname[n] = $11; nprobe[n] = $12
   }
   if (ncid[n] == "") ncid[n] = cur_cid
   if (ncname[n] == "") ncname[n] = cur_cfg
   idx[nk[n]] = n
   next
  }
  {
   if (NF < 2) next
   nkey = $2
   if (!(nkey in idx)) next
   ts = $1 + 0; ok = $3 + 0; med = $4; ff = $5 + 0; to = $6 + 0
   if (!(nkey in latest) || ts >= latest[nkey]) { latest[nkey] = ts; l_ok[nkey] = ok; l_med[nkey] = med; l_ff[nkey] = ff; l_to[nkey] = to }
   if (ts > all_latest) all_latest = ts
   if (ts < now - range) next
   rounds[nkey]++
   oksum[nkey] += ok
   probe[nkey] += ok + ff + to
   if (med != "-" && med != "") {
    hits[nkey]++
    dsum[nkey] += med
    dsumsq[nkey] += med * med
    if (hits[nkey] == 1 || med + 0 < dmin[nkey]) dmin[nkey] = med + 0
    if (hits[nkey] == 1 || med + 0 > dmax[nkey]) dmax[nkey] = med + 0
   }
   b = int(ts / bucket) * bucket
   bk = nkey SUBSEP b
   bprobe[bk] += ok + ff + to
   bok[bk] += ok
   if (med != "-" && med != "") { bhits[bk]++; bsum[bk] += med }
   if (!(nkey in bmin) || b < bmin[nkey]) bmin[nkey] = b
   if (!(nkey in bmax) || b > bmax[nkey]) bmax[nkey] = b
  }
  END {
   for (i = 1; i <= n; i++) {
    nkey = nk[i]
    ps_v = probe[nkey] + 0; os_v = oksum[nkey] + 0; hv = hits[nkey] + 0
    avail_v = (ps_v > 0) ? 100 * os_v / ps_v : -1
    avg_v = (hv > 0) ? dsum[nkey] / hv : -1
    lat = 0
    stab = 0
    if (avg_v >= 0) {
     lat = 100 - (avg_v > 100 ? (avg_v - 100) / 10 : 0)
     if (lat < 0) lat = 0
     variance = dsumsq[nkey] / hv - avg_v * avg_v
     if (variance < 0) variance = 0
     stab = 100 - sqrt(variance) * 0.5
     if (stab < 0) stab = 0
     if (stab > 100) stab = 100
    }
    score_v = (ps_v > 0) ? 0.65 * avail_v + 0.25 * lat + 0.10 * stab : -1
    if (score_v >= 0 && (nkey in latest) && l_ok[nkey] + 0 == 0) score_v -= 10
    if (score_v > 100) score_v = 100
    if (score_v < 0 && ps_v > 0) score_v = 0
    na_ps[i] = ps_v; na_os[i] = os_v
    na_avail[i] = avail_v; na_avg[i] = avg_v; na_score[i] = score_v
    na_scint[i] = (ps_v > 0) ? int(score_v + 0.5) : -1
    na_rounds[i] = rounds[nkey] + 0
    cfg_i = (ncid[i] == cur_cid && cur_cfg != "") ? cur_cfg : ncname[i]
    if (cfg_i == "") cfg_i = cur_cfg
    na_cfg[i] = cfg_i
    na_rank[i] = 0
   }
   m = 0
   for (i = 1; i <= n; i++) {
    if (npr[i] + 0 != 1) continue
    if (cur_cid != "" && ncid[i] != cur_cid) continue
    if (na_rounds[i] < best_min_rounds || na_ps[i] < best_min_probes) continue
    if (na_os[i] <= 0 || na_scint[i] < 0) continue
    cand[++m] = i
   }
   for (j = 2; j <= m; j++) {
    v = cand[j]
    k = j - 1
    while (k >= 1 && best_before(v, cand[k])) { cand[k + 1] = cand[k]; k-- }
    cand[k + 1] = v
   }
   best_ready = (m >= best_count)
   if (best_ready) {
    for (k = 1; k <= best_count; k++) na_rank[cand[k]] = k
   }
   printf "{\"ok\":true,\"generated_at\":%d,\"range\":%d,\"bucket\":%d,\"last_round\":%d,\"best_ready\":%s,\"best_count\":%d,\"best_min_rounds\":%d,\"best_min_probes\":%d,\"best_keys\":[", now, range, bucket, all_latest, (best_ready ? "true" : "false"), best_count, best_min_rounds, best_min_probes
   if (best_ready) {
    for (k = 1; k <= best_count; k++) {
     if (k > 1) printf ","
     printf "\"%s\"", nk[cand[k]]
    }
   }
   printf "],\"nodes\":["
   for (i = 1; i <= n; i++) {
    nkey = nk[i]
    if (i > 1) printf ","
    ps_v = na_ps[i]; os_v = na_os[i]
    avail_v = na_avail[i]; avg_v = na_avg[i]; score_v = na_score[i]
    stars = 0
    if (score_v >= 90) stars = 5
    else if (score_v >= 80) stars = 4
    else if (score_v >= 70) stars = 3
    else if (score_v >= 60) stars = 2
    else if (score_v > 0) stars = 1
    cur = "null"; curts = 0; cok = 0; cff = 0; cto = 0
    if (nkey in latest) {
     curts = latest[nkey]; cok = l_ok[nkey] + 0; cff = l_ff[nkey] + 0; cto = l_to[nkey] + 0
     if (l_med[nkey] != "-" && l_med[nkey] != "") cur = sprintf("%d", l_med[nkey] + 0)
    }
    printf "{\"key\":\"%s\",\"uuid\":\"%s\",\"server\":\"%s\",\"port\":\"%s\",\"name\":\"%s\",\"type\":\"%s\",\"config_name\":\"%s\",\"config_id\":\"%s\",\"present\":%d,\"current\":%s,\"current_ok\":%d,\"current_ff\":%d,\"current_to\":%d,\"current_ts\":%d,\"availability\":%s,\"avg\":%s,\"rounds\":%d,\"probes\":%d,\"ok_probes\":%d,\"score\":%s,\"stars\":%d,\"best\":%d,\"best_rank\":%d,\"series\":[", \
     nk[i], nu[i], jesc(ns[i]), jesc(np[i]), nnm[i], nty[i], jesc(na_cfg[i]), jesc(ncid[i]), npr[i] + 0, cur, cok, cff, cto, curts, \
     (avail_v >= 0 ? sprintf("%.1f", avail_v) : "null"), (avg_v >= 0 ? sprintf("%d", avg_v + 0.5) : "null"), \
     na_rounds[i], ps_v, os_v, (ps_v > 0 ? sprintf("%d", na_scint[i]) : "null"), stars, (na_rank[i] > 0 ? 1 : 0), na_rank[i]
    first = 1
    if (nkey in bmin) {
     for (b = bmin[nkey]; b <= bmax[nkey]; b += bucket) {
      bk = nkey SUBSEP b
      if (!(bk in bprobe)) continue
      if (!first) printf ","
      first = 0
      bp = bprobe[bk] + 0; bo = bok[bk] + 0; bh = bhits[bk] + 0
      bavg = (bh > 0) ? sprintf("%d", bsum[bk] / bh + 0.5) : "null"
      bav = (bp > 0) ? sprintf("%d", 100 * bo / bp + 0.5) : 0
      printf "[%d,%s,%d]", b, bavg, bav
     }
    }
    printf "]}"
   }
   printf "]}\n"
  }' "$@" > "$out" || { rm -f "$out"; fail '统计失败'; }
 tmpc="$STATE/.score-cache.$$"
 { printf 'SIG %s\n' "$dt_sig"; cat "$out"; } > "$tmpc" 2>/dev/null && mv -f "$tmpc" "$cache" 2>/dev/null || :
 cat "$out"
 rm -f "$out"
}

case "$ACTION" in
 init) cmd_init;;
 scheduled)
  [ "$(score_enabled)" = 1 ] || exit 0
  score_in_window || exit 0
  [ -n "$(running_pid)" ] || exit 0
  ctl_lock_busy && exit 0
  lock_busy && exit 0
  load_probe_api || exit 0
  run_round scheduled;;
 run) run_round manual;;
 run-async) cmd_run_async;;
 test-node) cmd_test_node "${1:-}";;
 test-one) cmd_test_one "${1:-}";;
 post-start)
  [ "$(score_enabled)" = 1 ] || exit 0
  ps_i=0
  while [ "$ps_i" -lt 20 ]; do
   if ! ctl_lock_busy; then
    "$0" sync >/dev/null 2>&1 && exit 0
   fi
   sleep 1
   ps_i=$((ps_i+1))
  done
  exit 0;;
 cron) ensure_dirs; write_cron || fail '更新定时任务失败'; ok '定时任务已更新';;
 sync) cmd_sync;;
 delete-missing) cmd_delete_missing;;
 status) cmd_status;;
 data) cmd_data "${1:-}";;
 save-settings) cmd_save_settings "${1:-}" "${2:-}" "${3:-}" "${4:-}" "${5:-}" "${6:-}" "${7:-}";;
 *) fail '不支持的操作';;
esac

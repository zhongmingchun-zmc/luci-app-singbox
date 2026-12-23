#!/bin/sh
# All mutating entry points share one lock. Never print user JSON, URLs or core diagnostics.
set -u
umask 077
BASE=${SB_BASE:-/etc/singbox}
CONFIGS=$BASE/configs
BACKUPS=$BASE/backups
STATE=${SB_STATE:-/var/run/singbox}
UCI=${SB_UCI:-uci}
CORE=${SB_CORE:-/usr/bin/sing-box}
INIT=${SB_INIT:-/etc/init.d/singbox}
SCORE=${SB_SCORE:-/usr/libexec/singbox/score.sh}
UC=${SB_UC:-/usr/bin/ucode}
PROBE_API_UC=${SB_PROBE_API_UC:-/usr/libexec/singbox/score-probe-api.uc}
PROBE_API_FILE=${SB_PROBE_API_FILE:-$STATE/score-probe.api}
CRON=${SB_CRON:-/etc/crontabs/root}
MAX=10485760
LOG_LINES=500
case "${SB_PROBE_WAIT_SEC:-20}" in ''|*[!0-9]*) PROBE_WAIT_SEC=20;; *) PROBE_WAIT_SEC=${SB_PROBE_WAIT_SEC:-20};; esac
ACTION=${1:-}
shift || :
SUB_INFO_PRESENT=0
SUB_UPLOAD=''
SUB_DOWNLOAD=''
SUB_TOTAL=''
SUB_EXPIRE=''

json_quote() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\r/\\r/g; s/\t/\\t/g' | tr -d '\n'; }
json_num_or_null() {
 jn_val=${1:-}
 case "$jn_val" in ''|*[!0-9]*) printf 'null'; return 0;; esac
 [ ${#jn_val} -le 18 ] || { printf 'null'; return 0; }
 printf '%s' "$jn_val"
}
json_file_string() {
 [ -f "$1" ] || { printf '""'; return; }
 trail=0
 [ "$(tail -c 1 "$1" | wc -l)" -eq 1 ] && trail=1
 printf '"'
 tr -d '\000-\010\013\014\016-\037\177' < "$1" |
  sed 's/\\/\\\\/g; s/"/\\"/g; s/\r/\\r/g; s/\t/\\t/g' |
  awk -v trail="$trail" '{ if (NR > 1) printf "%c%c", 92, 110; printf "%s", $0 } END { if (trail) printf "%c%c", 92, 110 }'
 printf '"'
}
ok() { printf '{"ok":true,"message":"%s"}\n' "$(json_quote "$1")"; }
fail() {
 case "$ACTION" in update|update-restart|download|import) [ ! -d "$STATE" ] || record "失败：$1";; esac
 fail_logged=false
 case "$ACTION" in
  logs|trim-logs|log-write|log-clear) :;;
  *) log_client error "$1" 2>/dev/null && fail_logged=true;;
 esac
 printf '{"ok":false,"error":"%s","logged":%s}\n' "$(json_quote "$1")" "$fail_logged"; exit 1;
}
valid_id() { case "$1" in ''|*[!a-zA-Z0-9_-]*) return 1;; esac; [ ${#1} -le 48 ]; }
valid_name() { [ -n "$1" ] && [ ${#1} -le 120 ] && ! printf '%s' "$1" | LC_ALL=C grep -q '[[:cntrl:]]'; }
valid_bool() { [ "$1" = 0 ] || [ "$1" = 1 ]; }
valid_delay() { case "$1" in ''|*[!0-9]*) return 1;; esac; [ "$1" -le 300 ]; }
normalize_cron() {
 printf '%s\n' "$1" | awk '
 function number(v, low, high) { return v ~ /^[0-9]+$/ && v + 0 >= low && v + 0 <= high }
 function field(v, low, high, items, parts, bounds, n, i, count, base) {
  n = split(v, items, ","); if (n < 1) return 0
  for (i = 1; i <= n; i++) {
   count = split(items[i], parts, "/"); if (count > 2 || count < 1) return 0
   if (count == 2 && !number(parts[2], 1, high - low + 1)) return 0
   base = parts[1]; if (base == "*") continue
   if (index(base, "-")) {
    if (split(base, bounds, "-") != 2 || !number(bounds[1], low, high) || !number(bounds[2], low, high) || bounds[1] + 0 > bounds[2] + 0) return 0
   } else if (!number(base, low, high)) return 0
  }
  return 1
 }
 NR == 1 {
  if (NF != 5 || !field($1,0,59) || !field($2,0,23) || !field($3,1,31) || !field($4,1,12) || !field($5,0,7)) exit 1
  print $1 " " $2 " " $3 " " $4 " " $5
 }
 END { if (NR != 1) exit 1 }
 '
}
valid_url() { case "$1" in http://?*|https://?*) [ ${#1} -le 2048 ] && ! printf '%s' "$1" | LC_ALL=C grep -q '[[:space:][:cntrl:]]';; *) return 1;; esac; }
valid_panel() { case "$1" in ''|http://*|https://*) [ ${#1} -le 2048 ] && ! printf '%s' "$1" | LC_ALL=C grep -q '[[:space:][:cntrl:]]';; *) return 1;; esac; }
reset_sub_info() {
 SUB_INFO_PRESENT=0; SUB_UPLOAD=''; SUB_DOWNLOAD=''; SUB_TOTAL=''; SUB_EXPIRE=''
}
parse_sub_info() {
 reset_sub_info
 si_raw=${1:-}
 [ -n "$si_raw" ] || return 0
 si_header=$(printf '%s\n' "$si_raw" | awk '
  function trim(s) { gsub(/^[ \t\r]+|[ \t\r]+$/, "", s); return s }
  BEGIN { current = ""; final = ""; seen = 0 }
  {
   line = $0
   sub(/\r$/, "", line)
   if (tolower(substr(line, 1, 5)) == "http/") {
    if (seen && current != "") final = current
    current = ""
    seen = 1
    next
   }
   if (line == "") next
   if (tolower(line) ~ /^subscription-userinfo:/) {
    val = line
    sub(/^[^:]*:/, "", val)
    current = trim(val)
   }
  }
  END {
   if (current != "") final = current
   print final
  }') || return 0
 [ -n "$si_header" ] || return 0
 si_pairs=$(printf '%s\n' "$si_header" | awk -F';' '
  function trim(s) { gsub(/^[ \t\r]+|[ \t\r]+$/, "", s); return s }
  {
   for (i = 1; i <= NF; i++) {
    item = trim($i)
    if (item == "") continue
    eq = index(item, "=")
    if (eq <= 1) continue
    key = tolower(trim(substr(item, 1, eq - 1)))
    val = trim(substr(item, eq + 1))
    if (key != "upload" && key != "download" && key != "total" && key != "expire") continue
    if (val !~ /^[0-9]+$/ || length(val) > 18) continue
    print key "=" val
   }
  }') || return 0
 [ -n "$si_pairs" ] || return 0
 while IFS='=' read -r si_key si_val; do
  case "$si_key" in
   upload) SUB_UPLOAD=$si_val; SUB_INFO_PRESENT=1;;
   download) SUB_DOWNLOAD=$si_val; SUB_INFO_PRESENT=1;;
   total) SUB_TOTAL=$si_val; SUB_INFO_PRESENT=1;;
   expire) SUB_EXPIRE=$si_val; SUB_INFO_PRESENT=1;;
  esac
 done <<EOF
$si_pairs
EOF
}
random_token() {
 rt_token=''
 [ ! -r /proc/sys/kernel/random/uuid ] || rt_token=$(tr -d '-' < /proc/sys/kernel/random/uuid)
 case "$rt_token" in
  ''|*[!a-f0-9]*) rt_token=$(printf '%s %s %s' "$(cat /proc/sys/kernel/random/boot_id 2>/dev/null || :)" "$$" "$(date '+%s%N')" | sha256sum | cut -c1-32);;
 esac
 case "$rt_token" in ''|*[!a-f0-9]*) return 1;; esac
 [ ${#rt_token} -eq 32 ] || return 1
 printf '%s' "$rt_token"
}
cfg() { "$UCI" -q get "singbox.main.$1" 2>/dev/null || :; }
profile() { "$UCI" -q get "singbox.$1.$2" 2>/dev/null || :; }
exists() { [ "$("$UCI" -q get "singbox.$1" 2>/dev/null || :)" = profile ]; }
core_ok() { [ -x "$CORE" ]; }
ensure_dirs() { mkdir -p "$CONFIGS" "$BACKUPS" "$STATE/uploads"; chmod 700 "$BASE" "$CONFIGS" "$BACKUPS" "$STATE" "$STATE/uploads"; }
log_client() {
 lc_level=${1:-info}; shift || :
 lc_message=$(printf '%s' "$*" | tr '\r\n' '  ')
 ensure_dirs
 [ ! -L "$STATE/client.log" ] || return 1
 printf '%s | %s | %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$lc_level" "$lc_message" >> "$STATE/client.log"
}
profile_label() {
 pl_label=$(profile "$1" name 2>/dev/null || :)
 [ -n "$pl_label" ] || pl_label=${1:-当前配置}
 printf '%s' "$pl_label"
}
path_mtime() {
 stat -c '%Y' "$1" 2>/dev/null || stat -f '%m' "$1" 2>/dev/null || :
}
ctl_lock_release() {
 rm -f "$STATE/lock/pid" 2>/dev/null || :
 rmdir "$STATE/lock" 2>/dev/null || :
}
ctl_lock_fresh_empty() {
 [ -d "$STATE/lock" ] && [ ! -s "$STATE/lock/pid" ] || return 1
 clm=$(path_mtime "$STATE/lock"); cln=$(date +%s)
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
   ctl_gr_m=$(path_mtime "$ctl_lock_guard"); ctl_gr_n=$(date +%s)
   case "$ctl_gr_m" in
    ''|*[!0-9]*) :;;
    *) [ $((ctl_gr_n - ctl_gr_m)) -lt 2 ] || { rm -f "$ctl_lock_guard/pid" 2>/dev/null || :; rmdir "$ctl_lock_guard" 2>/dev/null || :; };;
   esac
  fi
  return 1
 fi
 printf '%s\n' "$$" > "$ctl_lock_guard/pid"
 if ctl_lock_active; then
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
lock() {
 ensure_dirs
 n=0
 while ! mkdir "$STATE/lock" 2>/dev/null; do
  if ctl_lock_busy || [ -d "$STATE/lock" ]; then
   n=$((n+1)); [ "$n" -lt 30 ] || fail '操作繁忙，请稍后重试'
   sleep 1
  fi
 done
 printf '%s\n' "$$" > "$STATE/lock/pid"
 trap 'ctl_lock_release' EXIT
 trap 'ctl_lock_release; exit 1' HUP INT TERM
}
service_instance_pid() {
 ubus -S call service list '{"name":"singbox"}' 2>/dev/null |
  jsonfilter -e "@.singbox.instances.$1.pid" 2>/dev/null | head -n 1
}
running_pid() { service_instance_pid main; }
probe_pid() { service_instance_pid score_probe; }
running_id() { [ -f "$STATE/running" ] && cat "$STATE/running" || :; }
probe_ready() {
 pr_url=''; pr_secret=''
 if [ -n "${SB_PROBE_API:-}" ]; then
  pr_url=$SB_PROBE_API; pr_secret=${SB_PROBE_SECRET:-}
 else
  [ -f "$PROBE_API_FILE" ] && [ ! -L "$PROBE_API_FILE" ] || return 1
  while IFS='=' read -r pr_key pr_value; do
   case "$pr_key" in
    url) pr_url=$pr_value;;
    secret) pr_secret=$pr_value;;
   esac
  done < "$PROBE_API_FILE"
 fi
 case "$pr_url" in http://127.0.0.1:[0-9]*) :;; *) return 1;; esac
 "$UC" "$PROBE_API_UC" ready "$pr_url" "$pr_secret" >/dev/null 2>&1
}
score_lock_pid() {
 [ -d "$STATE/score.lock" ] || return 1
 slp=$(cat "$STATE/score.lock/pid" 2>/dev/null || :)
 case "$slp" in
  ''|*[!0-9]*) rm -f "$STATE/score.lock/pid" 2>/dev/null || :; rmdir "$STATE/score.lock" 2>/dev/null || :; return 1;;
 esac
 if kill -0 "$slp" 2>/dev/null; then
  printf '%s' "$slp"
  return 0
 fi
 rm -f "$STATE/score.lock/pid" 2>/dev/null || :; rmdir "$STATE/score.lock" 2>/dev/null || :; return 1
}
stop_store_lock() {
 [ -d "$STATE/score.store.lock" ] || return 0
 ssp=$(cat "$STATE/score.store.lock/pid" 2>/dev/null || :)
 case "$ssp" in
  ''|*[!0-9]*)
   rm -f "$STATE/score.store.lock/pid" 2>/dev/null || :
   rmdir "$STATE/score.store.lock" 2>/dev/null || :
   return 0;;
 esac
 kill -TERM "$ssp" 2>/dev/null || :
 si=0
 while [ -d "$STATE/score.store.lock" ] && [ "$si" -lt 8 ]; do
  ssc=$(cat "$STATE/score.store.lock/pid" 2>/dev/null || :)
  if [ -n "$ssc" ] && ! kill -0 "$ssc" 2>/dev/null; then
   rm -f "$STATE/score.store.lock/pid" 2>/dev/null || :
   rmdir "$STATE/score.store.lock" 2>/dev/null || :
   break
  fi
  sleep 1
  si=$((si+1))
 done
 if [ -d "$STATE/score.store.lock" ]; then
  kill -KILL "$ssp" 2>/dev/null || :
  sleep 1
  rm -f "$STATE/score.store.lock/pid" 2>/dev/null || :
  rmdir "$STATE/score.store.lock" 2>/dev/null || :
 fi
 return 0
}
stop_active_score() {
 for saf in "$STATE"/score.active/single.*; do
  [ -f "$saf" ] || continue
  sap=${saf##*.}
  case "$sap" in ''|*[!0-9]*) continue;; esac
  kill -TERM "$sap" 2>/dev/null || :
 done
 if sas_pid=$(score_lock_pid); then
  kill -TERM "$sas_pid" 2>/dev/null || :
  si=0
  while [ "$si" -lt 8 ]; do
   score_lock_pid >/dev/null 2>&1 || break
   sleep 1
   si=$((si+1))
  done
  if sas_pid=$(score_lock_pid); then
   kill -KILL "$sas_pid" 2>/dev/null || :
   sleep 1
   if score_lock_pid >/dev/null 2>&1; then return 1; fi
  fi
 fi
 si=0
 while [ "$si" -lt 8 ]; do
  sa_any=0
  for saf in "$STATE"/score.active/single.*; do
   [ -f "$saf" ] || continue
   sap=${saf##*.}
   case "$sap" in ''|*[!0-9]*) rm -f "$saf" 2>/dev/null || :; continue;; esac
   if kill -0 "$sap" 2>/dev/null; then sa_any=1; break; fi
   rm -f "$saf" 2>/dev/null || :
  done
  [ "$sa_any" = 0 ] && break
  si=$((si+1))
  [ "$si" -lt 8 ] || break
  sleep 1
 done
 for saf in "$STATE"/score.active/single.*; do
  [ -f "$saf" ] || continue
  sap=${saf##*.}
  case "$sap" in ''|*[!0-9]*) :;; *) kill -KILL "$sap" 2>/dev/null || :;; esac
  rm -f "$saf" 2>/dev/null || :
 done
 stop_store_lock
 return 0
}
write_panels() {
 file=$CONFIGS/$1.json
 api_listen=''; api_port=''; api_tls=false; api_enabled=false; api_secret=''; index=0
 while [ "$index" -lt 32 ]; do
  kind=$(jsonfilter -i "$file" -e "@.services[$index].type" 2>/dev/null || :)
  [ -n "$kind" ] || break
  if [ "$kind" = api ]; then
   dashboard=$(jsonfilter -i "$file" -e "@.services[$index].dashboard" 2>/dev/null || :)
   case "$dashboard" in
    true|1) enabled=1;;
    false|0|'') enabled='';;
    \{*) enabled=$(jsonfilter -i "$file" -e "@.services[$index].dashboard.enabled" 2>/dev/null || :);;
    *) enabled=1;;
   esac
   case "$enabled" in true|1)
    api_listen=$(jsonfilter -i "$file" -e "@.services[$index].listen" 2>/dev/null || :)
    api_port=$(jsonfilter -i "$file" -e "@.services[$index].listen_port" 2>/dev/null || :)
    tls=$(jsonfilter -i "$file" -e "@.services[$index].tls.enabled" 2>/dev/null || :)
    [ "$tls" != true ] && [ "$tls" != 1 ] || api_tls=true
    api_secret=$(jsonfilter -i "$file" -e "@.services[$index].secret" 2>/dev/null || :)
    api_enabled=true;;
   esac
   break
  fi
  index=$((index+1))
 done
 clash_controller=$(jsonfilter -i "$file" -e '@.experimental.clash_api.external_controller' 2>/dev/null || :)
 clash_ui=$(jsonfilter -i "$file" -e '@.experimental.clash_api.external_ui' 2>/dev/null || :)
 clash_secret=$(jsonfilter -i "$file" -e '@.experimental.clash_api.secret' 2>/dev/null || :)
 printf '{"official_listen":"%s","official_port":"%s","official_tls":%s,"official_enabled":%s,"official_secret":"%s","clash_controller":"%s","clash_secret":"%s","clash_enabled":%s}\n' \
  "$(json_quote "$api_listen")" "$(json_quote "$api_port")" "$api_tls" "$api_enabled" "$(json_quote "$api_secret")" "$(json_quote "$clash_controller")" "$(json_quote "$clash_secret")" "$([ -n "$clash_controller" ] && [ -n "$clash_ui" ] && echo true || echo false)" > "$STATE/panels"
 chmod 600 "$STATE/panels"
}
cancel_delay() {
 rm -f "$STATE/boot-token"
 if [ -f "$STATE/boot-pid" ]; then
  pid=$(cat "$STATE/boot-pid")
  case "$pid" in *[!0-9]*|'') :;; *) kill "$pid" 2>/dev/null || :;; esac
  rm -f "$STATE/boot-pid"
 fi
}
conflict() {
 own=$(running_pid)
 own_probe=$(probe_pid)
 for p in $(pidof sing-box 2>/dev/null || :); do
  [ "$p" = "$own" ] && continue
  [ "$p" = "$own_probe" ] && continue
  case "$(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null || :)" in
   *"$STATE/score-probe/config.json"*) continue;;
  esac
  return 0
 done
 for s in momo openclash sing-box; do
  [ -x "/etc/init.d/$s" ] || continue
  /etc/init.d/"$s" status >/dev/null 2>&1 && return 0
 done
 return 1
}
check_file() {
 cf_file=$1; cf_name=${2:-}; cf_label='配置校验失败'
 [ -z "$cf_name" ] || cf_label="配置校验失败：$cf_name"
 core_ok || fail "${cf_label}（未安装兼容的官方 sing-box 核心）"
 [ -f "$cf_file" ] && [ ! -L "$cf_file" ] || fail "${cf_label}（配置文件不可用）"
 [ "$(wc -c < "$cf_file")" -le "$MAX" ] || fail "${cf_label}（配置超过 10 MiB）"
 cf_kind=$(jsonfilter -i "$cf_file" -t '@' 2>/dev/null || :)
 [ "$cf_kind" = object ] || fail "${cf_label}（配置必须是顶层 JSON 对象）"
 (cd "$BASE" && "$CORE" check -c "$cf_file" >/dev/null 2>&1) || fail "${cf_label}（sing-box check 未通过；请检查外部资源和工作目录）"
 [ -z "$cf_name" ] || log_client info "配置校验成功：$cf_name"
}
ensure_selected() {
 id=$(cfg active_config)
 valid_id "$id" && exists "$id" && [ -f "$CONFIGS/$id.json" ] || fail '请先选择有效配置'
}
wait_running() {
 wr_i=0; wr_first=''; wr_stable=0
 while [ "$wr_i" -lt 20 ]; do
  wr_pid=$(running_pid)
  if [ -n "$wr_pid" ]; then
   if [ -z "$wr_first" ]; then
    wr_first=$wr_pid
   elif [ "$wr_pid" != "$wr_first" ]; then
    return 1
   fi
   wr_stable=$((wr_stable+1))
   [ "$wr_stable" -lt 4 ] || return 0
  elif [ -n "$wr_first" ]; then
   return 1
  fi
  sleep 1
  wr_i=$((wr_i+1))
 done
 return 1
}
wait_probe_ready() {
 wp_i=0
 while [ "$wp_i" -lt "$PROBE_WAIT_SEC" ]; do
  probe_ready && return 0
  wp_i=$((wp_i+1))
  [ "$wp_i" -lt "$PROBE_WAIT_SEC" ] || break
  sleep 1
 done
 return 1
}
connectivity_ok() {
 co_url=$("$UCI" -q get singbox.score.url 2>/dev/null || :)
 [ -n "$co_url" ] || co_url='http://www.gstatic.com/generate_204'
 co_i=0
 while [ "$co_i" -lt 2 ]; do
  co_i=$((co_i+1))
  if curl --fail --silent --show-error --location --max-redirs 3 --proto '=http,https' --proto-redir '=http,https' \
   --connect-timeout 5 --max-time 10 -o /dev/null "$co_url" >/dev/null 2>&1; then
   return 0
  fi
  [ "$co_i" -ge 2 ] || sleep 2
 done
 return 1
}
wait_stopped() {
 ws_pid=$1; ws_probe=$2; ws_i=0
 while [ "$ws_i" -lt 10 ]; do
  ws_seen=0
  [ -z "$(running_pid)" ] || ws_seen=1
  [ -z "$(probe_pid)" ] || ws_seen=1
  if [ "$ws_seen" -eq 0 ]; then
   for ws_proc in $(pidof sing-box 2>/dev/null || :); do
    if [ "$ws_proc" = "$ws_pid" ] || [ "$ws_proc" = "$ws_probe" ]; then ws_seen=1; break; fi
   done
  fi
  [ "$ws_seen" -eq 1 ] || return 0
  sleep 1
  ws_i=$((ws_i+1))
 done
 return 1
}
service_stop_wait() {
 stop_active_score || return 1
 sw_pid=$(running_pid)
 sw_probe=$(probe_pid)
 "$INIT" stop >/dev/null 2>&1 || return 1
 wait_stopped "$sw_pid" "$sw_probe"
}
service_restart_wait() {
 service_stop_wait || return 1
 "$INIT" start >/dev/null 2>&1 || return 1
 wait_running
}
start_internal() {
 if [ -n "$(running_pid)" ]; then
  if probe_ready; then ok '已经运行'; return; fi
  rid=$(running_id)
  if valid_id "$rid" && exists "$rid" && [ -f "$CONFIGS/$rid.json" ]; then id=$rid; else ensure_selected; fi
  check_file "$CONFIGS/$id.json"
  conflict && fail '检测到其他代理管理器或 sing-box 进程，请先手动处理冲突及旧规则'
  sname=$(profile_label "$id")
  log_client info "当前配置：$sname"
  log_client info "修复测速实例"
  service_restart_wait || fail '启动后进程未持续运行'
  printf '%s\n' "$id" > "$STATE/running"
  write_panels "$id"
  if ! wait_probe_ready; then
   log_client error "测速实例未就绪"
   fail '内核已启动，但测速实例未就绪，请检查配置或端口占用'
  fi
  log_client info "启动成功"
  ok '已启动'
  return
 fi
 ensure_selected
 check_file "$CONFIGS/$id.json"
 conflict && fail '检测到其他代理管理器或 sing-box 进程，请先手动处理冲突及旧规则'
 sname=$(profile_label "$id")
 log_client info "当前配置：$sname"
 log_client info "启动内核"
 "$INIT" start >/dev/null 2>&1 || fail '启动失败'
 wait_running || fail '启动后进程未持续运行'
 printf '%s\n' "$id" > "$STATE/running"
 write_panels "$id"
 if ! wait_probe_ready; then
  log_client error "测速实例未就绪"
  fail '内核已启动，但测速实例未就绪，请检查配置或端口占用'
 fi
 log_client info "启动成功"
 ok '已启动'
}
stop_internal() {
 cancel_delay
 spid=$(running_pid)
 [ -z "$spid" ] || log_client info "停止内核"
 service_stop_wait || fail '停止失败'
 rm -f "$STATE/running" "$STATE/panels"
 [ -z "$spid" ] || log_client info "已停止"
 ok '已停止'
}
restart_internal() {
 ensure_selected
 check_file "$CONFIGS/$id.json"
 own=$(running_pid)
 if [ -z "$own" ]; then start_internal; return; fi
 # A restart cannot take over an unrelated sing-box process.
 conflict && fail '检测到其他代理进程，拒绝重启'
 rname=$(profile_label "$id")
 log_client info "当前配置：$rname"
 log_client info "重启内核"
 service_stop_wait || fail '停止旧内核失败'
 "$INIT" start >/dev/null 2>&1 || fail '重启失败'
 wait_running || fail '重启后进程未持续运行'
 printf '%s\n' "$id" > "$STATE/running"
 write_panels "$id"
 if ! wait_probe_ready; then
  log_client error "测速实例未就绪"
  fail '内核已重启，但测速实例未就绪，请检查配置或端口占用'
 fi
 log_client info "重启成功"
 ok '已重启'
}
record() {
 printf '%s | %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" > "$STATE/last-result"
}
status() {
 ensure_dirs
 selected=$(cfg active_config); pid=$(running_pid)
 actual=''; [ -z "$pid" ] || actual=$(running_id)
 if ! core_ok; then state=missing_core
 elif [ -f "$STATE/boot-token" ]; then state=delayed
 elif [ -n "$pid" ]; then state=running
 elif [ -z "$selected" ]; then state=unconfigured
 else state=stopped; fi
 version=''; core_ok && version=$($CORE version 2>/dev/null | head -n 1 | cut -c 1-80)
 panels='{}'; [ "$state" != running ] || { [ ! -f "$STATE/panels" ] || panels=$(cat "$STATE/panels"); }
 enabled=0; "$INIT" enabled >/dev/null 2>&1 && enabled=1
 delay=$(cfg startup_delay); valid_delay "$delay" || delay=10
 last=''; [ -f "$STATE/last-result" ] && last=$(cat "$STATE/last-result")
 printf '{"ok":true,"state":"%s","selected":"%s","actual":"%s","pid":"%s","version":"%s","enabled":%s,"auto_update":"%s","cron":"%s","delay":"%s","panel_url":"%s","panels":%s,"last":"%s"}\n' \
  "$state" "$(json_quote "$selected")" "$(json_quote "$actual")" "$(json_quote "$pid")" "$(json_quote "$version")" "$enabled" "$(cfg auto_update)" "$(json_quote "$(cfg update_cron)")" "$(json_quote "$delay")" "$(json_quote "$(cfg panel_url)")" "$panels" "$(json_quote "$last")"
}
list_profiles() {
 printf '{"ok":true,"profiles":['
 comma=''
 for path in "$CONFIGS"/*.json; do
  [ -e "$path" ] || continue
  id=${path##*/}; id=${id%.json}; valid_id "$id" && exists "$id" || continue
  lp_source=$(profile "$id" source)
  lp_size=$(wc -c < "$path" 2>/dev/null | tr -d ' ')
  case "$lp_size" in ''|*[!0-9]*) lp_size=0;; esac
  lp_nodes=$(jsonfilter -i "$path" -e '@.outbounds[*].type' 2>/dev/null | awk 'NF && $0 != "selector" && $0 != "urltest" && $0 != "direct" && $0 != "block" && $0 != "dns" { n++ } END { print n + 0 }')
  case "$lp_nodes" in ''|*[!0-9]*) lp_nodes=0;; esac
  lp_format='--'
  if [ "$lp_size" -gt 0 ]; then
   case "$(jsonfilter -i "$path" -t '@' 2>/dev/null || :)" in
    object|array) lp_format=JSON;;
    *) lp_format=YAML;;
   esac
  fi
  lp_upload=''; lp_download=''; lp_total=''; lp_expire=''; lp_traffic_updated=''
  if [ "$lp_source" = subscription ]; then
   lp_upload=$(profile "$id" upload)
   lp_download=$(profile "$id" download)
   lp_total=$(profile "$id" total)
   lp_expire=$(profile "$id" expire)
   lp_traffic_updated=$(profile "$id" traffic_updated)
  fi
  printf '%s{"id":"%s","name":"%s","source":"%s","updated":"%s","format":"%s","size":%s,"nodes":%s,"upload":%s,"download":%s,"total":%s,"expire":%s,"traffic_updated":"%s"}' \
   "$comma" "$id" "$(json_quote "$(profile "$id" name)")" "$(json_quote "$lp_source")" "$(json_quote "$(profile "$id" updated)")" \
   "$lp_format" "$lp_size" "$lp_nodes" \
   "$(json_num_or_null "$lp_upload")" "$(json_num_or_null "$lp_download")" "$(json_num_or_null "$lp_total")" "$(json_num_or_null "$lp_expire")" "$(json_quote "$lp_traffic_updated")"
  comma=,
 done
 printf ']}\n'
}
id_for_name() {
 for candidate in "$CONFIGS"/*.json; do
  [ -e "$candidate" ] || continue
  candidate=${candidate##*/}; candidate=${candidate%.json}
  valid_id "$candidate" && exists "$candidate" || continue
  [ "$(profile "$candidate" name)" = "$1" ] && { printf '%s' "$candidate"; return; }
 done
}
generated_id() {
 stamp=$(date '+%s%3N')
 case "$stamp" in
  *[!0-9]*|'')
   rt_seed=$(random_token 2>/dev/null || :)
   stamp="$(date '+%s')${rt_seed%${rt_seed#???}}"
   ;;
 esac
 candidate=p$stamp; suffix=0
 while exists "$candidate" || [ -e "$CONFIGS/$candidate.json" ]; do
  suffix=$((suffix+1)); candidate=p${stamp}_$suffix
 done
 printf '%s' "$candidate"
}
resolve_import_id() {
 id=$1
 if [ -z "$id" ]; then
  existing=$(id_for_name "$2")
  if [ -n "$existing" ]; then
   [ "$3" = 1 ] || fail '同名配置已存在，请确认替换'
   id=$existing
  else id=$(generated_id); fi
 else
  valid_id "$id" || fail '配置 ID 无效'
  exists "$id" && [ "$3" != 1 ] && fail '同名配置已存在，请确认替换'
 fi
}
save_profile() {
 id=$1; name=$2; source=$3; url=$4
 "$UCI" set "singbox.$id=profile"
 "$UCI" set "singbox.$id.name=$name"
 "$UCI" set "singbox.$id.source=$source"
 if [ "$source" = subscription ]; then "$UCI" set "singbox.$id.url=$url"; else "$UCI" -q delete "singbox.$id.url" || :; fi
 if [ "$source" = subscription ] && [ "$SUB_INFO_PRESENT" = 1 ]; then
  if [ -n "$SUB_UPLOAD" ]; then "$UCI" set "singbox.$id.upload=$SUB_UPLOAD"; else "$UCI" -q delete "singbox.$id.upload" || :; fi
  if [ -n "$SUB_DOWNLOAD" ]; then "$UCI" set "singbox.$id.download=$SUB_DOWNLOAD"; else "$UCI" -q delete "singbox.$id.download" || :; fi
  if [ -n "$SUB_TOTAL" ]; then "$UCI" set "singbox.$id.total=$SUB_TOTAL"; else "$UCI" -q delete "singbox.$id.total" || :; fi
  if [ -n "$SUB_EXPIRE" ]; then "$UCI" set "singbox.$id.expire=$SUB_EXPIRE"; else "$UCI" -q delete "singbox.$id.expire" || :; fi
  "$UCI" set "singbox.$id.traffic_updated=$(date '+%Y-%m-%d %H:%M:%S')"
 else
  for su_opt in upload download total expire traffic_updated; do "$UCI" -q delete "singbox.$id.$su_opt" || :; done
 fi
 "$UCI" set "singbox.$id.updated=$(date '+%Y-%m-%d %H:%M:%S')"
 "$UCI" commit singbox
 chmod 600 /etc/config/singbox 2>/dev/null || :
}
replace_file() {
 id=$1; tmp=$2; name=$3; source=$4; url=$5; restart=${6:-1}; mode=${7:-import}
 old=$CONFIGS/$id.json; backup=$BACKUPS/$id.json
 was_running=0; [ -n "$(running_pid)" ] && [ "$(running_id)" = "$id" ] && was_running=1
 if [ -f "$old" ] && cmp -s "$old" "$tmp"; then rm -f "$tmp"; UPDATED=0; save_profile "$id" "$name" "$source" "$url"; record '无更新'; ok '内容无变化'; return; fi
 if [ -f "$old" ]; then
  bt=$(mktemp "$BACKUPS/.backup.XXXXXX") || fail '备份失败'
  cp "$old" "$bt" && chmod 600 "$bt" && mv -f "$bt" "$backup" || fail '备份失败'
 fi
 [ ! -f "$backup" ] || chmod 600 "$backup"
 mv -f "$tmp" "$old" || fail '保存失败'
 chmod 600 "$old"
 replace_rollback() {
  rr_reason=${1:-启动失败}
  [ -f "$backup" ] || fail '更新失败，旧配置备份不存在'
  rt=$(mktemp "$CONFIGS/.rollback.XXXXXX") || fail '回滚暂存失败，请检查备份'
  cp "$backup" "$rt" && chmod 600 "$rt" && mv -f "$rt" "$old" || fail '回滚失败，请检查备份'
  log_client info "当前配置：$name"
  log_client info "重启内核"
  if ! service_restart_wait; then record '更新失败，旧服务恢复失败；备份已保留'; fail '更新失败且旧服务未恢复，请检查备份'; fi
  log_client info "重启成功"
  record '更新失败，已回滚'
  fail "更新后${rr_reason}，已恢复旧配置"
 }
 if [ "$restart" -eq 1 ] && [ "$was_running" -eq 1 ]; then
  log_client info "当前配置：$name"
  log_client info "重启内核"
  if ! service_restart_wait; then
   log_client error "重启失败"
   replace_rollback 启动失败
  fi
  log_client info "重启成功"
  if ! connectivity_ok; then
   log_client error "更新后网络连通性检查失败"
   replace_rollback 网络不通
  fi
  write_panels "$id"
 fi
 save_profile "$id" "$name" "$source" "$url"
 UPDATED=1
 record '更新成功'
 if [ "$mode" = update ]; then
  log_client info "配置更新成功：$name"
 elif [ "$source" = subscription ]; then
  log_client info "订阅导入成功：$name"
 else
  log_client info "本地配置导入成功：$name"
 fi
 ok '配置已保存'
}
stage_download() {
 sd_name=$1; sd_url=$2; sd_out=$3
 reset_sub_info
 valid_url "$sd_url" || fail '订阅仅支持 HTTP/HTTPS URL'
 log_client info "开始下载订阅：$sd_name"
 sd_headers=$(curl --fail --silent --show-error --location --max-redirs 3 --proto '=http,https' --proto-redir '=http,https' \
  --connect-timeout 10 --max-time 60 --max-filesize "$MAX" --dump-header - --output "$sd_out" "$sd_url" 2>/dev/null) || fail '下载失败：请检查网络、响应状态或文件大小'
 [ "$(wc -c < "$sd_out")" -le "$MAX" ] || fail '配置超过 10 MiB'
 parse_sub_info "$sd_headers"
 log_client info "订阅下载成功：名称=${sd_name}，链接=${sd_url}"
 check_file "$sd_out" "$sd_name"
}
do_download() {
 id=$1; name=$2; url=$3; replace=$4
 valid_name "$name" && valid_url "$url" && valid_bool "$replace" || fail '参数无效'
 core_ok || fail '未安装兼容的官方 sing-box 核心'
 resolve_import_id "$id" "$name" "$replace"
 tmp=$(mktemp "$CONFIGS/.download.XXXXXX") || fail '空间不足'
 trap 'rm -f "$tmp"; ctl_lock_release' EXIT
 trap 'rm -f "$tmp"; ctl_lock_release; exit 1' HUP INT TERM
 stage_download "$name" "$url" "$tmp"
 replace_file "$id" "$tmp" "$name" subscription "$url" 1 import
}
do_update() {
 id=$1; restart=${2:-0}; valid_id "$id" && exists "$id" || fail '配置不存在'
 [ "$(profile "$id" source)" = subscription ] || fail '此配置不是链接类型'
 url=$(profile "$id" url); valid_url "$url" || fail '订阅 URL 无效'
 tmp=$(mktemp "$CONFIGS/.update.XXXXXX") || fail '空间不足'
 trap 'rm -f "$tmp"; ctl_lock_release' EXIT
 trap 'rm -f "$tmp"; ctl_lock_release; exit 1' HUP INT TERM
 stage_download "$(profile "$id" name)" "$url" "$tmp"
 replace_file "$id" "$tmp" "$(profile "$id" name)" subscription "$url" "$restart" update
}
do_update_restart() {
 ensure_selected
 uname=$(profile "$id" name)
 [ "$(profile "$id" source)" = subscription ] || fail '当前配置为本地文件，无法更新配置并重启'
 url=$(profile "$id" url); valid_url "$url" || fail '订阅 URL 无效'
 tmp=$(mktemp "$CONFIGS/.update.XXXXXX") || fail '空间不足'
 trap 'rm -f "$tmp"; ctl_lock_release' EXIT
 trap 'rm -f "$tmp"; ctl_lock_release; exit 1' HUP INT TERM
 stage_download "$uname" "$url" "$tmp"
 old=$CONFIGS/$id.json; backup=$BACKUPS/$id.json
 was_running=0; [ -z "$(running_pid)" ] || was_running=1
 changed=0
 if [ -f "$old" ] && cmp -s "$old" "$tmp"; then
  rm -f "$tmp"
 else
  changed=1
  if [ -f "$old" ]; then
   bt=$(mktemp "$BACKUPS/.backup.XXXXXX") || fail '备份失败'
   cp "$old" "$bt" && chmod 600 "$bt" && mv -f "$bt" "$backup" || fail '备份失败'
  fi
  [ ! -f "$backup" ] || chmod 600 "$backup"
  mv -f "$tmp" "$old" || fail '保存失败'
  chmod 600 "$old"
 fi
 rollback_update() {
  ru_reason=${1:-启动失败}
  if [ "$changed" != 1 ] || [ ! -f "$backup" ]; then
   log_client error "重启失败"
   fail '重启内核失败'
  fi
  rt=$(mktemp "$CONFIGS/.rollback.XXXXXX") || fail '回滚暂存失败，请检查备份'
  cp "$backup" "$rt" && chmod 600 "$rt" && mv -f "$rt" "$old" || fail '回滚失败，请检查备份'
  if [ "$was_running" = 1 ]; then
   log_client info "当前配置：$uname"
   log_client info "重启内核"
   if service_restart_wait; then
    log_client info "重启成功"
    record '更新失败，已回滚'
    fail "更新后${ru_reason}，已恢复旧配置"
   fi
   record '更新失败，旧服务恢复失败；备份已保留'
   fail '更新失败且旧服务未恢复，请检查备份'
  fi
  if [ -n "$(running_pid)" ]; then "$INIT" stop >/dev/null 2>&1 || :; fi
  rm -f "$STATE/running" "$STATE/panels"
  record '更新失败，已回滚'
  fail "更新后${ru_reason}，已恢复旧配置"
 }
 log_client info "当前配置：$uname"
 log_client info "重启内核"
 if [ "$was_running" = 1 ]; then
  if ! service_restart_wait; then
   log_client error "重启失败"
   rollback_update
  fi
 else
  if ! "$INIT" start >/dev/null 2>&1; then
   log_client error "启动失败"
   rollback_update
  fi
  if ! wait_running; then
   log_client error "启动失败"
   "$INIT" stop >/dev/null 2>&1 || :
   rollback_update
  fi
 fi
 printf '%s\n' "$id" > "$STATE/running"
 write_panels "$id"
 save_profile "$id" "$uname" subscription "$url"
 if ! wait_probe_ready; then
  log_client error "测速实例未就绪"
  fail '配置已更新并重启内核，但测速实例未就绪，请检查配置或端口占用'
 fi
 if ! connectivity_ok; then
  log_client error "更新后网络连通性检查失败"
  rollback_update 网络不通
 fi
 record '更新并重启成功'
 log_client info "配置更新并重启成功：$uname"
 ok '更新配置文件并重启内核成功'
}
sync_cron_and_boot() {
 sc_auto=$1; sc_cron=$2; sc_boot=$3
 sc_tmp=$(mktemp "${CRON}.XXXXXX") || fail '无法更新 cron'
 [ ! -f "$CRON" ] || sed '/# singbox-managed$/d; /# singbox-log-managed$/d' "$CRON" > "$sc_tmp"
 [ "$sc_auto" = 0 ] || printf '%s /usr/libexec/singbox/update.sh scheduled # singbox-managed\n' "$sc_cron" >> "$sc_tmp"
 printf '* * * * * /usr/libexec/singbox/control.sh trim-logs >/dev/null 2>&1 # singbox-log-managed\n' >> "$sc_tmp"
 chmod 600 "$sc_tmp"; mv -f "$sc_tmp" "$CRON" || fail '无法更新 cron'
 /etc/init.d/cron reload >/dev/null 2>&1 || :
 if [ "$sc_boot" = 1 ]; then "$INIT" enable >/dev/null 2>&1 || fail '启用开机启动失败'
 else "$INIT" disable >/dev/null 2>&1 || fail '关闭开机启动失败'; cancel_delay; fi
}
apply_settings() {
 auto=$1; times=$2; delay=$3; panel=$4; boot=$5
 valid_bool "$auto" && valid_bool "$boot" && valid_delay "$delay" && valid_panel "$panel" || fail '设置参数无效'
 normalized=$(normalize_cron "$times") || fail 'Cron 表达式必须是有效的五段式'
 "$UCI" set "singbox.main.auto_update=$auto"
 "$UCI" set "singbox.main.update_cron=$normalized"
 "$UCI" -q delete singbox.main.update_times || :
 "$UCI" set "singbox.main.startup_delay=$delay"
 "$UCI" set "singbox.main.panel_url=$panel"
 "$UCI" set "singbox.main.boot=$boot"
 "$UCI" commit singbox
 chmod 600 /etc/config/singbox 2>/dev/null || :
 sync_cron_and_boot "$auto" "$normalized" "$boot"
 ok '设置已保存'
}
save_config() {
 sv_id=${1:-}; sv_auto=${2:-}; sv_times=${3:-}; sv_delay=${4:-}; sv_panel=${5:-}; sv_boot=${6:-}; sv_score_enabled=${7:-}
 valid_bool "$sv_auto" && valid_bool "$sv_boot" && valid_delay "$sv_delay" && valid_panel "$sv_panel" || fail '设置参数无效'
 [ -z "$sv_score_enabled" ] || valid_bool "$sv_score_enabled" || fail '设置参数无效'
 sv_cron=$(normalize_cron "$sv_times") || fail 'Cron 表达式必须是有效的五段式'
 sv_old_id=$(cfg active_config)
 [ -n "$sv_id" ] || sv_id=$sv_old_id
 if [ -n "$sv_id" ]; then
  valid_id "$sv_id" && exists "$sv_id" && [ -f "$CONFIGS/$sv_id.json" ] || fail '请先选择有效配置'
 fi
 if [ "$sv_auto" = 1 ]; then
  [ -n "$sv_id" ] || fail '启用定时更新前请先选择链接类型配置'
  [ "$(profile "$sv_id" source)" = subscription ] || fail '仅链接类型配置支持定时更新'
 fi
 sv_old_auto=$(cfg auto_update); [ -n "$sv_old_auto" ] || sv_old_auto=0
 sv_old_cron=$(cfg update_cron); [ -n "$sv_old_cron" ] || sv_old_cron='0 9,19 * * *'
 sv_old_delay=$(cfg startup_delay); valid_delay "$sv_old_delay" || sv_old_delay=10
 sv_old_panel=$(cfg panel_url)
 sv_old_boot=$(cfg boot)
 if ! valid_bool "$sv_old_boot"; then
  sv_old_boot=0
  "$INIT" enabled >/dev/null 2>&1 && sv_old_boot=1
 fi
 sv_pid=$(running_pid); sv_running=$(running_id); sv_switch=0
 if [ -n "$sv_pid" ] && [ "$sv_id" != "$sv_running" ]; then
  check_file "$CONFIGS/$sv_id.json"
  conflict && fail '检测到其他代理进程，拒绝重启'
  sv_switch=1
 fi
 [ -z "$sv_id" ] || "$UCI" set "singbox.main.active_config=$sv_id"
 "$UCI" set "singbox.main.auto_update=$sv_auto"
 "$UCI" set "singbox.main.update_cron=$sv_cron"
 "$UCI" -q delete singbox.main.update_times || :
 "$UCI" set "singbox.main.startup_delay=$sv_delay"
 "$UCI" set "singbox.main.panel_url=$sv_panel"
 "$UCI" set "singbox.main.boot=$sv_boot"
 "$UCI" commit singbox
 chmod 600 /etc/config/singbox 2>/dev/null || :
 sync_cron_and_boot "$sv_auto" "$sv_cron" "$sv_boot"
 if [ "$sv_switch" -eq 1 ]; then
  sv_name=$(profile_label "$sv_id")
  log_client info "当前配置：$sv_name"
  log_client info "重启内核"
  if ! service_restart_wait; then
   log_client error "重启失败"
   sv_old_name=$(profile_label "$sv_old_id")
   "$UCI" set "singbox.main.auto_update=$sv_old_auto"
   "$UCI" set "singbox.main.update_cron=$sv_old_cron"
   "$UCI" set "singbox.main.startup_delay=$sv_old_delay"
   "$UCI" set "singbox.main.panel_url=$sv_old_panel"
   "$UCI" set "singbox.main.boot=$sv_old_boot"
   "$UCI" set "singbox.main.active_config=$sv_old_id"
   "$UCI" commit singbox
   chmod 600 /etc/config/singbox 2>/dev/null || :
   sync_cron_and_boot "$sv_old_auto" "$sv_old_cron" "$sv_old_boot"
   log_client info "当前配置：$sv_old_name"
   log_client info "重启内核"
   service_restart_wait || fail '保存失败，旧服务也未恢复'
   log_client info "重启成功"
   fail '保存失败，已恢复旧配置'
  fi
  log_client info "重启成功"
  printf '%s\n' "$sv_id" > "$STATE/running"
  write_panels "$sv_id"
 fi
 if [ -n "$sv_score_enabled" ]; then
  "$UCI" -q get singbox.score >/dev/null 2>&1 || "$UCI" set singbox.score=score 2>/dev/null || :
  "$UCI" set "singbox.score.enabled=$sv_score_enabled"
  "$UCI" commit singbox || fail '保存失败'
  chmod 600 /etc/config/singbox 2>/dev/null || :
  [ ! -x "$SCORE" ] || "$SCORE" cron >/dev/null 2>&1 || :
 fi
 ok '配置已保存'
}
trim_log() {
 file=$1
 [ -f "$file" ] || : > "$file"
 [ ! -L "$file" ] || fail '日志文件不可用'
 lines=$(wc -l < "$file")
 if [ "$lines" -gt "$LOG_LINES" ]; then
  tmp=$(mktemp "$STATE/.log.XXXXXX") || fail '日志空间不足'
  tail -n "$LOG_LINES" "$file" > "$tmp"
  cat "$tmp" > "$file"
  rm -f "$tmp"
 fi
}
log_data() {
 ensure_dirs
 trim_log "$STATE/client.log"; trim_log "$STATE/core.log"
 printf '{"ok":true,"client":%s,"core":%s}\n' \
  "$(json_file_string "$STATE/client.log")" "$(json_file_string "$STATE/core.log")"
}
view_profile() {
 id=$1; valid_id "$id" && exists "$id" || fail '配置不存在'
 file=$CONFIGS/$id.json
 [ -f "$file" ] && [ ! -L "$file" ] && [ "$(wc -c < "$file")" -le "$MAX" ] || fail '配置文件不可用'
 printf '{"ok":true,"id":"%s","name":"%s","source":"%s","url":"%s","content":%s}\n' \
  "$id" "$(json_quote "$(profile "$id" name)")" "$(json_quote "$(profile "$id" source)")" \
  "$(json_quote "$(profile "$id" url)")" "$(json_file_string "$file")"
}
edit_profile() {
 id=$1; name=$2; url=$3
 valid_id "$id" && exists "$id" || fail '配置不存在'
 valid_name "$name" || fail '名称无效'
 other=$(id_for_name "$name")
 [ -z "$other" ] || [ "$other" = "$id" ] || fail '同名配置已存在'
 source=$(profile "$id" source)
 if [ "$source" = subscription ]; then valid_url "$url" || fail '订阅 URL 无效'; fi
 "$UCI" set "singbox.$id.name=$name"
 if [ "$source" = subscription ]; then
  old_url=$(profile "$id" url)
  "$UCI" set "singbox.$id.url=$url"
  if [ "$url" != "$old_url" ]; then
   for ep_opt in upload download total expire traffic_updated; do "$UCI" -q delete "singbox.$id.$ep_opt" || :; done
  fi
 fi
 "$UCI" commit singbox
 chmod 600 /etc/config/singbox 2>/dev/null || :
 log_client info "配置已更新：$name"
 ok '配置已更新'
}
case "$ACTION" in
 status) status;;
 list) list_profiles;;
 download) lock; do_download "${1:-}" "${2:-}" "${3:-}" "${4:-0}";;
 update) lock; do_update "${1:-}" 0;;
 update-restart) lock; do_update_restart;;
 scheduled-update)
  lock; [ -n "$(running_pid)" ] || exit 0
  ensure_selected; [ "$(profile "$id" source)" = subscription ] || exit 0
  UPDATED=0; do_update "$id" 1
  [ "$UPDATED" != 0 ] || restart_internal;;
 view) view_profile "${1:-}";;
 edit) lock; edit_profile "${1:-}" "${2:-}" "${3:-}";;
 logs) log_data;;
 trim-logs) ensure_dirs; trim_log "$STATE/client.log"; trim_log "$STATE/core.log";;
 log-write)
  ensure_dirs
  if [ "$#" -ge 2 ]; then level=${1:-info}; message=${2:-}; else level=info; message=${1:-}; fi
  case "$level" in trace|debug|info|warn|error|fatal|panic) :;; *) level=info;; esac
  [ "${#message}" -le 300 ] || fail '日志内容过长'
  log_client "$level" "$message"
  trim_log "$STATE/client.log"; ok '已记录';;
 log-clear)
  ensure_dirs
  case "${1:-}" in client|core) : > "$STATE/${1}.log";; *) fail '日志类型无效';; esac
  ok '已清空';;
 import)
  lock; id=${1:-}; name=${2:-}; token=${3:-}; replace=${4:-0}; source=${5:-local}; url=${6:-}
  valid_name "$name" && valid_bool "$replace" || fail '参数无效'
  case "$source" in local) url='';; subscription) valid_url "$url" || fail '订阅 URL 无效';; *) fail '配置类型无效';; esac
  core_ok || fail '未安装兼容的官方 sing-box 核心'
  resolve_import_id "$id" "$name" "$replace"
  case "$token" in *[!a-f0-9]*|'') fail '上传令牌无效';; esac
  src=$STATE/uploads/$token; [ -f "$src" ] && [ ! -L "$src" ] || fail '上传不存在'
  tmp=$(mktemp "$CONFIGS/.import.XXXXXX") || fail '空间不足'
  trap 'rm -f "$tmp"; ctl_lock_release' EXIT
  trap 'rm -f "$tmp"; ctl_lock_release; exit 1' HUP INT TERM
  cp "$src" "$tmp" || fail '空间不足'; rm -f "$src"
  check_file "$tmp" "$name"; replace_file "$id" "$tmp" "$name" "$source" "$url" 1 import;;
 select)
  lock; id=${1:-}; apply=${2:-0}; valid_id "$id" && valid_bool "$apply" && exists "$id" || fail '配置不存在'
  [ -f "$CONFIGS/$id.json" ] || fail '配置文件缺失'
  old=$(cfg active_config); pid=$(running_pid)
  if [ -n "$pid" ] && [ "$id" != "$(running_id)" ] && [ "$apply" != 1 ]; then fail '切换运行配置须明确确认重启'; fi
  if [ -n "$pid" ] && [ "$id" != "$(running_id)" ]; then check_file "$CONFIGS/$id.json"; fi
  "$UCI" set "singbox.main.active_config=$id"; "$UCI" commit singbox
  if [ -n "$pid" ] && [ "$id" != "$(running_id)" ]; then
   sname=$(profile_label "$id")
   log_client info "当前配置：$sname"
   log_client info "重启内核"
   if ! service_restart_wait; then
    log_client error "重启失败"
    "$UCI" set "singbox.main.active_config=$old"; "$UCI" commit singbox
    old_name=$(profile_label "$old")
    log_client info "当前配置：$old_name"
    log_client info "重启内核"
    service_restart_wait || fail '切换失败，旧服务也未恢复'
    log_client info "重启成功"
    fail '切换失败，已恢复原配置'
   fi
   log_client info "重启成功"
   printf '%s\n' "$id" > "$STATE/running"
   write_panels "$id"
  fi
  ok '启动配置已选择';;
 start) lock; start_internal;;
 stop) lock; stop_internal;;
 restart) lock; restart_internal;;
 delete)
  lock; id=${1:-}; valid_id "$id" && exists "$id" || fail '配置不存在'
  [ "$id" != "$(cfg active_config)" ] || fail '不能删除已选择的配置'
  if [ -n "$(running_pid)" ] && [ "$id" = "$(running_id)" ]; then fail '不能删除正在运行的配置'; fi
  dname=$(profile_label "$id")
  rm -f "$CONFIGS/$id.json" "$BACKUPS/$id.json"
  "$UCI" -q delete "singbox.$id"; "$UCI" commit singbox
  log_client info "配置已删除：$dname"; ok '已删除';;
 apply-settings) lock; apply_settings "${1:-}" "${2:-}" "${3:-}" "${4:-}" "${5:-}";;
 save) lock; save_config "${1:-}" "${2:-}" "${3:-}" "${4:-}" "${5:-}" "${6:-}" "${7:-}";;
 boot-schedule)
  lock; "$INIT" enabled >/dev/null 2>&1 || exit 0
  delay=$(cfg startup_delay); valid_delay "$delay" || delay=10
  cancel_delay
  token=$(random_token) || fail '无法生成启动令牌'
  printf '%s' "$token" > "$STATE/boot-token"
  ( sleep "$delay"; "$0" boot-start "$token" >/dev/null 2>&1 ) &
  printf '%s\n' "$!" > "$STATE/boot-pid"
  ok '开机启动已安排';;
 boot-start)
  lock; [ -f "$STATE/boot-token" ] && [ "$(cat "$STATE/boot-token")" = "${1:-}" ] || exit 0
  rm -f "$STATE/boot-token" "$STATE/boot-pid"; start_internal;;
 *) fail '不支持的操作';;
esac

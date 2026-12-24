#!/bin/sh
set -u
umask 077
STATE=${SB_STATE:-/var/run/singbox}
MAP=${SB_DNS_MAP:-$STATE/dns-map.tsv}
ACTIVE=${SB_DIRECT_ACTIVE:-$STATE/direct-active}
PIDFILE=$STATE/dns-watch.pid
LOCKDIR=$STATE/dns-watch.lock
IFACEFILE=$STATE/dns-watch.iface
FIFO=$STATE/dns-watch.fifo
TCPDUMP=${SB_TCPDUMP:-$(command -v tcpdump 2>/dev/null || echo /usr/sbin/tcpdump)}
IDLE=${SB_DNS_IDLE:-120}
case "$IDLE" in ''|*[!0-9]*) IDLE=120;; esac
TP=''
AWK_PID=''
SELF=$0

mkdir -p "$STATE" 2>/dev/null || exit 1
chmod 700 "$STATE" 2>/dev/null || :

file_mtime() {
 m=$(stat -c '%Y' "$1" 2>/dev/null || stat -f '%m' "$1" 2>/dev/null || :)
 printf '%s' "$m"
}

valid_ifname() {
 case "$1" in ''|*[!a-zA-Z0-9_.:-]*) return 1;; esac
 [ ${#1} -le 15 ]
}

running_pid() {
 [ -f "$PIDFILE" ] || return 1
 p=$(cat "$PIDFILE" 2>/dev/null || :)
 case "$p" in ''|*[!0-9]*) return 1;; esac
 kill -0 "$p" 2>/dev/null || return 1
 printf '%s' "$p"
}

prune_map() {
 [ -f "$MAP" ] || return 0
 lines=$(wc -l < "$MAP" 2>/dev/null | tr -d ' ')
 case "$lines" in ''|*[!0-9]*) return 0;; esac
 [ "$lines" -le 10000 ] && return 0
 tmp=$MAP.tmp
 tail -n 5000 "$MAP" > "$tmp" 2>/dev/null || { rm -f "$tmp"; return 0; }
 chmod 600 "$tmp" 2>/dev/null || :
 mv -f "$tmp" "$MAP" 2>/dev/null || rm -f "$tmp"
}

prune_map_live() {
 [ -f "$MAP" ] || return 0
 lines=$(wc -l < "$MAP" 2>/dev/null | tr -d ' ')
 case "$lines" in ''|*[!0-9]*) return 0;; esac
 [ "$lines" -le 5000 ] && return 0
 tmp=$MAP.live.tmp
 tail -n 2500 "$MAP" > "$tmp" 2>/dev/null || { rm -f "$tmp" 2>/dev/null || :; return 0; }
 # 原地覆盖：保持正在追加写入的 awk 句柄仍然有效
 cat "$tmp" > "$MAP" 2>/dev/null || :
 rm -f "$tmp" 2>/dev/null || :
}

cleanup() {
 trap - 0 HUP INT TERM
 [ -z "$TP" ] || kill "$TP" 2>/dev/null || :
 [ -z "$AWK_PID" ] || kill "$AWK_PID" 2>/dev/null || :
 [ -z "$TP" ] || wait "$TP" 2>/dev/null || :
 [ -z "$AWK_PID" ] || wait "$AWK_PID" 2>/dev/null || :
 prune_map
 rm -f "$FIFO" "$PIDFILE" "$LOCKDIR/pid" 2>/dev/null || :
 rmdir "$LOCKDIR" 2>/dev/null || :
}

dns_parse() {
 awk -v out="$MAP" '
  function trim(s) { gsub(/^[ \t\r]+|[ \t\r]+$/, "", s); return s }
  function emit(client, ip, domain,   line) {
   domain = trim(domain)
   sub(/\.$/, "", domain)
   if (client == "" || ip == "" || domain == "") return
   if (domain !~ /^[A-Za-z0-9._-]+$/ || length(domain) > 253) return
   print client "\t" ip "\t" domain >> out
   fflush(out)
  }
  function flush_sni(   s, cand, best) {
   if (sni_client != "" && sni_dst != "" && sni_buf != "") {
    s = sni_buf
    best = ""
    while (match(s, /[a-z0-9][a-z0-9-]*[a-z0-9](\.[a-z0-9][a-z0-9-]*[a-z0-9])+/)) {
     cand = substr(s, RSTART, RLENGTH)
     s = substr(s, RSTART + RLENGTH)
     if (cand ~ /\.[a-z]{2,24}$/ && length(cand) <= 253 && length(cand) > length(best)) best = cand
    }
    if (best != "") emit(sni_client, sni_dst, best)
   }
   sni_client = ""; sni_dst = ""; sni_buf = ""
  }
  {
   line = $0
   sub(/^[ \t]+/, "", line)
   if (line !~ /^IP / && line !~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+ > /) {
    if (sni_client != "") sni_buf = sni_buf " " line
    next
   }
   flush_sni()
   sub(/^IP /, "", line)
   sep = index(line, " > ")
   if (!sep) next
   from = substr(line, 1, sep - 1)
   rest = substr(line, sep + 3)
   colon = index(rest, ": ")
   if (!colon) next
   to = substr(rest, 1, colon - 1)
   payload = substr(rest, colon + 2)

   if (to ~ /\.443$/ && from !~ /\.443$/) {
    client = from
    sub(/\.[0-9]+$/, "", client)
    dst = to
    sub(/\.[0-9]+$/, "", dst)
    if (client ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ && dst ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) {
     sni_client = client
     sni_dst = dst
     sni_buf = ""
    }
   }

   if (to ~ /\.53$/ && from !~ /\.53$/) {
    client = from
    sub(/\.[0-9]+$/, "", client)
    if (client !~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) next
    if (payload !~ /A\? /) next
    match(payload, /^[0-9]+/)
    tx = substr(payload, 1, RLENGTH)
    pending[client SUBSEP tx] = payload
    sub(/^[^?]*\? /, "", pending[client SUBSEP tx])
    sub(/ .*$/, "", pending[client SUBSEP tx])
    pending_count++
    if (pending_count > 4096) {
     for (key in pending) delete pending[key]
     pending_count = 0
    }
    next
   }

   if (from ~ /\.53$/ && to !~ /\.53$/) {
    client = to
    sub(/\.[0-9]+$/, "", client)
    if (client !~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) next
    if (payload !~ /^[0-9]+[*]? /) next
    match(payload, /^[0-9]+/)
    tx = substr(payload, 1, RLENGTH)
    key = client SUBSEP tx
    if (!(key in pending)) next
    domain = pending[key]
    delete pending[key]
    if (pending_count > 0) pending_count--
    scan = payload
    while (match(scan, /(^|[ ,])A [0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/)) {
     frag = substr(scan, RSTART, RLENGTH)
     sub(/^[ ,]/, "", frag)
     split(frag, parts, " ")
     if (parts[2] != "") emit(client, parts[2], domain)
     scan = substr(scan, RSTART + RLENGTH)
    }
   }
  }
  END { flush_sni() }'
}

start_capture() {
 rm -f "$FIFO" 2>/dev/null || :
 mkfifo "$FIFO" 2>/dev/null || return 1
 "$TCPDUMP" -i "$LAN" -t -nn -l -s 0 -A \
  '(udp port 53) or (tcp port 443 and tcp[((tcp[12] & 0xf0) >> 2)] = 0x16 and tcp[((tcp[12] & 0xf0) >> 2) + 1] = 0x03 and tcp[((tcp[12] & 0xf0) >> 2) + 5] = 0x01)' > "$FIFO" 2>/dev/null &
 TP=$!
 dns_parse < "$FIFO" &
 AWK_PID=$!
}

stop_capture() {
 [ -z "$TP" ] || kill "$TP" 2>/dev/null || :
 [ -z "$AWK_PID" ] || kill "$AWK_PID" 2>/dev/null || :
 wait "$TP" 2>/dev/null || :
 wait "$AWK_PID" 2>/dev/null || :
 TP=''
 AWK_PID=''
 rm -f "$FIFO" 2>/dev/null || :
}

run_watch() {
 LAN=${1:-br-lan}
 valid_ifname "$LAN" || exit 1
 [ -x "$TCPDUMP" ] || exit 1
 mkdir -p "$STATE" 2>/dev/null || exit 1
 if ! mkdir "$LOCKDIR" 2>/dev/null; then
  old=$(cat "$LOCKDIR/pid" 2>/dev/null || :)
  case "$old" in ''|*[!0-9]*) old=0;; esac
  [ "$old" -gt 0 ] && kill -0 "$old" 2>/dev/null && exit 0
  locked=$(file_mtime "$LOCKDIR")
  now=$(date +%s)
  case "$locked" in ''|*[!0-9]*) locked=0;; esac
  [ "$locked" -gt 0 ] && [ $((now - locked)) -lt 5 ] && exit 0
  rm -rf "$LOCKDIR" 2>/dev/null || :
  mkdir "$LOCKDIR" 2>/dev/null || exit 1
 fi
 printf '%s\n' "$$" > "$LOCKDIR/pid"
 printf '%s\n' "$$" > "$PIDFILE"
 printf '%s\n' "$LAN" > "$IFACEFILE"
 trap 'cleanup' 0
 trap 'exit 0' HUP INT TERM
 : >> "$MAP"
 chmod 600 "$MAP" 2>/dev/null || :
 while :; do
  active=$(file_mtime "$ACTIVE")
  now=$(date +%s)
  case "$active" in ''|*[!0-9]*) active=0;; esac
  [ "$active" -gt 0 ] || exit 0
  if [ "$active" -gt 0 ] && [ $((now - active)) -ge "$IDLE" ]; then
   exit 0
  fi
  start_capture || { sleep 2; continue; }
  while kill -0 "$TP" 2>/dev/null && kill -0 "$AWK_PID" 2>/dev/null; do
   sleep 5
   active=$(file_mtime "$ACTIVE")
   now=$(date +%s)
   case "$active" in ''|*[!0-9]*) active=0;; esac
   [ "$active" -gt 0 ] || { stop_capture; exit 0; }
   if [ "$active" -gt 0 ] && [ $((now - active)) -ge "$IDLE" ]; then
    stop_capture
    exit 0
   fi
   prune_map_live
  done
  stop_capture
  sleep 1
 done
}

case "${1:-}" in
 run) run_watch "${2:-br-lan}";;
 ensure)
  iface=${2:-br-lan}
  valid_ifname "$iface" || exit 1
  current=$(cat "$IFACEFILE" 2>/dev/null || :)
  if running_pid >/dev/null && [ "$current" = "$iface" ]; then exit 0; fi
  if running_pid >/dev/null; then
   sh "$SELF" stop >/dev/null 2>&1 || :
  fi
  ( sh "$SELF" run "$iface" >/dev/null 2>&1 </dev/null & ) || exit 1
  exit 0;;
 stop)
  p=$(running_pid 2>/dev/null || :)
  if [ -n "$p" ]; then
   kill "$p" 2>/dev/null || :
   n=0
   while kill -0 "$p" 2>/dev/null && [ "$n" -lt 20 ]; do
    sleep 1
    n=$((n + 1))
   done
   kill -9 "$p" 2>/dev/null || :
  fi
  rm -f "$PIDFILE" "$LOCKDIR/pid" "$IFACEFILE" "$FIFO" 2>/dev/null || :
  rmdir "$LOCKDIR" 2>/dev/null || :
  exit 0;;
 status)
  p=$(running_pid 2>/dev/null || :)
  [ -n "$p" ] || exit 1
  printf '%s\n' "$p"
  exit 0;;
 parse)
  dns_parse
  exit 0;;
 *) exit 1;;
esac

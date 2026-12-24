#!/bin/sh
set -u
umask 077
BASE=${SB_BASE:-/etc/singbox}
CONFIGS=$BASE/configs
STATE=${SB_STATE:-/var/run/singbox}
UCI=${SB_UCI:-uci}
JSONFILTER=${SB_JSONFILTER:-jsonfilter}
NFT=${SB_NFT:-$(command -v nft 2>/dev/null || echo /usr/sbin/nft)}
CONNTRACK=${SB_CONNTRACK:-$(command -v conntrack 2>/dev/null || echo /usr/sbin/conntrack)}
TCPDUMP=${SB_TCPDUMP:-$(command -v tcpdump 2>/dev/null || echo /usr/sbin/tcpdump)}
DNS_WATCH=${SB_DNS_WATCH:-/usr/libexec/singbox/dns-watch.sh}
LEASES=${SB_DHCP_LEASES:-/tmp/dhcp.leases}
MARK_HEX=0x100000
MARK_DEC=1048576
MAX_FLOWS=200
NOW=${SB_NOW:-$(date +%s)}
case "$NOW" in ''|*[!0-9]*) NOW=$(date +%s);; esac
TABLE=sb_direct_observe
NFT_SIG=$STATE/direct-nft.sig
FLOW_STATE=$STATE/direct-flows.tsv
DNSMAP=$STATE/dns-map.tsv
DEVICES=$STATE/direct-devices.tsv
ACTIVE=$STATE/direct-active

JSON_TAB=$(printf '\t')
JSON_CR=$(printf '\r')
JSON_NL='
'
JSON_Q=''
JSON_N=0

# 结果写入 JSON_Q，避免每条连接都 fork 子 shell（实测每次命令替换约 4ms）
json_quote() {
 case "$1" in
  *\\*|*\"*|*"$JSON_TAB"*|*"$JSON_CR"*|*"$JSON_NL"*)
   JSON_Q=$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\r/\\r/g; s/\t/\\t/g' | tr -d '\n');;
  *) JSON_Q=$1;;
 esac
}

# 结果写入 JSON_N
json_num() {
 case "${1:-}" in ''|*[!0-9]*) JSON_N=0;; *) JSON_N=$1;; esac
}

SNAP_TMP=''

cleanup_tmp() {
 [ -z "$SNAP_TMP" ] || rm -rf "$SNAP_TMP" 2>/dev/null || :
 rm -f "$NFT_SIG.tmp" 2>/dev/null || :
}

emit_error() {
 json_quote "$1"
 json_num "$NOW"
 printf '{"ok":false,"error":"%s","now":%s}\n' "$JSON_Q" "$JSON_N"
 exit 0
}

valid_ifname() {
 case "$1" in ''|*[!a-zA-Z0-9_.:-]*) return 1;; esac
 [ ${#1} -le 15 ]
}

valid_id() {
 case "$1" in ''|*[!a-zA-Z0-9_-]*) return 1;; esac
 [ ${#1} -le 48 ]
}

active_config() {
 id=''
 [ ! -f "$STATE/running" ] || id=$(cat "$STATE/running" 2>/dev/null || :)
 if ! valid_id "$id"; then id=$($UCI -q get singbox.main.active_config 2>/dev/null || :); fi
 valid_id "$id" && printf '%s' "$id"
}

lan_ifname() {
 lan=$($UCI -q get network.lan.device 2>/dev/null || :)
 if [ -z "$lan" ]; then
  lan=$($UCI -q get network.lan.ifname 2>/dev/null || :)
  lan=${lan%% *}
 fi
 valid_ifname "$lan" || lan=br-lan
 printf '%s' "$lan"
}

build_tun_list() {
 TUN_LIST=''
 id=$(active_config)
 file=$CONFIGS/$id.json
 if [ -n "$id" ] && [ -f "$file" ]; then
  names=$($JSONFILTER -i "$file" -e '@.inbounds[*].interface_name' 2>/dev/null || :)
  for name in $names; do
   valid_ifname "$name" || continue
   case " $TUN_LIST " in *" $name "*) :;; *) TUN_LIST="${TUN_LIST:+$TUN_LIST }$name";; esac
  done
 fi
 [ -n "$TUN_LIST" ] || TUN_LIST=tun0
}

ensure_nft() {
 sig="$LAN_IF|$TUN_LIST|new,established"
 if [ -f "$NFT_SIG" ] && [ "$(cat "$NFT_SIG" 2>/dev/null || :)" = "$sig" ] && "$NFT" list chain inet "$TABLE" forward >/dev/null 2>&1; then
  return 0
 fi
 tmp=$(mktemp "$STATE/.direct-nft.XXXXXX") || { NFT_ERROR='无法创建规则临时文件'; return 1; }
 {
  printf 'table inet %s {\n' "$TABLE"
  printf ' chain forward {\n'
  printf '  type filter hook forward priority -10; policy accept;\n'
  printf '  ct state new,established'
  printf ' ct mark & %s == 0' "$MARK_HEX"
  for name in $TUN_LIST; do printf ' oifname != "%s"' "$name"; done
  printf ' oifname != "%s"' "$LAN_IF"
  printf ' ct mark set ct mark | %s\n' "$MARK_HEX"
  printf ' }\n'
  printf '}\n'
 } > "$tmp"
 "$NFT" delete table inet "$TABLE" >/dev/null 2>&1 || :
 if ! err=$("$NFT" -f "$tmp" 2>&1); then
  NFT_ERROR=$err
  rm -f "$tmp" 2>/dev/null || :
  return 1
 fi
 rm -f "$tmp" 2>/dev/null || :
 printf '%s\n' "$sig" > "$NFT_SIG.tmp" && mv -f "$NFT_SIG.tmp" "$NFT_SIG" || :
 return 0
}

enable_acct() {
 ACCOUNTING=0
 acct=${SB_CONNTRACK_ACCT:-/proc/sys/net/netfilter/nf_conntrack_acct}
 if [ ! -r "$acct" ]; then
  command -v modprobe >/dev/null 2>&1 && modprobe nf_conntrack_acct 2>/dev/null || :
 fi
 if [ -r "$acct" ]; then
  [ "$(cat "$acct" 2>/dev/null || :)" = 1 ] || printf '1\n' > "$acct" 2>/dev/null || :
  [ "$(cat "$acct" 2>/dev/null || :)" = 1 ] && ACCOUNTING=1
 fi
}

start_dns_watch() {
 DNS_OK=0
 [ -f "$DNS_WATCH" ] || return 0
 [ -x "$TCPDUMP" ] || return 0
 mkdir -p "$STATE" 2>/dev/null || :
 : > "$ACTIVE"
 if SB_STATE="$STATE" SB_DNS_MAP="$DNSMAP" SB_DIRECT_ACTIVE="$ACTIVE" SB_TCPDUMP="$TCPDUMP" sh "$DNS_WATCH" ensure "$LAN_IF" >/dev/null 2>&1; then
  DNS_OK=1
 fi
}

build_devices() {
 if [ -r "$LEASES" ]; then
  awk 'NF >= 4 && $3 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ && $4 != "" && $4 != "*" && $4 != "-" {
   name = $4
   gsub(/[|\t\r\n]/, "_", name)
   print $3 "|" name
  }' "$LEASES" > "$DEVICES" 2>/dev/null || : > "$DEVICES"
 else
  : > "$DEVICES"
 fi
}

snapshot() {
 mkdir -p "$STATE" 2>/dev/null || exit 1
 chmod 700 "$STATE" 2>/dev/null || :
 : > "$ACTIVE"
 [ -x "$NFT" ] || emit_error '未安装 nftables，无法创建系统直连观察规则'
 [ -x "$CONNTRACK" ] || emit_error '未安装 conntrack，无法读取系统直连连接'
 LAN_IF=$(lan_ifname)
 build_tun_list
 NFT_ERROR=''
 ensure_nft || emit_error "创建系统直连观察规则失败：${NFT_ERROR:-nft 执行失败}"
 enable_acct
 start_dns_watch
 build_devices
 [ -f "$DNSMAP" ] || : > "$DNSMAP"
 [ -f "$FLOW_STATE" ] || : > "$FLOW_STATE"
 # 每进程独立临时目录：并发快照时不能互相删除对方的临时文件
 SNAP_TMP=$(mktemp -d "$STATE/.direct-tmp.XXXXXX") || emit_error '创建连接临时文件失败'
 raw=$SNAP_TMP/conntrack.txt
 state_new=$SNAP_TMP/state.tsv
 : > "$state_new"
 acct_flag=false; [ "$ACCOUNTING" = 1 ] && acct_flag=true
 dns_flag=false; [ "$DNS_OK" = 1 ] && dns_flag=true
 json_num "$NOW"
 # 单次 awk 完成：解析 conntrack、延续首次出现时间、截断、关联设备与域名、输出 JSON
 collect() {
  : > "$state_new"
  "$CONNTRACK" -L -o extended > "$raw" 2>/dev/null || return 1
  payload=$(awk -v bit="$MARK_DEC" -v now="$JSON_N" -v max="$MAX_FLOWS" -v stateout="$state_new" \
  -v acct="$acct_flag" -v dnsflag="$dns_flag" '
  function hexdec(s, i, d, n) {
   s = tolower(substr(s, 3))
   if (s == "") return -1
   n = 0
   for (i = 1; i <= length(s); i++) {
    d = index("0123456789abcdef", substr(s, i, 1)) - 1
    if (d < 0) return -1
    n = n * 16 + d
   }
   return n
  }
  function is_marked(value, n) {
   if (value ~ /^0x/) n = hexdec(value)
   else n = value + 0
   if (n < 0) return 0
   return int(n / bit) % 2 == 1
  }
  function esc(s,   out, i, c) {
   # 字段都来自单行来源（conntrack 行、已校验域名、已清洗设备名），只需转义引号与反斜杠
   if (index(s, "\\") == 0 && index(s, "\"") == 0) return s
   out = ""
   for (i = 1; i <= length(s); i++) {
    c = substr(s, i, 1)
    if (c == "\\") out = out "\\\\"
    else if (c == "\"") out = out "\\\""
    else if (c == "\r") out = out "\\r"
    else if (c == "\t") out = out "\\t"
    else if (c == "\n") continue
    else out = out c
   }
   return out
  }
  function num(s) { return (s ~ /^[0-9]+$/) ? s : "0" }
  function better(a, b) { return ups[a] > ups[b] || (ups[a] == ups[b] && downs[a] > downs[b]) }
  function top_insert(idx,   j) {
   j = ntop + 1
   while (j > 1 && better(idx, top[j - 1])) { top[j] = top[j - 1]; j-- }
   top[j] = idx
   ntop++
  }
  FILENAME == ARGV[1] {
   tab = index($0, "\t")
   if (tab > 1) first[substr($0, 1, tab - 1)] = substr($0, tab + 1)
   next
  }
  FILENAME == ARGV[2] {
   split($0, fields, "|")
   if (fields[1] != "" && fields[2] != "") device[fields[1]] = fields[2]
   next
  }
  FILENAME == ARGV[3] {
   if (split($0, fields, "\t") >= 3) {
    key = fields[1] SUBSEP fields[2]
    if (!(key in dnseen)) { dnseen[key] = 1; dnsentries++ }
    if (fields[1] != "" && fields[2] != "" && fields[3] != "") dns[key] = fields[3]
   }
   next
  }
  {
   if ($0 !~ /^(ipv4|ipv6)[ \t]/) next
   proto = $3
   if (proto !~ /^[a-z0-9]+$/) next
   marked = 0
   rest = $0
   while (match(rest, /(^| )mark=[^ ]+/)) {
    frag = substr(rest, RSTART, RLENGTH)
    sub(/^.*mark=/, "", frag)
    if (is_marked(frag)) { marked = 1; break }
    rest = substr(rest, RSTART + RLENGTH)
   }
   if (!marked) next
   src = ""; dst = ""; sport = ""; dport = ""; up = 0; down = 0; bcount = 0
   for (i = 4; i <= NF; i++) {
    p = index($i, "=")
    if (!p) continue
    key = substr($i, 1, p - 1)
    value = substr($i, p + 1)
    if (key == "src" && src == "") src = value
    else if (key == "dst" && dst == "") dst = value
    else if (key == "sport" && sport == "") sport = value
    else if (key == "dport" && dport == "") dport = value
    else if (key == "bytes") {
     bcount++
     if (bcount == 1) up = value
     else if (bcount == 2) down = value
    }
   }
   if (src == "" || dst == "") next
   id = proto "|" src "|" sport "|" dst "|" dport
   seen = first[id] + 0
   if (seen <= 0) seen = now
   print id "\t" seen > stateout
   n++
   ids[n] = id; protos[n] = proto; srcs[n] = src; sports[n] = sport; dsts[n] = dst; dports[n] = dport
   ups[n] = up + 0; downs[n] = down + 0; seens[n] = seen
   if (ntop < max) top_insert(n)
   else if (better(n, top[max])) { ntop--; top_insert(n) }
   else dropped = 1
  }
  END {
   total = n + 0
   if (dropped) shown = ntop
   else { shown = total; for (i = 1; i <= total; i++) top[i] = i }
   printf "{\"ok\":true,\"now\":%s,\"accounting\":%s,\"dns\":%s,\"dns_entries\":%s,\"total_flows\":%s,\"shown_flows\":%s,\"truncated\":%s,\"flows\":[", num(now), acct, dnsflag, dnsentries + 0, total, shown, (total > shown ? "true" : "false")
   comma = ""
   for (k = 1; k <= shown; k++) {
    i = top[k]
    key = srcs[i] SUBSEP dsts[i]
    domain = (key in dns) ? dns[key] : ""
    name = (srcs[i] in device) ? device[srcs[i]] : ""
    printf "%s{\"id\":\"%s\",\"proto\":\"%s\",\"src\":\"%s\",\"src_port\":\"%s\",\"dst\":\"%s\",\"dst_port\":\"%s\",\"device\":\"%s\",\"domain\":\"%s\",\"upload_bytes\":%.0f,\"download_bytes\":%.0f,\"first_seen\":%s}", comma, esc(ids[i]), esc(protos[i]), esc(srcs[i]), esc(sports[i]), esc(dsts[i]), esc(dports[i]), esc(name), esc(domain), ups[i], downs[i], num(seens[i])
    comma = ","
   }
   printf "]}\n"
  }' "$FLOW_STATE" "$DEVICES" "$DNSMAP" "$raw") || return 1
  return 0
 }
 if ! collect; then emit_error '读取 conntrack 连接失败'; fi
 # 并发快照可能拿到被截断的 conntrack 导出：上一轮有连接、本轮解析为 0 且 conntrack 仍有连接时重试一次
 case "$payload" in
  *'"total_flows":0'*)
   if [ -s "$FLOW_STATE" ] && [ -n "$("$CONNTRACK" -L 2>/dev/null | head -n 1)" ]; then
    if ! collect; then emit_error '读取 conntrack 连接失败'; fi
   fi;;
 esac
 mv -f "$state_new" "$FLOW_STATE" 2>/dev/null || :
 printf '%s\n' "$payload"
 exit 0
}

cleanup() {
 [ -x "$NFT" ] && "$NFT" delete table inet "$TABLE" >/dev/null 2>&1 || :
 [ -f "$DNS_WATCH" ] && SB_STATE="$STATE" sh "$DNS_WATCH" stop >/dev/null 2>&1 || :
 rm -f "$NFT_SIG" "$NFT_SIG.tmp" "$FLOW_STATE" "$DNSMAP" "$DEVICES" "$ACTIVE" "$STATE"/.direct-* 2>/dev/null || :
 exit 0
}

case "${1:-}" in
 snapshot)
  trap 'cleanup_tmp' 0
  snapshot;;
 cleanup) cleanup;;
 *) exit 1;;
esac

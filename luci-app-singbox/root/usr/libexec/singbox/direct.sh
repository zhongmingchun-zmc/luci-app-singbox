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

json_quote() {
 printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\r/\\r/g; s/\t/\\t/g' | tr -d '\n'
}

json_num() {
 case "${1:-}" in ''|*[!0-9]*) printf '0';; *) printf '%s' "$1";; esac
}

cleanup_tmp() {
 rm -f "$STATE"/.direct-* 2>/dev/null || :
 rm -f "$NFT_SIG.tmp" 2>/dev/null || :
}

emit_error() {
 printf '{"ok":false,"error":"%s","now":%s}\n' "$(json_quote "$1")" "$(json_num "$NOW")"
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

parse_conntrack() {
 awk -v bit="$MARK_DEC" '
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
  /^(ipv4|ipv6)[ \t]/ {
   proto = $3
   if (proto !~ /^[a-z0-9]+$/) next
   src = ""; dst = ""; sport = ""; dport = ""; up = 0; down = 0; bcount = 0; marked = 0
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
    } else if (key == "mark" && is_marked(value)) marked = 1
   }
   if (!marked || src == "" || dst == "") next
   printf "%s|%s|%s|%s|%s|%.0f|%.0f\n", proto, src, sport, dst, dport, up, down
  }'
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
 raw=$(mktemp "$STATE/.direct-raw.XXXXXX") || emit_error '创建连接临时文件失败'
 if ! "$CONNTRACK" -L -o extended > "$raw" 2>/dev/null; then emit_error '读取 conntrack 连接失败'; fi
 flows=$(mktemp "$STATE/.direct-flows.XXXXXX") || emit_error '创建连接临时文件失败'
 parse_conntrack < "$raw" > "$flows"
 total=$(wc -l < "$flows" 2>/dev/null | tr -d ' ')
 case "$total" in ''|*[!0-9]*) total=0;; esac
 enriched=$(mktemp "$STATE/.direct-enriched.XXXXXX") || emit_error '创建连接临时文件失败'
 limited=$(mktemp "$STATE/.direct-limited.XXXXXX") || emit_error '创建连接临时文件失败'
 state_new=$(mktemp "$STATE/.direct-state.XXXXXX") || emit_error '创建连接临时文件失败'
 [ -f "$FLOW_STATE" ] || : > "$FLOW_STATE"
 : > "$state_new"
 awk -F '|' -v now="$NOW" -v stateout="$state_new" '
  FILENAME == ARGV[1] {
   tab = index($0, "\t")
   if (tab > 1) first[substr($0, 1, tab - 1)] = substr($0, tab + 1)
   next
  }
  {
   id = $1 "|" $2 "|" $3 "|" $4 "|" $5
   seen = first[id] + 0
   if (seen <= 0) seen = now
   print id "\t" seen > stateout
   print $0 "|" seen
  }' "$FLOW_STATE" "$flows" > "$enriched"
 mv -f "$state_new" "$FLOW_STATE" 2>/dev/null || :
 if [ "$total" -gt "$MAX_FLOWS" ]; then
  if ! LC_ALL=C sort -t '|' -k6,6nr -k7,7nr "$enriched" > "$limited" 2>/dev/null; then
   cp "$enriched" "$limited" 2>/dev/null || :
  fi
  head -n "$MAX_FLOWS" "$limited" > "$limited.cut" 2>/dev/null || :
  mv -f "$limited.cut" "$limited" 2>/dev/null || :
 else
  cp "$enriched" "$limited" 2>/dev/null || :
 fi
 [ -f "$DEVICES" ] || : > "$DEVICES"
 [ -f "$DNSMAP" ] || : > "$DNSMAP"
 joined=$(mktemp "$STATE/.direct-joined.XXXXXX") || emit_error '创建连接临时文件失败'
 awk '
  FILENAME == ARGV[1] {
   split($0, fields, "|")
   if (fields[1] != "" && fields[2] != "") device[fields[1]] = fields[2]
   next
  }
  FILENAME == ARGV[2] {
   split($0, fields, "\t")
   if (fields[1] != "" && fields[2] != "" && fields[3] != "") {
    dns[fields[1] SUBSEP fields[2]] = fields[3]
   }
   next
  }
  {
   split($0, fields, "|")
   if (fields[1] == "" || fields[2] == "" || fields[4] == "") next
   key = fields[2] SUBSEP fields[4]
   domain = (key in dns) ? dns[key] : ""
   name = (fields[2] in device) ? device[fields[2]] : ""
   print $0 "|" domain "|" name
  }' "$DEVICES" "$DNSMAP" "$limited" > "$joined"
 shown=$(wc -l < "$joined" 2>/dev/null | tr -d ' ')
 case "$shown" in ''|*[!0-9]*) shown=0;; esac
 dns_entries=$(awk -F '\t' 'NF >= 3 && !seen[$1 SUBSEP $2]++ { n++ } END { print n + 0 }' "$DNSMAP" 2>/dev/null || echo 0)
 case "$dns_entries" in ''|*[!0-9]*) dns_entries=0;; esac
 printf '{"ok":true,"now":%s,"accounting":%s,"dns":%s,"dns_entries":%s,"total_flows":%s,"shown_flows":%s,"truncated":%s,"flows":[' \
  "$(json_num "$NOW")" "$([ "$ACCOUNTING" = 1 ] && echo true || echo false)" "$([ "$DNS_OK" = 1 ] && echo true || echo false)" \
  "$dns_entries" "$total" "$shown" "$([ "$total" -gt "$shown" ] && echo true || echo false)"
 comma=''
 while IFS='|' read -r proto src sport dst dport up down first_seen domain device; do
  [ -n "$proto" ] && [ -n "$src" ] && [ -n "$dst" ] || continue
  up=$(json_num "$up"); down=$(json_num "$down"); first_seen=$(json_num "$first_seen")
  flow_id="$proto|$src|$sport|$dst|$dport"
  printf '%s{"id":"%s","proto":"%s","src":"%s","src_port":"%s","dst":"%s","dst_port":"%s","device":"%s","domain":"%s","upload_bytes":%s,"download_bytes":%s,"first_seen":%s}' \
   "$comma" "$(json_quote "$flow_id")" "$(json_quote "$proto")" "$(json_quote "$src")" "$(json_quote "$sport")" \
   "$(json_quote "$dst")" "$(json_quote "$dport")" "$(json_quote "$device")" "$(json_quote "$domain")" "$up" "$down" "$first_seen"
  comma=,
 done < "$joined"
 printf ']}\n'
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

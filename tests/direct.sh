#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT HUP INT TERM
mkdir -p "$root/bin" "$root/base/configs" "$root/state"
cat > "$root/bin/uci" <<'SH'
#!/bin/sh
if [ "${1:-}" = "-q" ] && [ "${2:-}" = "get" ]; then
 case "${3:-}" in
  singbox.main.active_config) echo cfg; exit 0;;
  network.lan.device) echo br-lan; exit 0;;
 esac
fi
exit 1
SH
cat > "$root/bin/jsonfilter" <<'SH'
#!/bin/sh
echo sb-tun
SH
cat > "$root/bin/nft" <<'SH'
#!/bin/sh
echo "$*" >> "$MOCK_ROOT/nft-calls"
case "${1:-}" in
 list) [ -f "$MOCK_ROOT/rules" ] && exit 0 || exit 1;;
 delete) exit 0;;
 -f) cp "$2" "$MOCK_ROOT/rules"; exit 0;;
esac
exit 0
SH
cat > "$root/bin/conntrack" <<'SH'
#!/bin/sh
cat "$MOCK_ROOT/conntrack.txt"
SH
cat > "$root/bin/dns-watch" <<'SH'
#!/bin/sh
case "${1:-}" in
 ensure) printf '%s\n' "${2:-}" > "$MOCK_ROOT/dns-iface"; exit 0;;
 stop) : > "$MOCK_ROOT/dns-stopped"; exit 0;;
esac
exit 1
SH
cat > "$root/bin/fake-tcpdump" <<'SH'
#!/bin/sh
cat "$MOCK_ROOT/dns-lines.txt"
SH
chmod +x "$root/bin/uci" "$root/bin/jsonfilter" "$root/bin/nft" "$root/bin/conntrack" "$root/bin/dns-watch" "$root/bin/fake-tcpdump"
printf '%s\n' '{"inbounds":[{"type":"tun","interface_name":"sb-tun"}]}' > "$root/base/configs/cfg.json"
printf '%s\n' '1700000000 aa:bb:cc:dd:ee:ff 192.168.100.23 phone *' > "$root/leases"
printf '%s\n' '192.168.100.23	93.184.216.34	api.example.cn' > "$root/state/dns-map.tsv"
printf '%s\n' '1' > "$root/acct"

cat > "$root/conntrack.txt" <<'EOF'
ipv4 2 tcp 6 431999 ESTABLISHED src=192.168.100.23 dst=93.184.216.34 sport=53001 dport=443 src=93.184.216.34 dst=192.168.100.23 sport=443 dport=53001 packets=10 bytes=1000 packets=20 bytes=2000 mark=0x100000 use=1
ipv4 2 tcp 6 431999 ESTABLISHED src=192.168.100.25 dst=198.51.100.9 sport=53003 dport=443 src=198.51.100.9 dst=192.168.100.25 sport=443 dport=53003 packets=3 bytes=300 packets=4 bytes=400 mark=0x300000 use=1
ipv4 2 udp 17 29 src=192.168.100.24 dst=5.6.7.8 sport=53002 dport=443 packets=1 bytes=64 src=5.6.7.8 dst=192.168.100.24 sport=443 dport=53002 mark=0 use=1
EOF

run_snapshot() {
 MOCK_ROOT="$root" SB_BASE="$root/base" SB_STATE="$root/state" SB_UCI="$root/bin/uci" \
 SB_JSONFILTER="$root/bin/jsonfilter" SB_NFT="$root/bin/nft" SB_CONNTRACK="$root/bin/conntrack" \
 SB_DNS_WATCH="$root/bin/dns-watch" SB_DHCP_LEASES="$root/leases" SB_CONNTRACK_ACCT="$root/acct" \
 SB_NOW="$1" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/direct.sh" snapshot
}

run_snapshot 1700000100 > "$root/out1.json"
python3 - "$root/out1.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
assert d['ok'] is True and d['accounting'] is True and d['dns'] is True, d
assert d['total_flows'] == 2 and d['shown_flows'] == 2, d
f = next(item for item in d['flows'] if item['src'] == '192.168.100.23')
assert f['id'] == 'tcp|192.168.100.23|53001|93.184.216.34|443', f
assert f['src'] == '192.168.100.23' and f['dst'] == '93.184.216.34' and f['dst_port'] == '443', f
assert f['device'] == 'phone' and f['domain'] == 'api.example.cn', f
assert f['upload_bytes'] == 1000 and f['download_bytes'] == 2000 and f['first_seen'] == 1700000100, f
unknown = next(item for item in d['flows'] if item['src'] == '192.168.100.25')
assert unknown['device'] == '' and unknown['domain'] == '', unknown
assert unknown['upload_bytes'] == 300 and unknown['download_bytes'] == 400, unknown
PY
grep -q 'ct state new,established ct mark & 0x100000 == 0 oifname != "sb-tun" oifname != "br-lan" ct mark set ct mark | 0x100000' "$root/rules"
[ "$(cat "$root/dns-iface")" = 'br-lan' ]

cat > "$root/conntrack.txt" <<'EOF'
ipv4 2 tcp 6 431999 ESTABLISHED src=192.168.100.23 dst=93.184.216.34 sport=53001 dport=443 src=93.184.216.34 dst=192.168.100.23 sport=443 dport=53001 packets=30 bytes=4000 packets=50 bytes=6000 mark=1048576 use=1
EOF
run_snapshot 1700000160 > "$root/out2.json"
python3 - "$root/out2.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
f = d['flows'][0]
assert f['upload_bytes'] == 4000 and f['download_bytes'] == 6000, f
assert f['first_seen'] == 1700000100, f
PY

rules_before=$(grep -c '^-f ' "$root/nft-calls")
run_snapshot 1700000170 > /dev/null
[ "$(grep -c '^-f ' "$root/nft-calls")" -eq "$rules_before" ]
printf '%s\n' 'br-lan|sb-tun' > "$root/state/direct-nft.sig"
run_snapshot 1700000180 > /dev/null
[ "$(grep -c '^-f ' "$root/nft-calls")" -eq $((rules_before + 1)) ]
grep -q 'ct state new,established' "$root/rules"

SB_STATE="$root/dns-state" SB_DNS_MAP="$root/dns-state/map" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" parse <<'EOF'
IP 192.168.100.23.53001 > 192.168.100.1.53: 12345+ A? api.example.cn. (33)
IP 192.168.100.1.53 > 192.168.100.23.53001: 12345 2/0/0 A 93.184.216.34, A 93.184.216.35 (60)
IP 192.168.100.24.53002 > 192.168.100.1.53: 22222+ AAAA? v6.example.com. (32)
IP 192.168.100.1.53 > 192.168.100.24.53002: 22222 0/1/0 AAAA 2606:4700::1 (58)
EOF
python3 - "$root/dns-state/map" <<'PY'
import sys
lines = [line.split('\t') for line in open(sys.argv[1], encoding='utf-8').read().splitlines()]
assert lines == [
    ['192.168.100.23', '93.184.216.34', 'api.example.cn'],
    ['192.168.100.23', '93.184.216.35', 'api.example.cn'],
], lines
PY

SB_STATE="$root/dns-real" SB_DNS_MAP="$root/dns-real/map" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" parse <<'EOF'
IP (tos 0x0, ttl 64, id 31200, offset 0, flags [DF], proto UDP (17), length 60)
    192.168.100.127.54042 > 192.168.100.1.53: 57132+ A? api.miwifi.com. (32)
IP (tos 0x0, ttl 63, id 244, offset 0, flags [none], proto UDP (17), length 135)
    192.168.100.1.53 > 192.168.100.127.54042: 57132 4/0/1 api.miwifi.com. A 111.206.191.203, api.miwifi.com. A 123.125.103.247 (107)
IP (tos 0x0, ttl 64, id 25779, offset 0, flags [none], proto UDP (17), length 73)
    192.168.100.202.57232 > 192.168.100.1.53: 54684+ [1au] A? www.kuaishou.com. (45)
IP (tos 0x0, ttl 63, id 245, offset 0, flags [none], proto UDP (17), length 173)
    192.168.100.1.53 > 192.168.100.202.57232: 54684* 1/0/0 www.kuaishou.com. CNAME multi-az-www-api-ipv6.kuaishou.com., multi-az-www-api-ipv6.kuaishou.com. A 103.102.202.125 (145)
EOF
python3 - "$root/dns-real/map" <<'PY'
import sys
lines = [line.split('\t') for line in open(sys.argv[1], encoding='utf-8').read().splitlines()]
assert lines == [
    ['192.168.100.127', '111.206.191.203', 'api.miwifi.com'],
    ['192.168.100.127', '123.125.103.247', 'api.miwifi.com'],
    ['192.168.100.202', '103.102.202.125', 'www.kuaishou.com'],
], lines
PY

SB_STATE="$root/sni-state" SB_DNS_MAP="$root/sni-state/map" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" parse <<'EOF'
IP 192.168.100.202.62887 > 103.102.202.106.443: Flags [P.], seq 1:518, ack 1, win 65535, length 517
E..-..@.@.....d.gf.j.....Z.~[+.oP........
......./.5.............www.kuaishou.com..........
.................#....P..Z1.......
IP 192.168.100.202.62888 > 106.38.254.82.443: Flags [P.], seq 1:518, ack 1, win 65535, length 517
E..-..@.@.....d.j&.R.......9....P....
......./.5.............p2-ad.adkwai.com..........
IP 103.102.202.106.443 > 192.168.100.202.62887: Flags [.], seq 1:1441, ack 517, win 83, length 1440
E...<.@.3.w.j&.R..d............>P..S....
EOF
python3 - "$root/sni-state/map" <<'PY'
import sys
lines = [line.split('\t') for line in open(sys.argv[1], encoding='utf-8').read().splitlines()]
assert lines == [
    ['192.168.100.202', '103.102.202.106', 'www.kuaishou.com'],
    ['192.168.100.202', '106.38.254.82', 'p2-ad.adkwai.com'],
], lines
PY

cat > "$root/dns-lines.txt" <<'EOF'
IP 192.168.100.23.53001 > 192.168.100.1.53: 33333+ A? watch.example.cn. (34)
IP 192.168.100.1.53 > 192.168.100.23.53001: 33333 1/0/0 A 203.0.113.8 (50)
EOF
mkdir -p "$root/watch-state"
: > "$root/watch-state/active"
watch_env="SB_STATE=$root/watch-state SB_DNS_MAP=$root/watch-state/map SB_DIRECT_ACTIVE=$root/watch-state/active SB_TCPDUMP=$root/bin/fake-tcpdump SB_DNS_IDLE=30"
env $watch_env MOCK_ROOT="$root" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" ensure br-lan
n=0
while [ "$n" -lt 6 ] && ! grep -q '203.0.113.8	watch.example.cn' "$root/watch-state/map" 2>/dev/null; do
 sleep 1
 n=$((n + 1))
done
grep -q '203.0.113.8	watch.example.cn' "$root/watch-state/map"
env $watch_env MOCK_ROOT="$root" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" status >/dev/null
env $watch_env MOCK_ROOT="$root" sh "$repo/luci-app-singbox/root/usr/libexec/singbox/dns-watch.sh" stop
[ ! -e "$root/watch-state/dns-watch.pid" ]

MOCK_ROOT="$root" SB_BASE="$root/base" SB_STATE="$root/state" SB_NFT="$root/bin/nft" \
SB_CONNTRACK="$root/bin/conntrack" SB_DNS_WATCH="$root/bin/dns-watch" \
sh "$repo/luci-app-singbox/root/usr/libexec/singbox/direct.sh" cleanup
[ -f "$root/dns-stopped" ]
[ ! -e "$root/state/direct-flows.tsv" ] && [ ! -e "$root/state/dns-map.tsv" ]
grep -q 'delete table inet sb_direct_observe' "$root/nft-calls"
echo 'direct tests passed'

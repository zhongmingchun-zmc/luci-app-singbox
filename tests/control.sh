#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT HUP INT TERM
mkdir -p "$root/bin" "$root/data/configs" "$root/data/backups" "$root/state"
for cmd in uci jsonfilter ubus sing-box init curl pidof; do ln -s "$repo/tests/mock.py" "$root/bin/$cmd"; done
cat > "$root/uci.json" <<'JSON'
{"main.active_config":"","main.auto_update":"0","main.update_cron":"0 9,19 * * *","main.startup_delay":"10","main.panel_url":""}
JSON
export MOCK_ROOT="$root" SBL_BASE="$root/data" SBL_STATE="$root/state" SBL_UCI="$root/bin/uci" SBL_CORE="$root/bin/sing-box" SBL_INIT="$root/bin/init" SBL_CRON="$root/crontab"
PATH="$root/bin:$PATH"; export PATH
ctl="$repo/luci-app-singbox-lite/root/usr/libexec/singbox-lite/control.sh"
printf '{ "outbounds": [] }\n' > "$root/download.json"
"$ctl" download home Home https://example.invalid/config.json 0 | grep -q '"ok":true'
cmp "$root/download.json" "$root/data/configs/home.json"
"$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 0 | grep -q '"ok":true'
generated=$("$ctl" list | python3 -c 'import json,sys; print(next(p["id"] for p in json.load(sys.stdin)["profiles"] if p["name"] == "HTTP 配置"))')
case "$generated" in p[0-9]*) :;; *) echo 'timestamp ID not generated' >&2; exit 1;; esac
[ -f "$root/data/configs/$generated.json" ]
if "$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 0 > "$root/result"; then echo 'duplicate name accepted' >&2; exit 1; fi
"$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 1 | grep -q '"ok":true'
if "$ctl" download '' '' http://example.invalid/config.json 0 > "$root/result"; then echo 'empty name accepted' >&2; exit 1; fi
"$ctl" select home 0 | grep -q '"ok":true'
"$ctl" start | grep -q '"ok":true'
"$ctl" status | grep -q '"state":"running"'
printf '{"second":true}\n' > "$root/download.json"
"$ctl" download second Second https://example.invalid/second 0 >/dev/null
: > "$root/fail-next-restart"
if "$ctl" select second 1 > "$root/result"; then echo 'failed switch succeeded' >&2; exit 1; fi
[ "$("$SBL_UCI" get singbox-lite.main.active_config)" = home ]
"$ctl" status | grep -q '"actual":"home"'
printf 'broken' > "$root/download.json"
printf '{ "outbounds": [] }\n' > "$root/expected.json"
if "$ctl" update home > "$root/result"; then echo 'invalid update succeeded' >&2; exit 1; fi
cmp "$root/expected.json" "$root/data/configs/home.json"
grep -q '"ok":false' "$root/result"
printf '{"changed":true}\n' > "$root/download.json"
: > "$root/fail-next-restart"
if "$ctl" update home > "$root/result"; then echo 'failed restart succeeded' >&2; exit 1; fi
cmp "$root/expected.json" "$root/data/configs/home.json"
grep -q '已恢复旧配置' "$root/result"
"$ctl" stop | grep -q '"ok":true'
"$ctl" update home | grep -q '"ok":true'
"$ctl" status | grep -q '"state":"stopped"'
"$ctl" apply-settings 1 '0 9,19 * * *' 10 'http://192.168.1.1:9090/ui/' 0 | grep -q '"ok":true'
[ "$(grep -c 'singbox-lite-managed' "$root/crontab")" -eq 1 ]
grep -q '^0 9,19 \* \* \* /usr/libexec/singbox-lite/update.sh' "$root/crontab"
"$ctl" apply-settings 1 '*/15 8-18 * * 1-5' 10 '' 0 >/dev/null
[ "$(grep -c 'singbox-lite-managed' "$root/crontab")" -eq 1 ]
"$ctl" apply-settings 1 '0 9,19 * * *' 1 '' 1 >/dev/null
"$ctl" boot-schedule >/dev/null
"$ctl" stop >/dev/null
sleep 2
"$ctl" status | grep -q '"state":"stopped"'
if "$ctl" download '../bad' Bad https://example.invalid/bad 0 > "$root/result"; then echo 'bad ID accepted' >&2; exit 1; fi
if "$ctl" apply-settings 1 '60 * * * *' 10 '' 0 > "$root/result"; then echo 'bad cron accepted' >&2; exit 1; fi
if "$ctl" apply-settings 1 '0 9 * * *;reboot' 10 '' 0 > "$root/result"; then echo 'cron injection accepted' >&2; exit 1; fi
cat > "$root/download.json" <<'JSON'
{"services":[{"type":"api","listen":"0.0.0.0","listen_port":9095,"dashboard":{"enabled":true}}],"experimental":{"clash_api":{"external_controller":"0.0.0.0:9090","external_ui":"ui"}}}
JSON
"$ctl" download panels Panels http://example.invalid/panels 0 >/dev/null
"$ctl" select panels 0 >/dev/null
"$ctl" start >/dev/null
"$ctl" status | python3 -c 'import json,sys; p=json.load(sys.stdin)["panels"]; assert p["official_enabled"] and p["official_port"] == "9095" and p["clash_enabled"] and p["clash_controller"] == "0.0.0.0:9090"'
"$ctl" stop >/dev/null
"$ctl" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["panels"] == {}'
echo 'Control tests passed'

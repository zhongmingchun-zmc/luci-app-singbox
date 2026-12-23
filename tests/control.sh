#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT HUP INT TERM
mkdir -p "$root/bin" "$root/data/configs" "$root/data/backups" "$root/state"
for cmd in uci jsonfilter ubus sing-box init curl pidof ucode; do ln -s "$repo/tests/mock.py" "$root/bin/$cmd"; done
cat > "$root/uci.json" <<'JSON'
{"main.active_config":"","main.auto_update":"0","main.update_cron":"0 9,19 * * *","main.startup_delay":"10","main.panel_url":"","main.boot":"1"}
JSON
export MOCK_ROOT="$root" SB_BASE="$root/data" SB_STATE="$root/state" SB_UCI="$root/bin/uci" SB_CORE="$root/bin/sing-box" SB_UC="$root/bin/ucode" SB_PROBE_API_UC="$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-api.uc" SB_INIT="$root/bin/init" SB_CRON="$root/crontab" SB_SCORE="$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"
PATH="$root/bin:$PATH"; export PATH
ctl="$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh"
printf '{ "outbounds": [] }\n' > "$root/download.json"
"$ctl" download home Home https://example.invalid/config.json 0 | grep -q '"ok":true'
cmp "$root/download.json" "$root/data/configs/home.json"
"$ctl" list | python3 -c 'import json,os,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="home"); root=os.environ["MOCK_ROOT"]; assert p["format"]=="JSON" and p["size"]==os.path.getsize(root+"/data/configs/home.json") and p["nodes"]==0, p'
"$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 0 | grep -q '"ok":true'
generated=$("$ctl" list | python3 -c 'import json,sys; print(next(p["id"] for p in json.load(sys.stdin)["profiles"] if p["name"] == "HTTP 配置"))')
case "$generated" in p[0-9]*) :;; *) echo 'timestamp ID not generated' >&2; exit 1;; esac
[ -f "$root/data/configs/$generated.json" ]
if "$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 0 > "$root/result"; then echo 'duplicate name accepted' >&2; exit 1; fi
"$ctl" download '' 'HTTP 配置' http://example.invalid/config.json 1 | grep -q '"ok":true'

# Subscription response headers persist remaining traffic and expiry metadata.
cat > "$root/download.json" <<'JSON'
{"outbounds":[{"tag":"A","type":"vless"},{"tag":"B","type":"vmess"},{"tag":"S","type":"selector"},{"tag":"D","type":"direct"}]}
JSON
cat > "$root/headers.txt" <<'EOF'
HTTP/2 302
location: https://example.invalid/config.json
subscription-userinfo: upload=1; download=2; total=3; expire=4

HTTP/2 200
content-type: application/json
Subscription-Userinfo: upload=1048576; download=2097152; total=10737418240; expire=1893456000
EOF
"$ctl" download traffic Traffic https://example.invalid/config.json 0 >/dev/null
"$ctl" list | python3 -c '
import json, sys
p = next(x for x in json.load(sys.stdin)["profiles"] if x["id"] == "traffic")
assert p["upload"] == 1048576 and p["download"] == 2097152 and p["total"] == 10737418240 and p["expire"] == 1893456000, p
assert p["traffic_updated"] and p["nodes"] == 2, p
'
"$ctl" edit traffic 'Traffic Renamed' https://example.invalid/config.json >/dev/null
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["total"] == 10737418240 and p["expire"] == 1893456000, p'
printf '{"traffic_update":true}\n' > "$root/download.json"
printf 'HTTP/1.1 200 OK\r\nSubscription-Userinfo: upload = 100 ; download=200; total=1000; expire=0; ignored=abc\r\n\r\n' > "$root/headers.txt"
"$ctl" update traffic >/dev/null
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["upload"] == 100 and p["download"] == 200 and p["total"] == 1000 and p["expire"] == 0, p'
printf 'HTTP/1.1 200 OK\r\nsubscription-userinfo: total=5000; expire=1800000000\r\n\r\n' > "$root/headers.txt"
"$ctl" update traffic | grep -q '"ok":true'
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["upload"] is None and p["download"] is None and p["total"] == 5000 and p["expire"] == 1800000000 and p["traffic_updated"], p'
rm -f "$root/headers.txt"
printf '{"traffic_update2":true}\n' > "$root/download.json"
"$ctl" update traffic >/dev/null
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["upload"] is None and p["download"] is None and p["total"] is None and p["expire"] is None and p["traffic_updated"] == "", p'
cat > "$root/headers.txt" <<'EOF'
HTTP/1.1 200 OK
subscription-userinfo: upload=-5; download=abc; total=123456789012345678901; expire=1700000000; x=1
EOF
printf '{"traffic_update3":true}\n' > "$root/download.json"
"$ctl" update traffic >/dev/null
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["upload"] is None and p["download"] is None and p["total"] is None and p["expire"] == 1700000000, p'
"$ctl" edit traffic 'Traffic Renamed' https://example.invalid/new-url >/dev/null
"$ctl" list | python3 -c 'import json,sys; p=next(x for x in json.load(sys.stdin)["profiles"] if x["id"]=="traffic"); assert p["upload"] is None and p["download"] is None and p["total"] is None and p["expire"] is None and p["traffic_updated"] == "", p'
rm -f "$root/headers.txt"

# Stale control locks with dead PIDs or missing PID files are recovered.
mkdir -p "$root/state/lock"; echo 999999 > "$root/state/lock/pid"
"$ctl" edit home Home https://example.invalid/config.json >/dev/null &
edit_a=$!
"$ctl" edit home Home https://example.invalid/config.json >/dev/null &
edit_b=$!
wait "$edit_a"; wait "$edit_b"
[ ! -d "$root/state/lock" ] && [ ! -d "$root/state/.lock-reap" ]
mkdir -p "$root/state/lock"; touch -t 202001010000 "$root/state/lock"
"$ctl" edit home Home https://example.invalid/config.json >/dev/null
[ ! -d "$root/state/lock" ] && [ ! -d "$root/state/.lock-reap" ]

# TERM cleanup releases the lock and exits without committing partial work.
: > "$root/slow-download"
"$ctl" download '' '慢配置' https://example.invalid/slow 0 > "$root/slow-result" 2>&1 &
slow_pid=$!
i=0
while [ "$i" -lt 30 ]; do
 [ -f "$root/state/lock/pid" ] && break
 sleep 0.1; i=$((i + 1))
done
[ -f "$root/state/lock/pid" ]
kill -TERM "$slow_pid" 2>/dev/null || :
wait "$slow_pid" 2>/dev/null || :
rm -f "$root/slow-download"
[ ! -d "$root/state/lock" ]
if "$ctl" list | grep -q '慢配置'; then echo 'interrupted download committed profile' >&2; exit 1; fi

if "$ctl" download '' '' http://example.invalid/config.json 0 > "$root/result"; then echo 'empty name accepted' >&2; exit 1; fi
"$ctl" select home 0 | grep -q '"ok":true'
"$ctl" start | grep -q '"ok":true'
"$ctl" status | grep -q '"state":"running"'
printf '{"second":true}\n' > "$root/download.json"
"$ctl" download second Second https://example.invalid/second 0 >/dev/null
: > "$root/fail-next-restart"
if "$ctl" select second 1 > "$root/result"; then echo 'failed switch succeeded' >&2; exit 1; fi
[ "$("$SB_UCI" get singbox.main.active_config)" = home ]
"$ctl" status | grep -q '"actual":"home"'
"$SB_UCI" delete singbox.main.startup_delay
"$ctl" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["delay"] == "10"'
"$SB_UCI" set singbox.main.startup_delay=10
printf '{ "outbounds": [] }\n' > "$root/download.json"
before=$(cat "$root/restart-count")
"$ctl" scheduled-update > "$root/result"
[ "$(cat "$root/restart-count")" -gt "$before" ]
"$ctl" view home | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["source"] == "subscription" and d["content"] == "{ \"outbounds\": [] }\n"'
printf '{\n  "pretty": true,\n  "items": [ 1, 2 ]\n}\n' > "$root/download.json"
"$ctl" download pretty Pretty https://example.invalid/pretty 0 >/dev/null
"$ctl" view pretty | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\n  \"pretty\": true,\n  \"items\": [ 1, 2 ]\n}\n"'
"$ctl" log-write '测试日志' >/dev/null
"$ctl" log-write error '失败 "引号" 和 反斜杠 \ 测试' >/dev/null
printf 'INFO[0000] tab\there\nWARN[0001] "quoted" line\n' > "$root/state/core.log"
"$ctl" logs | python3 -c 'import json,sys; d=json.load(sys.stdin); assert "| info | 测试日志" in d["client"]; assert "| error | 失败 \"引号\" 和 反斜杠 \\ 测试" in d["client"]; assert d["core"].startswith("INFO[0000] tab\there\nWARN[0001] \"quoted\" line")'
"$ctl" log-clear client >/dev/null
"$ctl" logs | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["client"] == "" and d["core"].startswith("INFO[0000]")'
printf 'broken' > "$root/download.json"
printf '{ "outbounds": [] }\n' > "$root/expected.json"
if "$ctl" update home > "$root/result"; then echo 'invalid update succeeded' >&2; exit 1; fi
cmp "$root/expected.json" "$root/data/configs/home.json"
grep -q '"ok":false' "$root/result"
"$ctl" logs | python3 -c 'import json,sys; assert "配置校验失败：Home" in json.load(sys.stdin)["client"]'
printf '{"changed":true}\n' > "$root/download.json"
printf '{"changed":true}\n' > "$root/expected-changed.json"
before=$(cat "$root/restart-count")
: > "$root/fail-next-restart"
"$ctl" update home | grep -q '"ok":true'
[ "$(cat "$root/restart-count")" -eq "$before" ]
[ -f "$root/fail-next-restart" ]
cmp "$root/expected-changed.json" "$root/data/configs/home.json"
"$ctl" logs | python3 -c 'import json,sys; log=json.load(sys.stdin)["client"]; assert "配置校验成功：Home" in log and "配置更新成功：Home" in log; assert "重启内核" not in log'
unlink "$root/fail-next-restart"
printf '{"scheduled_change":true}\n' > "$root/download.json"
: > "$root/fail-next-restart"
if "$ctl" scheduled-update > "$root/result"; then echo 'failed scheduled update succeeded' >&2; exit 1; fi
cmp "$root/expected-changed.json" "$root/data/configs/home.json"
grep -q '已恢复旧配置' "$root/result"
"$ctl" stop | grep -q '"ok":true'
"$ctl" update home | grep -q '"ok":true'
"$ctl" status | grep -q '"state":"stopped"'
"$ctl" apply-settings 1 '0 9,19 * * *' 10 'http://192.168.1.1:9090/ui/' 0 | grep -q '"ok":true'
[ "$(grep -c 'singbox-managed' "$root/crontab")" -eq 1 ]
[ "$(grep -c 'singbox-log-managed' "$root/crontab")" -eq 1 ]
grep -q '^0 9,19 \* \* \* /usr/libexec/singbox/update.sh' "$root/crontab"
"$ctl" apply-settings 1 '*/15 8-18 * * 1-5' 10 '' 0 >/dev/null
[ "$(grep -c 'singbox-managed' "$root/crontab")" -eq 1 ]
"$ctl" apply-settings 1 '0 9,19 * * *' 1 '' 1 >/dev/null
"$ctl" boot-schedule >/dev/null
[ "$(wc -c < "$root/state/boot-token")" -eq 32 ]
grep -Eq '^[0-9a-f]{32}$' "$root/state/boot-token"
"$ctl" stop >/dev/null
sleep 2
"$ctl" status | grep -q '"state":"stopped"'
if "$ctl" download '../bad' Bad https://example.invalid/bad 0 > "$root/result"; then echo 'bad ID accepted' >&2; exit 1; fi
if "$ctl" apply-settings 1 '60 * * * *' 10 '' 0 > "$root/result"; then echo 'bad cron accepted' >&2; exit 1; fi
if "$ctl" apply-settings 1 '0 9 * * *;reboot' 10 '' 0 > "$root/result"; then echo 'cron injection accepted' >&2; exit 1; fi
cat > "$root/download.json" <<'JSON'
{"services":[{"type":"api","listen":"0.0.0.0","listen_port":9095,"secret":"official-secret","dashboard":{"enabled":true}}],"experimental":{"clash_api":{"external_controller":"0.0.0.0:9090","external_ui":"ui","secret":"clash-secret"}}}
JSON
"$ctl" download panels Panels http://example.invalid/panels 0 >/dev/null
"$ctl" select panels 0 >/dev/null
"$ctl" start >/dev/null
"$ctl" status | python3 -c 'import json,sys; p=json.load(sys.stdin)["panels"]; assert p["official_enabled"] and p["official_port"] == "9095" and p["official_secret"] == "official-secret" and p["clash_enabled"] and p["clash_controller"] == "0.0.0.0:9090" and p["clash_secret"] == "clash-secret"'
"$ctl" stop >/dev/null
"$ctl" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["panels"] == {}'

# Probe failure reports probe state without misreporting a running main instance.
: > "$root/fail-next-probe"
if SB_PROBE_WAIT_SEC=1 "$ctl" start > "$root/result" 2>&1; then
 echo 'start succeeded without probe instance' >&2; exit 1
fi
grep -q '内核已启动，但测速实例未就绪' "$root/result"
if grep -q '启动后进程未持续运行' "$root/result"; then echo 'main start misreported as dead' >&2; exit 1; fi
[ -f "$root/pid" ] && [ -f "$root/state/running" ] && [ -f "$root/state/panels" ]
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "panels", d'
"$ctl" start | grep -q '"ok":true'
[ -f "$root/probe-pid" ] && [ -f "$root/state/score-probe.api" ]
"$ctl" stop >/dev/null

"$ctl" save panels 1 '*/5 * * * *' 25 'http://192.168.1.1:9999/ui/' 0 | grep -q '"ok":true'
python3 -c 'import json; d=json.load(open("'$root'/uci.json")); assert d["main.active_config"] == "panels" and d["main.auto_update"] == "1" and d["main.update_cron"] == "*/5 * * * *" and d["main.startup_delay"] == "25" and d["main.panel_url"] == "http://192.168.1.1:9999/ui/" and d["main.boot"] == "0"'
[ ! -f "$root/enabled" ]
grep -q '^\*/5 \* \* \* \* /usr/libexec/singbox/update.sh' "$root/crontab"
"$ctl" log-clear client >/dev/null
"$ctl" start >/dev/null

# Start reports already running only when the probe instance is healthy.
before=$(cat "$root/restart-count")
"$ctl" start | grep -q '已经运行'
[ "$(cat "$root/restart-count")" -eq "$before" ]
rm -f "$root/probe-pid" "$root/state/score-probe.api"
"$ctl" start | grep -q '"ok":true'
[ "$(cat "$root/restart-count")" -eq "$((before + 1))" ]
[ -f "$root/probe-pid" ] && [ -f "$root/state/score-probe.api" ]

# A live API without the probe marker is not treated as ready.
: > "$root/probe-no-marker"
before=$(cat "$root/restart-count")
if SB_PROBE_WAIT_SEC=1 "$ctl" start > "$root/result" 2>&1; then
 echo 'start succeeded without probe marker' >&2; exit 1
fi
grep -q '内核已启动，但测速实例未就绪' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$((before + 1))" ]
[ -f "$root/pid" ] && [ -f "$root/state/running" ] && [ -f "$root/state/panels" ]
rm -f "$root/probe-no-marker"
"$ctl" start | grep -q '已经运行'

# Kernel control aborts an active scoring round and single-node probes.
mkdir -p "$root/state/score.active"
sh -c 'lock=$1; mkdir -p "$lock"; echo $$ > "$lock/pid"; trap "rm -f \"$lock/pid\"; rmdir \"$lock\"; exit 0" TERM; while :; do sleep 1; done' sh "$root/state/score.lock" &
score_pid=$!
sh -c 'dir=$1; f="$dir/single.$$"; mkdir -p "$dir"; echo 10.0.0.1 > "$f"; trap "rm -f \"$f\"; exit 0" TERM; while :; do sleep 1; done' sh "$root/state/score.active" &
single_pid=$!
sh -c 'lock=$1; mkdir -p "$lock"; echo $$ > "$lock/pid"; trap "rm -f \"$lock/pid\"; rmdir \"$lock\"; exit 0" TERM; while :; do sleep 1; done' sh "$root/state/score.store.lock" &
store_pid=$!
i=0
while [ "$i" -lt 30 ]; do
 [ -f "$root/state/score.lock/pid" ] && [ -f "$root/state/score.active/single.$single_pid" ] && [ -f "$root/state/score.store.lock/pid" ] && break
 sleep 0.1; i=$((i + 1))
done
[ -f "$root/state/score.lock/pid" ] && [ -f "$root/state/score.active/single.$single_pid" ] && [ -f "$root/state/score.store.lock/pid" ]
"$ctl" restart | grep -q '"ok":true'
pid_running() {
 pstate=$(ps -p "$1" -o stat= 2>/dev/null | tr -d ' ')
 case "$pstate" in ''|Z*) return 1;; *) return 0;; esac
}
if pid_running "$score_pid" || pid_running "$single_pid" || pid_running "$store_pid"; then
 echo 'scoring process survived control restart' >&2
 kill -KILL "$score_pid" "$single_pid" "$store_pid" 2>/dev/null || :
 exit 1
fi
[ ! -d "$root/state/score.lock" ] && [ ! -f "$root/state/score.active/single.$single_pid" ] && [ ! -d "$root/state/score.store.lock" ]
wait "$score_pid" 2>/dev/null || :
wait "$single_pid" 2>/dev/null || :
wait "$store_pid" 2>/dev/null || :

: > "$root/delay-next-start"
"$ctl" restart >/dev/null
"$ctl" stop >/dev/null
"$ctl" update panels >/dev/null
printf '{"logged_import":true}\n' > "$root/download.json"
"$ctl" download logtest '日志订阅' https://example.invalid/logtest 0 >/dev/null
printf 'broken' > "$root/download.json"
if "$ctl" download bad Bad https://example.invalid/bad 0 > "$root/result"; then echo 'invalid logged download succeeded' >&2; exit 1; fi
grep -q '"logged":true' "$root/result"
printf '{"logged_local":true}\n' > "$root/state/uploads/abc124"
"$ctl" import localtest '本地日志' abc124 0 local >/dev/null
"$ctl" logs | python3 -c '
import json, sys
log = json.load(sys.stdin)["client"]
assert "内容无变化" not in log, log
expected = [
    "当前配置：Panels",
    "启动内核",
    "启动成功",
    "重启内核",
    "重启成功",
    "停止内核",
    "已停止",
    "开始下载订阅：Panels",
    "订阅下载成功：名称=Panels，链接=http://example.invalid/panels",
    "配置校验成功：Panels",
    "开始下载订阅：日志订阅",
    "订阅下载成功：名称=日志订阅，链接=https://example.invalid/logtest",
    "配置校验成功：日志订阅",
    "订阅导入成功：日志订阅",
    "配置校验失败：Bad",
    "配置校验成功：本地日志",
    "本地配置导入成功：本地日志",
]
for item in expected:
    assert item in log, item
assert "订阅导入成功：Panels" not in log, log
assert (
    log.index("开始下载订阅：日志订阅")
    < log.index("订阅下载成功：名称=日志订阅")
    < log.index("配置校验成功：日志订阅")
    < log.index("订阅导入成功：日志订阅")
), log
'
printf '{"edited":true}\n' > "$root/state/uploads/abc123"
"$ctl" import home '编辑后的名称' abc123 1 subscription https://example.invalid/new >/dev/null
"$ctl" view home | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["name"] == "编辑后的名称" and d["url"] == "https://example.invalid/new" and d["content"] == "{\"edited\":true}\n"'
cp "$root/data/configs/home.json" "$root/edited-before.json"
"$ctl" edit home '仅修改元数据' http://example.invalid/changed >/dev/null
cmp "$root/edited-before.json" "$root/data/configs/home.json"
"$ctl" view home | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["name"] == "仅修改元数据" and d["url"] == "http://example.invalid/changed" and d["content"] == "{\"edited\":true}\n"'
if "$ctl" edit home Second http://example.invalid/changed > "$root/result"; then echo 'duplicate edit name accepted' >&2; exit 1; fi
if "$ctl" save localtest 1 '*/5 * * * *' 25 '' 0 > "$root/result"; then echo 'local auto update accepted' >&2; exit 1; fi
grep -q '仅链接类型配置支持定时更新' "$root/result"
"$ctl" start >/dev/null
: > "$root/fail-next-restart"
if "$ctl" save home 0 '0 5 * * *' 20 '' 1 > "$root/result"; then echo 'failed atomic save succeeded' >&2; exit 1; fi
python3 -c 'import json; d=json.load(open("'$root'/uci.json")); assert d["main.active_config"] == "panels" and d["main.auto_update"] == "1" and d["main.update_cron"] == "*/5 * * * *" and d["main.startup_delay"] == "25" and d["main.panel_url"] == "http://192.168.1.1:9999/ui/" and d["main.boot"] == "0"'
[ ! -f "$root/enabled" ]
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "panels"'
"$ctl" save home 0 '0 5 * * *' 20 '' 1 | grep -q '"ok":true'
python3 -c 'import json; d=json.load(open("'$root'/uci.json")); assert d["main.active_config"] == "home" and d["main.auto_update"] == "0" and d["main.update_cron"] == "0 5 * * *" and d["main.startup_delay"] == "20" and d["main.panel_url"] == "" and d["main.boot"] == "1"'
[ -f "$root/enabled" ]
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "home"'

# Update current subscription and restart with the fresh config.
printf '{"updated_by_restart":true}\n' > "$root/download.json"
before=$(cat "$root/restart-count")
"$ctl" update-restart > "$root/result"
python3 - "$root/result" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d["ok"] and d["message"] == "更新配置文件并重启内核成功", d
PY
[ "$(cat "$root/restart-count")" -eq "$((before + 1))" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"updated_by_restart\":true}\n"'
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "home"'

# Invalid config or download failure must not restart the kernel or replace the file.
printf 'broken' > "$root/download.json"
before=$(cat "$root/restart-count")
if "$ctl" update-restart > "$root/result"; then echo 'invalid update-restart succeeded' >&2; exit 1; fi
grep -q '配置校验失败' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$before" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"updated_by_restart\":true}\n"'
printf '{"never_written":true}\n' > "$root/download.json"
: > "$root/curl-fail"
if "$ctl" update-restart > "$root/result"; then echo 'failed download update-restart succeeded' >&2; exit 1; fi
unlink "$root/curl-fail"
grep -q '下载失败' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$before" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"updated_by_restart\":true}\n"'

# Restart failure after update rolls back the file and restores the old service.
printf '{"rollback_me":true}\n' > "$root/download.json"
: > "$root/fail-next-restart"
before=$(cat "$root/restart-count")
if "$ctl" update-restart > "$root/result"; then echo 'update-restart survived failed restart' >&2; exit 1; fi
grep -q '更新后启动失败，已恢复旧配置' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$((before + 2))" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"updated_by_restart\":true}\n"'
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "home", d'

# A probe failure after the main restart keeps the updated file and reports the real reason.
printf '{"probe_failure_update":true}\n' > "$root/download.json"
: > "$root/fail-next-probe"
before=$(cat "$root/restart-count")
if SB_PROBE_WAIT_SEC=1 "$ctl" update-restart > "$root/result"; then echo 'update-restart succeeded without probe' >&2; exit 1; fi
grep -q '配置已更新并重启内核，但测速实例未就绪' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$((before + 1))" ]
[ -f "$root/pid" ] && [ -f "$root/state/running" ] && [ -f "$root/state/panels" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"probe_failure_update\":true}\n"'
"$ctl" start >/dev/null
[ -f "$root/probe-pid" ] && [ -f "$root/state/score-probe.api" ]

# Connectivity failure after update rolls back and restores the previous config.
printf '{"connect_bad":true}\n' > "$root/download.json"
: > "$root/connect-fail"
before=$(cat "$root/restart-count")
if "$ctl" update-restart > "$root/result"; then echo 'update-restart survived failed connectivity' >&2; exit 1; fi
unlink "$root/connect-fail"
grep -q '更新后网络不通，已恢复旧配置' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$((before + 2))" ]
"$ctl" view home | python3 -c 'import json,sys; assert json.load(sys.stdin)["content"] == "{\"probe_failure_update\":true}\n"'
"$ctl" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["state"] == "running" and d["actual"] == "home", d'

# Local files cannot be updated, and no restart is attempted.
"$SB_UCI" set singbox.main.active_config=localtest
before=$(cat "$root/restart-count")
if "$ctl" update-restart > "$root/result"; then echo 'local update-restart succeeded' >&2; exit 1; fi
grep -q '"error":"当前配置为本地文件，无法更新配置并重启"' "$root/result"
[ "$(cat "$root/restart-count")" -eq "$before" ]
"$SB_UCI" set singbox.main.active_config=home

"$ctl" save home 0 '0 5 * * *' 20 '' 1 1 | grep -q '"ok":true'
[ "$("$SB_UCI" -q get singbox.score.enabled)" = 1 ]
grep -q '^\* \* \* \* \* /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
grep -q '# singbox-log-managed$' "$root/crontab"
"$ctl" save home 0 '0 5 * * *' 20 '' 1 0 | grep -q '"ok":true'
[ "$("$SB_UCI" -q get singbox.score.enabled)" = 0 ]
if grep -q 'singbox-score-managed' "$root/crontab"; then echo 'score cron not removed' >&2; exit 1; fi
if "$ctl" save home 0 '0 5 * * *' 20 '' 1 2 > "$root/result"; then echo 'invalid score switch accepted' >&2; exit 1; fi
"$ctl" stop >/dev/null
python3 -c 'from pathlib import Path; p=Path("'$root'/state/client.log"); p.write_text("\n".join(map(str,range(520)))+"\n")'
"$ctl" trim-logs
[ "$(wc -l < "$root/state/client.log")" -eq 500 ]
head -n 1 "$root/state/client.log" | grep -qx 20
echo 'Control tests passed'

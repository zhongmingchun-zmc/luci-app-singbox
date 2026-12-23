#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT HUP INT TERM
mkdir -p "$root/bin" "$root/data/configs" "$root/state" "$root/clash" "$root/score"
for cmd in uci jsonfilter ubus curl pidof sing-box ucode; do ln -s "$repo/tests/mock.py" "$root/bin/$cmd"; done
cat > "$root/uci.json" <<'JSON'
{"main.active_config":"cfg","main.auto_update":"0","main.update_cron":"0 9,19 * * *","main.startup_delay":"10","main.panel_url":"","main.boot":"1","cfg.name":"测试配置"}
JSON
export MOCK_ROOT="$root" SB_BASE="$root/data" SB_STATE="$root/state" SB_SCORE_DIR="$root/score"
export SB_UCI="$root/bin/uci" SB_CRON="$root/crontab"
export SB_CORE="$root/bin/sing-box" SB_UC="$root/bin/ucode"
export SB_PROBE_API='http://127.0.0.1:9090' SB_PROBE_SECRET='test-secret'
PATH="$root/bin:$PATH"; export PATH
score="$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"
printf '* * * * * /usr/libexec/singbox/update.sh scheduled # singbox-managed\n' > "$root/crontab"
sh "$score" init >/dev/null

[ "$("$SB_UCI" -q get singbox.score.enabled)" = 0 ]
[ "$("$SB_UCI" -q get singbox.score.url)" = 'http://www.gstatic.com/generate_204' ]
[ "$("$SB_UCI" -q get singbox.score.timeout_ms)" = 2000 ]
[ "$("$SB_UCI" -q get singbox.score.interval_sec)" = 60 ]
[ "$("$SB_UCI" -q get singbox.score.threads)" = 1 ]
[ "$("$SB_UCI" -q get singbox.score.start_time)" = '19:00' ]
[ "$("$SB_UCI" -q get singbox.score.end_time)" = '23:00' ]
export SB_CLOCK_HM=20:00
[ -f "$root/score/.master-default-off" ]
if grep -q 'singbox-score-managed' "$root/crontab"; then echo 'score cron must be off by default' >&2; exit 1; fi
grep -q '# singbox-managed$' "$root/crontab"
# Existing installs that still carry the old default of 2 migrate to 1 once.
"$SB_UCI" set singbox.score.threads=2
rm -f "$root/score/.threads-default-1"
sh "$score" init >/dev/null
[ "$("$SB_UCI" -q get singbox.score.threads)" = 1 ]
"$SB_UCI" set singbox.score.threads=2
sh "$score" init >/dev/null
[ "$("$SB_UCI" -q get singbox.score.threads)" = 2 ]
sh "$score" run-async | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["ok"] and "已关闭" in d["error"], d'
sh "$score" save-settings 1 'http://www.gstatic.com/generate_204' 2000 60 2 >/dev/null
[ "$("$SB_UCI" -q get singbox.score.enabled)" = 1 ]
grep -q '^\* \* \* \* \* /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"

sh "$score" save-settings 1 'http://example.com/204' 2000 60 > "$root/result"
grep -q '"ok":true' "$root/result"
[ "$("$SB_UCI" -q get singbox.score.url)" = 'http://example.com/204' ]
for bad_url in 'example.com/204' 'ftp://example.com/204' 'http://' 'http://bad url'; do
 if sh "$score" save-settings 1 "$bad_url" 2000 60 > "$root/result"; then
  echo "invalid test url accepted: $bad_url" >&2; exit 1
 fi
 grep -q '"ok":false' "$root/result"
done
if sh "$score" save-settings 1 'https://example.com/204' 100 60 > "$root/result"; then
 echo 'invalid timeout accepted' >&2; exit 1
fi
if sh "$score" save-settings 1 'https://example.com/204' 2000 7 > "$root/result"; then
 echo 'invalid interval accepted' >&2; exit 1
fi
if sh "$score" save-settings 1 'https://example.com/204' 2000 60 5 > "$root/result"; then
 echo 'invalid thread count accepted' >&2; exit 1
fi
if sh "$score" save-settings 1 'https://example.com/204' 2000 60 2 19:00 24:00 > "$root/result"; then
 echo 'invalid end time accepted' >&2; exit 1
fi
if sh "$score" save-settings 1 'https://example.com/204' 2000 60 2 9:00 23:00 > "$root/result"; then
 echo 'unpadded start time accepted' >&2; exit 1
fi
sh "$score" save-settings 1 'https://example.com/204' 1500 300 4 > "$root/result"
grep -q '"ok":true' "$root/result"
[ "$("$SB_UCI" -q get singbox.score.threads)" = 4 ]
sh "$score" save-settings 1 'https://example.com/204' 1500 300 4 20:00 23:30 > "$root/result"
grep -q '"ok":true' "$root/result"
[ "$("$SB_UCI" -q get singbox.score.start_time)" = '20:00' ]
[ "$("$SB_UCI" -q get singbox.score.end_time)" = '23:30' ]
grep -q '^\*/5 \* \* \* \* /usr/libexec/singbox/score.sh scheduled ' "$root/crontab"
grep -q '# singbox-managed$' "$root/crontab"
[ "$(grep -c '# singbox-score-managed' "$root/crontab")" -eq 1 ]
sh "$score" save-settings 1 'http://www.gstatic.com/generate_204' 2000 15 2 >/dev/null
[ "$(grep -c '# singbox-score-managed' "$root/crontab")" -eq 4 ]
grep -q '^\* \* \* \* \* sleep 15; /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
grep -q '^\* \* \* \* \* sleep 30; /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
grep -q '^\* \* \* \* \* sleep 45; /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
sh "$score" save-settings 1 'http://www.gstatic.com/generate_204' 2000 30 2 >/dev/null
[ "$(grep -c '# singbox-score-managed' "$root/crontab")" -eq 2 ]
grep -q '^\* \* \* \* \* /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
grep -q '^\* \* \* \* \* sleep 30; /usr/libexec/singbox/score.sh scheduled .*# singbox-score-managed$' "$root/crontab"
sh "$score" save-settings 1 'http://www.gstatic.com/generate_204' 2000 60 2 >/dev/null
[ "$("$SB_UCI" -q get singbox.score.threads)" = 2 ]

echo 4242 > "$root/pid"
echo cfg > "$root/state/running"
cat > "$root/data/configs/cfg.json" <<'JSON'
{
  "outbounds": [
    {"tag": "🚀 Proxy", "type": "selector", "outbounds": ["A-1", "A-2", "B-1", "C-1", "C-2", "D-1"]},
    {"tag": "🇯🇵 老狗 | [2x]日本-东京-B3-136", "type": "vless", "server": "10.0.0.1", "server_port": 443, "uuid": "uuid-a"},
    {"tag": "A-2", "type": "vless", "server": "10.0.0.1", "server_port": 443, "uuid": "uuid-a"},
    {"tag": "B-1", "type": "vless", "server": "10.0.0.2", "server_port": 443, "uuid": "uuid-b"},
    {"tag": "C-1", "type": "vless", "server": "10.0.0.3", "server_port": 50080, "uuid": "uuid-shared"},
    {"tag": "C-2", "type": "vless", "server": "10.0.0.4", "server_port": 50080, "uuid": "uuid-shared"},
    {"tag": "DIRECT", "type": "direct"},
    {"tag": "D-1", "type": "vless", "server": "10.0.0.5", "server_port": 443, "uuid": "uuid-d"}
  ]
}
JSON
cat > "$root/outbounds.json" <<'JSON'
{"outbounds":[
  {"tag":"🚀 Proxy","type":"selector"},
  {"tag":"__sb_probe__ready","type":"selector"},
  {"tag":"🇯🇵 老狗 | [2x]日本-东京-B3-136","type":"vless"},
  {"tag":"A-2","type":"vless"},
  {"tag":"B-1","type":"vless"},
  {"tag":"C-1","type":"vless"},
  {"tag":"C-2","type":"vless"},
  {"tag":"DIRECT","type":"direct"},
  {"tag":"D-1","type":"vless"}
]}
JSON
cat > "$root/clash/delays.json" <<'JSON'
{
  "🇯🇵 老狗 | [2x]日本-东京-B3-136": [100, 300, 200],
  "A-2": [150, 150, 150],
  "B-1": [50, 120, 80],
  "C-1": ["fail", "timeout", "fail"],
  "C-2": [300, "fail", 260],
  "D-1": ["timeout", "timeout", "timeout"]
}
JSON

sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["available"] and d["total_nodes"] == 0 and d["interval_sec"] == 60 and d["timeout_ms"] == 2000 and d["threads"] == 2 and d["start_time"] == "20:00" and d["end_time"] == "23:30" and d["in_window"] and d["active"] == [] and d["live"] == []'
sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 6 and d["present"] == 6 and d["missing"] == 0, d'
python3 - <<'PY'
import pathlib
root = pathlib.Path(__import__('os').environ['MOCK_ROOT'])
rows = [line.split('\t') for line in (root / 'score/nodes.tsv').read_text().splitlines()]
assert len(rows) == 6 and all(len(r) == 11 for r in rows), rows
assert [r[2] for r in rows] == ['10.0.0.1', '10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5'], rows
assert [r[1] for r in rows] == ['uuid-a', 'uuid-a', 'uuid-b', 'uuid-shared', 'uuid-shared', 'uuid-d'], rows
assert [r[0] for r in rows] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-b', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d'], rows
assert [r[4] for r in rows] == ['🇯🇵 老狗 | [2x]日本-东京-B3-136', 'A-2', 'B-1', 'C-1', 'C-2', 'D-1'], rows
assert all(r[5] == '1' for r in rows), rows
assert all(r[7] == 'vless' for r in rows), rows
assert all(r[8] == 'cfg' and r[9] == '测试配置' and r[10] for r in rows), rows
PY

# Stale control locks with dead PIDs or old PID-less directories are recovered.
mkdir -p "$root/state/lock"; echo 999999 > "$root/state/lock/pid"
sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["present"] == 6, d'
[ ! -d "$root/state/lock" ]
mkdir -p "$root/state/lock"; touch -t 202001010000 "$root/state/lock"
sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["present"] == 6, d'
[ ! -d "$root/state/lock" ]

sh "$score" run >/dev/null
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["running"] and d["done"] == 6 and d["total"] == 6 and d["error"] == "" and d["last_round"] > 0'
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
calls = json.loads((root / 'clash/delay-calls.json').read_text())
assert sum(calls.values()) == 18, calls
assert calls['A-2'] == 3 and calls['B-1'] == 3 and calls['C-1'] == 3 and calls['D-1'] == 3, calls
PY
sh "$score" data 86400 > "$root/data.json"
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
d = json.loads((root / 'data.json').read_text())
assert d['ok'] and d['range'] == 86400 and d['bucket'] == 900 and d['last_round'] > 0
nodes = d['nodes']
assert [n['server'] for n in nodes] == ['10.0.0.1', '10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5']
assert [n['key'] for n in nodes] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-b', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d']
assert all('aliases' not in n for n in nodes), nodes
assert all(n['present'] == 1 for n in nodes)
assert all(n['type'] == 'vless' for n in nodes), nodes
assert all(n['config_name'] == '测试配置' for n in nodes), nodes
a, a2, b, c1, c2, dd = nodes
assert a['availability'] == 100.0 and a['avg'] == 200 and a['score'] == 98 and a['stars'] == 5 and a['current'] == 200 and a['current_ok'] == 3 and a['current_ff'] == 0 and a['current_to'] == 0, a
assert a2['availability'] == 100.0 and a2['avg'] == 150 and a2['score'] == 99 and a2['stars'] == 5 and a2['current'] == 150, a2
assert b['availability'] == 100.0 and b['avg'] == 80 and b['score'] == 100 and b['stars'] == 5, b
assert c1['availability'] == 0.0 and c1['avg'] is None and c1['score'] == 0 and c1['stars'] == 0 and c1['current'] is None and c1['current_ok'] == 0 and c1['current_ff'] == 2 and c1['current_to'] == 1, c1
assert c2['availability'] == 66.7 and c2['avg'] == 280 and c2['score'] == 74 and c2['stars'] == 3 and c2['current'] == 280 and c2['current_ok'] == 2 and c2['current_ff'] == 1, c2
assert dd['availability'] == 0.0 and dd['avg'] is None and dd['score'] == 0 and dd['stars'] == 0 and dd['current'] is None and dd['current_to'] == 3 and dd['current_ff'] == 0, dd
for n in nodes:
    assert n['rounds'] == 1 and n['probes'] == 3 and len(n['series']) == 1, n
    assert len(n['series'][0]) == 3, n
assert (root / 'state/score.cache.86400').exists()
PY

# Kernel stops returning B-1: sync greys it, history score is kept, round skips it.
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'] = [x for x in d['outbounds'] if x['tag'] != 'B-1']
p.write_text(json.dumps(d, ensure_ascii=False))
PY
sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 6 and d["present"] == 5 and d["missing"] == 1, d'
python3 - <<'PY'
import pathlib, os
rows = [line.split('\t') for line in (pathlib.Path(os.environ['MOCK_ROOT']) / 'score/nodes.tsv').read_text().splitlines()]
assert len(rows) == 6, rows
assert [r[0] for r in rows] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d', 'uuid-b'], rows
assert [r[5] for r in rows] == ['1', '1', '1', '1', '1', '0'], rows
PY
"$SB_UCI" set singbox.score.threads=4
sh "$score" run >/dev/null
python3 - <<'PY'
import pathlib, os
hist = sorted((pathlib.Path(os.environ['MOCK_ROOT']) / 'score/history').glob('*.tsv'))[-1]
lines = [line.split('\t') for line in hist.read_text().splitlines()]
assert [row[1] for row in lines[-5:]] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d'], lines
PY
"$SB_UCI" set singbox.score.threads=2
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
calls = json.loads((root / 'clash/delay-calls.json').read_text())
assert calls['B-1'] == 3, calls
assert calls['D-1'] == 6, calls
PY
sh "$score" data 86400 > "$root/data.json"
python3 - <<'PY'
import json, pathlib, os
d = json.loads((pathlib.Path(os.environ['MOCK_ROOT']) / 'data.json').read_text())
b = next(n for n in d['nodes'] if n['key'] == 'uuid-b')
assert b['present'] == 0 and b['score'] == 100 and b['availability'] == 100.0 and b['rounds'] == 1 and len(b['series']) == 1, b
assert [n['key'] for n in d['nodes']] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d', 'uuid-b']
PY

# Restore B-1 in kernel: row returns to kernel order and is present again.
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
idx = next(i for i, x in enumerate(d['outbounds']) if x['tag'] == 'C-1')
d['outbounds'].insert(idx, {'tag': 'B-1', 'type': 'vless'})
p.write_text(json.dumps(d, ensure_ascii=False))
PY
sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["present"] == 6 and d["missing"] == 0'
python3 - <<'PY'
import pathlib, os
rows = [line.split('\t') for line in (pathlib.Path(os.environ['MOCK_ROOT']) / 'score/nodes.tsv').read_text().splitlines()]
assert [r[0] for r in rows] == ['uuid-a', 'uuid-a@10.0.0.1', 'uuid-b', 'uuid-shared', 'uuid-shared@10.0.0.4', 'uuid-d'], rows
assert all(r[5] == '1' for r in rows), rows
PY

# Remove B-1 again, then clean missing rows and their history.
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'] = [x for x in d['outbounds'] if x['tag'] != 'B-1']
p.write_text(json.dumps(d, ensure_ascii=False))
PY
sh "$score" sync >/dev/null
mkdir "$root/state/score.lock"; echo $$ > "$root/state/score.lock/pid"
before_calls=$(python3 -c 'import json,pathlib,os; p=pathlib.Path(os.environ["MOCK_ROOT"])/"clash/delay-calls.json"; print(sum(json.loads(p.read_text()).values())+0 if p.exists() else 0)')
sh "$score" delete-missing | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["deleted"] == 1'
sh "$score" delete-missing | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["deleted"] == 0'
after_calls=$(python3 -c 'import json,pathlib,os; p=pathlib.Path(os.environ["MOCK_ROOT"])/"clash/delay-calls.json"; print(sum(json.loads(p.read_text()).values())+0 if p.exists() else 0)')
[ "$before_calls" -eq "$after_calls" ] || { echo 'cleanup must not trigger speed tests' >&2; exit 1; }
rm -f "$root/state/score.lock/pid"; rmdir "$root/state/score.lock"
python3 - <<'PY'
import pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
rows = [line.split('\t') for line in (root / 'score/nodes.tsv').read_text().splitlines()]
assert len(rows) == 5 and all(r[5] == '1' for r in rows), rows
for hist in (root / 'score/history').glob('*.tsv'):
    assert '\tuuid-b\t' not in hist.read_text(), hist
PY

# A fresh lock without a pid is still starting; only an aged empty lock is stale.
mkdir "$root/state/score.lock"
cat > "$root/state/score.json" <<'JSON'
{"running":1,"started_at":1797000000,"finished_at":0,"done":1,"total":5,"error":""}
JSON
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["running"] == 1 and d["done"] == 1 and d["error"] == "", d'
[ -d "$root/state/score.lock" ]
touch -t 202001010000 "$root/state/score.lock"
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["running"] and "中断" in d["error"], d'
[ ! -d "$root/state/score.lock" ]
rm -f "$root/state/score.json"

# Single-node test works while the round lock is held and reports live/active state.
mkdir -p "$root/state/score.active"
echo uuid-a > "$root/state/score.active/round.1"
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert "uuid-a" in d["active"], d'
rm -f "$root/state/score.active/round.1"
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'clash/delays.json'
d = json.loads(p.read_text())
d['🇯🇵 老狗 | [2x]日本-东京-B3-136'] = [500, 500, 500]
p.write_text(json.dumps(d, ensure_ascii=False))
PY
mkdir "$root/state/score.lock"; echo $$ > "$root/state/score.lock/pid"
single_before=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
sh "$score" test-node uuid-a | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["started"], d'
i=0
while [ "$i" -lt 30 ]; do
 single_now=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
 [ "$single_now" -gt "$single_before" ] && break
 sleep 0.2; i=$((i + 1))
done
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$((single_before + 1))" ] || { echo 'single node test did not persist' >&2; exit 1; }
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); live=[x for x in d["live"] if x[0]=="uuid-a"]; assert live and live[-1][1] == 3 and live[-1][2] == 500 and len(live[-1]) >= 7 and live[-1][6] == "cfg", d'
sh "$score" data 86400 | python3 -c 'import json,sys; d=json.load(sys.stdin); a=next(n for n in d["nodes"] if n["key"]=="uuid-a"); assert a["rounds"] == 3 and a["avg"] == 300 and a["availability"] == 100.0 and a["score"] == 88 and a["current"] == 500, a'

# Stale single-node live/active files are pruned so status does not grow forever.
for lf in "$root/state/score.live"/single.*; do
 [ -f "$lf" ] || continue
 touch -t 202001010000 "$lf"
done
mkdir -p "$root/state/score.active"
printf 'uuid-b\n' > "$root/state/score.active/single.999999"
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["live"] == [] and d["active"] == [], d'
[ ! -e "$root/state/score.active/single.999999" ]
for lf in "$root/state/score.live"/single.*; do
 [ ! -e "$lf" ] || { echo 'stale single live file was not removed' >&2; exit 1; }
done

# Special characters in live server names are JSON-escaped.
printf '12345\tbad"server\\x\t3\t100\t0\t0\n' > "$root/state/score.live/single.$$"
sh "$score" status > "$root/status.json"
python3 - "$root/status.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d['live'] and d['live'][0][0] == 'bad"server\\x', d['live']
PY
rm -f "$root/state/score.live/single.$$"

rm -f "$root/state/score.lock/pid"; rmdir "$root/state/score.lock"
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'clash/delays.json'
d = json.loads(p.read_text())
d['🇯🇵 老狗 | [2x]日本-东京-B3-136'] = [100, 300, 200]
p.write_text(json.dumps(d, ensure_ascii=False))
PY

# Scheduled test honours enabled flag; run-async works and rejects an active lock.
"$SB_UCI" set singbox.score.start_time=19:00
"$SB_UCI" set singbox.score.end_time=23:00
for hm in 18:59:false 19:00:true 22:59:true 23:00:false; do
 hm_now=${hm%%:*:*}; hm_expect=${hm##*:}
 SB_CLOCK_HM=$hm_now sh "$score" status | HM_EXPECT=$hm_expect python3 -c 'import json,os,sys; d=json.load(sys.stdin); assert d["in_window"] == (os.environ["HM_EXPECT"] == "true"), d'
done
"$SB_UCI" set singbox.score.start_time=23:00
"$SB_UCI" set singbox.score.end_time=01:00
SB_CLOCK_HM=23:30 sh "$score" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["in_window"]'
SB_CLOCK_HM=00:30 sh "$score" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["in_window"]'
SB_CLOCK_HM=12:00 sh "$score" status | python3 -c 'import json,sys; assert not json.load(sys.stdin)["in_window"]'
"$SB_UCI" set singbox.score.start_time=00:00
"$SB_UCI" set singbox.score.end_time=00:00
SB_CLOCK_HM=12:00 sh "$score" status | python3 -c 'import json,sys; assert json.load(sys.stdin)["in_window"]'
"$SB_UCI" set singbox.score.start_time=19:00
"$SB_UCI" set singbox.score.end_time=23:00
lines_before=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
SB_CLOCK_HM=18:59 sh "$score" scheduled
SB_CLOCK_HM=23:00 sh "$score" scheduled
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$lines_before" ] || { echo 'scheduled round ran outside score window' >&2; exit 1; }
"$SB_UCI" set singbox.score.enabled=0
sh "$score" scheduled
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$lines_before" ]
"$SB_UCI" set singbox.score.enabled=1
mkdir "$root/state/score.lock"; echo $$ > "$root/state/score.lock/pid"
sh "$score" run-async | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["ok"] and "进行中" in d["error"]'
calls_before=$(python3 -c 'import json,pathlib,os; p=pathlib.Path(os.environ["MOCK_ROOT"])/"clash/delay-calls.json"; print(sum(json.loads(p.read_text()).values())+0 if p.exists() else 0)')
sh "$score" scheduled
calls_after=$(python3 -c 'import json,pathlib,os; p=pathlib.Path(os.environ["MOCK_ROOT"])/"clash/delay-calls.json"; print(sum(json.loads(p.read_text()).values())+0 if p.exists() else 0)')
[ "$calls_before" -eq "$calls_after" ] || { echo 'scheduled round must be skipped while active' >&2; exit 1; }
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$lines_before" ]
rm -f "$root/state/score.lock/pid"; rmdir "$root/state/score.lock"
cp "$root/clash/delays.json" "$root/clash/delays.progress.save.json"
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'clash/delays.json'
d = json.loads(p.read_text())
for key in d:
    d[key] = 'slow'
p.write_text(json.dumps(d, ensure_ascii=False))
PY
"$SB_UCI" set singbox.score.threads=4
prev_round=$(sh "$score" status | python3 -c 'import json,sys; print(json.load(sys.stdin)["last_round"])')
sh "$score" run-async | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["started"]'
i=0
finished=0
saw_progress=0
while [ "$i" -lt 40 ]; do
 st=$(sh "$score" status)
 progress=$(printf '%s' "$st" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["done"] >= 0 and d["total"] >= 0 and d["done"] <= d["total"], d; print(1 if d["running"] and 0 < d["done"] < d["total"] else 0)')
 [ "$progress" = 1 ] && saw_progress=1
 finished=$(printf '%s' "$st" | PREV="$prev_round" python3 -c 'import json,os,sys; d=json.load(sys.stdin); print(1 if not d["running"] and (d["last_round"] > int(os.environ["PREV"]) or d["error"]) else 0)')
 [ "$finished" = 1 ] && break
 sleep 0.5; i=$((i + 1))
done
if [ "$finished" != 1 ]; then
 echo 'async round did not finish' >&2; cat "$root/state/score.worker.log" 2>/dev/null || :; echo "$st" >&2; exit 1
fi
[ "$saw_progress" = 1 ] || { echo 'status never reported intermediate probe progress' >&2; echo "$st" >&2; exit 1; }
printf '%s' "$st" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["done"] == d["total"] == 5, d'
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$((lines_before + 5))" ]
cp "$root/clash/delays.progress.save.json" "$root/clash/delays.json"
"$SB_UCI" set singbox.score.threads=2

# A probe instance failure aborts the round without recording node failures.
cp "$root/clash/delays.json" "$root/clash/delays.save.json"
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'clash/delays.json'
d = json.loads(p.read_text())
d['🇯🇵 老狗 | [2x]日本-东京-B3-136'] = 'drop'
p.write_text(json.dumps(d, ensure_ascii=False))
PY
hist_before=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
if sh "$score" run > "$root/result"; then echo 'round succeeded despite probe outage' >&2; exit 1; fi
grep -q '"ok":false' "$root/result"
grep -q '测速实例不可达或鉴权失败' "$root/result"
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$hist_before" ] || { echo 'probe outage wrote failure history' >&2; exit 1; }
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["running"] and "中止" in d["error"] and d["live"] == [], d'
[ ! -e "$root/state/score.active/round.1" ] && [ ! -e "$root/state/score.live/round.1" ]

# SIGTERM stops a single-node probe promptly, removes active state, and writes no history.
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'clash/delays.json'
d = json.loads(p.read_text())
d['🇯🇵 老狗 | [2x]日本-东京-B3-136'] = 'slow'
p.write_text(json.dumps(d, ensure_ascii=False))
PY
hist_before=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
sh "$score" test-one uuid-a >/dev/null 2>&1 &
tp=$!
i=0
while [ "$i" -lt 50 ]; do
 [ -f "$root/state/score.active/single.$tp" ] && break
 sleep 0.1; i=$((i + 1))
done
[ -f "$root/state/score.active/single.$tp" ] || { echo 'single test did not start' >&2; exit 1; }
kill -TERM "$tp" 2>/dev/null || :
i=0
while [ "$i" -lt 50 ]; do
 kill -0 "$tp" 2>/dev/null || break
 sleep 0.1; i=$((i + 1))
done
if kill -0 "$tp" 2>/dev/null; then
 kill -KILL "$tp" 2>/dev/null || :
 cp "$root/clash/delays.save.json" "$root/clash/delays.json"
 echo 'single-node probe ignored TERM' >&2; exit 1
fi
wait "$tp" 2>/dev/null || :
cp "$root/clash/delays.save.json" "$root/clash/delays.json"
[ ! -e "$root/state/score.active/single.$tp" ]
[ ! -e "$root/state/score.live/single.$tp" ]
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$hist_before" ] || { echo 'terminated single probe wrote history' >&2; exit 1; }

# Unavailable state when the kernel is not running.
rm -f "$root/pid"
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["available"] and d["message"] == "内核未运行"'
if sh "$score" run-async > "$root/result"; then echo 'run without kernel accepted' >&2; exit 1; fi
grep -q '"ok":false' "$root/result"
echo 4242 > "$root/pid"

# After kernel start, post-start waits for the control lock and syncs kernel nodes.
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'] = [x for x in d['outbounds'] if x['tag'] != 'D-1']
p.write_text(json.dumps(d, ensure_ascii=False))
PY
mkdir "$root/state/lock"
( sleep 1; rmdir "$root/state/lock" 2>/dev/null || : ) &
sh "$score" post-start
wait
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["total_nodes"] == 5 and d["present_nodes"] == 4 and d["missing_nodes"] == 1, d'
python3 - <<'PY'
import pathlib, os
rows = [line.split('\t') for line in (pathlib.Path(os.environ['MOCK_ROOT']) / 'score/nodes.tsv').read_text().splitlines()]
assert len(rows) == 5 and rows[-1][2] == '10.0.0.5' and rows[-1][5] == '0', rows
PY
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'].append({'tag': 'D-1', 'type': 'vless'})
p.write_text(json.dumps(d, ensure_ascii=False))
PY
sh "$score" post-start
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["present_nodes"] == 5 and d["missing_nodes"] == 0, d'

# Disabled master switch skips post-start auto sync.
"$SB_UCI" set singbox.score.enabled=0
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'] = [x for x in d['outbounds'] if x['tag'] != 'D-1']
p.write_text(json.dumps(d, ensure_ascii=False))
PY
sh "$score" post-start
sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["present_nodes"] == 5 and d["missing_nodes"] == 0, d'
python3 - <<'PY'
import json, pathlib, os
p = pathlib.Path(os.environ['MOCK_ROOT']) / 'outbounds.json'
d = json.loads(p.read_text())
d['outbounds'].append({'tag': 'D-1', 'type': 'vless'})
p.write_text(json.dumps(d, ensure_ascii=False))
PY
"$SB_UCI" set singbox.score.enabled=1

# Persistent probe API state file is required when no test API override is set.
if SB_PROBE_API='' SB_PROBE_API_FILE="$root/missing.api" sh "$score" run-async > "$root/result"; then
 echo 'run without probe api accepted' >&2; exit 1
fi
grep -q '测速实例未就绪' "$root/result"
printf 'url=http://127.0.0.1:9090\nsecret=wrong-secret\n' > "$root/probe-wrong.api"
SB_PROBE_API='' SB_PROBE_API_FILE="$root/probe-wrong.api" sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["available"] and not d["probe_available"] and "测速实例未就绪" in d["message"], d'
if SB_PROBE_API='' SB_PROBE_API_FILE="$root/probe-wrong.api" sh "$score" run-async > "$root/result"; then
 echo 'run with unauthorized probe accepted' >&2; exit 1
fi
grep -q '测速实例未就绪' "$root/result"
: > "$root/probe-down"
SB_PROBE_API='http://127.0.0.1:9090' SB_PROBE_SECRET='test-secret' sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["available"] and not d["probe_available"] and "测速实例未就绪" in d["message"], d'
if SB_PROBE_API='http://127.0.0.1:9090' SB_PROBE_SECRET='test-secret' sh "$score" run-async > "$root/result"; then
 echo 'run with unreachable probe accepted' >&2; exit 1
fi
rm -f "$root/probe-down"
: > "$root/probe-no-marker"
SB_PROBE_API='http://127.0.0.1:9090' SB_PROBE_SECRET='test-secret' sh "$score" status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert not d["available"] and not d["probe_available"] and "测速实例未就绪" in d["message"], d'
if SB_PROBE_API='http://127.0.0.1:9090' SB_PROBE_SECRET='test-secret' sh "$score" run-async > "$root/result"; then
 echo 'run with markerless probe accepted' >&2; exit 1
fi
rm -f "$root/probe-no-marker"
printf 'url=http://127.0.0.1:9090\nsecret=test-secret\n' > "$root/probe.api"
state_before=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
SB_PROBE_API='' SB_PROBE_API_FILE="$root/probe.api" sh "$score" test-node uuid-a | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["started"], d'
i=0
while [ "$i" -lt 30 ]; do
 state_now=$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')
 [ "$state_now" -gt "$state_before" ] && break
 sleep 0.2; i=$((i + 1))
done
[ "$(cat "$root/score/history"/*.tsv | wc -l | tr -d ' ')" -eq "$((state_before + 1))" ] || { echo 'state-file probe test did not persist' >&2; exit 1; }

# Legacy node rows without probe keys must report expired data instead of silently starting.
mkdir -p "$root/score-legacy"
printf 'legacy-key\tlegacy-uuid\t10.0.0.99\t443\tLegacyNode\t1\t1\t%s\tvless\n' "$(date +%s)" > "$root/score-legacy/nodes.tsv"
if SB_SCORE_DIR="$root/score-legacy" sh "$score" test-node 10.0.0.99 > "$root/result"; then
 echo 'legacy node test-node accepted' >&2; exit 1
fi
grep -q '节点数据已过期' "$root/result"

# Delete-missing stages history first and moves nodes last so failures remain retryable.
now_del=$(date +%s)
mkdir -p "$root/score-del/history" "$root/state-del"
hf_del="$root/score-del/history/$(date -r "$now_del" '+%Y-%m-%d' 2>/dev/null || date -d "@$now_del" '+%Y-%m-%d').tsv"
printf 'keep\tu1\t10.0.0.20\t443\tKeep\t1\t%s\tvless\tcfg\t测试配置\tp1\n' "$now_del" > "$root/score-del/nodes.tsv"
printf 'drop\tu2\t10.0.0.21\t443\tDrop\t0\t%s\tvless\tcfg\t测试配置\tp2\n' "$now_del" >> "$root/score-del/nodes.tsv"
printf '%s\tkeep\t3\t100\t0\t0\tcfg\n%s\tdrop\t0\t-\t1\t2\tcfg\n' "$now_del" "$now_del" > "$hf_del"
if [ "$(id -u)" -ne 0 ]; then
 chmod 000 "$hf_del"
 if SB_SCORE_DIR="$root/score-del" SB_STATE="$root/state-del" sh "$score" delete-missing > "$root/result"; then
  chmod 600 "$hf_del"
  echo 'delete-missing succeeded with unreadable history' >&2; exit 1
 fi
 grep -q '清理失败' "$root/result"
 chmod 600 "$hf_del"
 python3 - "$root/score-del/nodes.tsv" "$hf_del" <<'PY'
import pathlib, sys
assert len(pathlib.Path(sys.argv[1]).read_text().splitlines()) == 2
assert len(pathlib.Path(sys.argv[2]).read_text().splitlines()) == 2
PY
fi
SB_SCORE_DIR="$root/score-del" SB_STATE="$root/state-del" sh "$score" delete-missing | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["deleted"] == 1, d'
python3 - "$root/score-del/nodes.tsv" "$hf_del" <<'PY'
import pathlib, sys
nodes = pathlib.Path(sys.argv[1]).read_text().splitlines()
hist = pathlib.Path(sys.argv[2]).read_text().splitlines()
assert len(nodes) == 1 and nodes[0].split('\t')[2] == '10.0.0.20', nodes
assert len(hist) == 1 and hist[0].split('\t')[1] == 'keep', hist
PY
[ -z "$(find "$root/score-del" -maxdepth 1 -name '.delete.*' -print)" ]

# Prune history files older than 30 days.
: > "$root/score/history/2000-01-01.tsv"
sh "$score" run >/dev/null
[ ! -e "$root/score/history/2000-01-01.tsv" ]

# Isolated aggregation test for range filters and bucket series.
now=$(date +%s)
mkdir -p "$root/data2/configs" "$root/state2" "$root/score2/history"
cat > "$root/score2/nodes.tsv" <<EOF
uuid-x	uuid-x	10.0.0.9	443	Node-X	1	$now	trojan	cfg	测试配置	p-x
EOF
hf="$root/score2/history/$(date -r "$now" '+%Y-%m-%d' 2>/dev/null || date -d "@$now" '+%Y-%m-%d').tsv"
cat > "$hf" <<EOF
$((now - 1800))	uuid-x	3	100	0	0
$((now - 7200))	uuid-x	3	500	0	0
$((now - 100000))	uuid-x	3	700	0	0
$((now - 3000000))	uuid-x	0	-	1	2
EOF
run_data() {
 SB_NOW="$now" SB_SCORE_DIR="$root/score2" SB_STATE="$root/state2" sh "$score" data "$1"
}
run_data 3600 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["type"] == "trojan" and n["availability"] == 100.0 and n["avg"] == 100 and n["rounds"] == 1 and n["current"] == 100 and n["score"] == 100 and n["stars"] == 5, n; s=n["series"]; assert len(s) == 1 and s[0][1] == 100 and s[0][2] == 100, s'
run_data 21600 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["availability"] == 100.0 and n["avg"] == 300 and n["rounds"] == 2 and n["score"] == 85 and n["stars"] == 4, n'
run_data 86400 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["rounds"] == 2 and n["avg"] == 300, n'
run_data 604800 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["rounds"] == 3 and n["avg"] == 433 and n["score"] == 82 and n["stars"] == 4, n'
run_data 2592000 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["rounds"] == 3 and n["avg"] == 433, n'
[ -f "$root/state2/score.cache.3600" ]
SB_NOW="$((now + 2400))" SB_SCORE_DIR="$root/score2" SB_STATE="$root/state2" sh "$score" data 3600 > "$root/data-later.json"
python3 - "$root/data-later.json" "$((now + 2400))" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
n = d['nodes'][0]
assert d['generated_at'] == int(sys.argv[2]), d
assert n['rounds'] == 0 and n['availability'] is None and n['avg'] is None and n['score'] is None and n['series'] == [], n
PY

# WireGuard/endpoints coverage, control-character names, and per-config history.
mkdir -p "$root/data3/configs" "$root/state3" "$root/score3"
echo cfg > "$root/state3/running"
"$SB_UCI" set singbox.cfg.name='配置甲'
"$SB_UCI" set singbox.cfg2.name='配置乙'
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
weird = '奇怪\t节点\n"Q"\\'
cfg = {
    'outbounds': [
        {'tag': '🚀 Proxy', 'type': 'selector', 'outbounds': ['A-1', 'WG-1', weird, 'WG-EP']},
        {'tag': 'A-1', 'type': 'vless', 'server': '10.0.0.1', 'server_port': 443, 'uuid': 'uuid-a'},
        {'tag': 'WG-1', 'type': 'wireguard', 'server': '10.0.0.8', 'server_port': 51820, 'private_key': 'wg-priv', 'peer_public_key': 'wg-pub'},
        {'tag': weird, 'type': 'vless', 'server': '10.0.0.2', 'server_port': 443, 'uuid': 'uuid-weird'},
        {'tag': 'DIRECT', 'type': 'direct'},
    ],
    'endpoints': [
        {'tag': 'WG-EP', 'type': 'wireguard', 'private_key': 'ep-priv', 'peers': [
            {'address': '10.0.0.9', 'port': 51821, 'public_key': 'ep-pub', 'allowed_ips': ['0.0.0.0/0']}
        ]},
    ],
}
(root / 'data3/configs/cfg.json').write_text(json.dumps(cfg, ensure_ascii=False))
outbounds = {'outbounds': [
    {'tag': '🚀 Proxy', 'type': 'selector'},
    {'tag': '__sb_probe__ready', 'type': 'selector'},
    {'tag': 'A-1', 'type': 'vless'},
    {'tag': 'WG-1', 'type': 'wireguard'},
    {'tag': weird, 'type': 'vless'},
    {'tag': 'WG-EP', 'type': 'wireguard'},
    {'tag': 'DIRECT', 'type': 'direct'},
]}
(root / 'outbounds.json').write_text(json.dumps(outbounds, ensure_ascii=False))
delays = {
    'A-1': [100, 100, 100],
    'WG-1': [80, 80, 80],
    weird: [120, 120, 120],
    'WG-EP': [90, 90, 90],
}
(root / 'clash/delays.json').write_text(json.dumps(delays, ensure_ascii=False))
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 4 and d["present"] == 4 and d["missing"] == 0, d'
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
weird = '奇怪\t节点\n"Q"\\'
weird_tsv = json.dumps(weird, ensure_ascii=False)[1:-1]
raw = (root / 'score3/nodes.tsv').read_text().splitlines()
rows = [line.split('\t') for line in raw]
assert len(raw) == 4 and all(len(row) == 11 for row in rows), rows
assert all(row[8] == 'cfg' and row[9] == '配置甲' for row in rows), rows
assert all(row[10] for row in rows), rows
assert any(row[4] == weird_tsv for row in rows), rows
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" data 86400 > "$root/data3.json"
python3 - "$root/data3.json" <<'PY'
import json, sys
weird = '奇怪\t节点\n"Q"\\'
d = json.load(open(sys.argv[1]))
nodes = d['nodes']
assert len(nodes) == 4 and all(n['config_name'] == '配置甲' and n['config_id'] == 'cfg' and n['present'] == 1 for n in nodes), nodes
wg = {n['server']: n for n in nodes if n['type'] == 'wireguard'}
assert set(wg) == {'10.0.0.8', '10.0.0.9'}, wg
assert wg['10.0.0.8']['port'] == '51820' and wg['10.0.0.9']['port'] == '51821', wg
weird_node = next(n for n in nodes if n['server'] == '10.0.0.2')
assert weird_node['name'] == weird, weird_node
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" run >/dev/null
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
calls = json.loads((root / 'clash/delay-calls.json').read_text())
weird = '奇怪\t节点\n"Q"\\'
for key in ['A-1', 'WG-1', weird, 'WG-EP']:
    assert calls.get(key) == 3, (key, calls)
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" data 86400 > "$root/data3.json"
python3 - "$root/data3.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
for n in d['nodes']:
    assert n['rounds'] == 1 and n['availability'] == 100.0, n
    if n['type'] == 'wireguard':
        assert n['score'] == 100, n
PY
python3 - <<'PY'
import json, pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
cfg2 = {
    'outbounds': [
        {'tag': 'A-1b', 'type': 'vless', 'server': '10.0.0.1', 'server_port': 443, 'uuid': 'uuid-a2'},
        {'tag': 'F-1', 'type': 'vless', 'server': '10.0.0.7', 'server_port': 443, 'uuid': 'uuid-f'},
    ],
}
(root / 'data3/configs/cfg2.json').write_text(json.dumps(cfg2, ensure_ascii=False))
(root / 'outbounds.json').write_text(json.dumps({'outbounds': [
    {'tag': 'A-1b', 'type': 'vless'},
    {'tag': 'F-1', 'type': 'vless'},
]}, ensure_ascii=False))
(root / 'clash/delays.json').write_text(json.dumps({'A-1b': [200, 200, 200], 'F-1': [300, 300, 300]}, ensure_ascii=False))
PY
echo cfg2 > "$root/state3/running"
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 6 and d["present"] == 2 and d["missing"] == 4, d'
python3 - <<'PY'
import pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
rows = [line.split('\t') for line in (root / 'score3/nodes.tsv').read_text().splitlines()]
old = [r for r in rows if r[8] == 'cfg']
new = [r for r in rows if r[8] == 'cfg2']
assert len(old) == 4 and all(r[5] == '0' and r[9] == '配置甲' for r in old), old
assert len(new) == 2 and all(r[5] == '1' and r[9] == '配置乙' for r in new), new
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" data 86400 > "$root/data3b.json"
python3 - "$root/data3b.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
nodes = d['nodes']
old_a = next(n for n in nodes if n['server'] == '10.0.0.1' and n['config_name'] == '配置甲')
new_a = next(n for n in nodes if n['server'] == '10.0.0.1' and n['config_name'] == '配置乙')
assert old_a['present'] == 0 and old_a['rounds'] == 1 and old_a['avg'] == 100, old_a
assert old_a['config_id'] == 'cfg' and new_a['present'] == 1 and new_a['config_id'] == 'cfg2' and new_a['rounds'] == 0 and new_a['availability'] is None, (old_a, new_a)
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" run >/dev/null
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" data 86400 > "$root/data3b.json"
python3 - "$root/data3b.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
nodes = d['nodes']
old_a = next(n for n in nodes if n['server'] == '10.0.0.1' and n['config_name'] == '配置甲')
new_a = next(n for n in nodes if n['server'] == '10.0.0.1' and n['config_name'] == '配置乙')
assert old_a['rounds'] == 1 and old_a['avg'] == 100, old_a
assert new_a['rounds'] == 1 and new_a['avg'] == 200 and new_a['availability'] == 100.0, new_a
f_node = next(n for n in nodes if n['server'] == '10.0.0.7')
assert f_node['rounds'] == 1 and f_node['avg'] == 300, f_node
PY
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" delete-missing | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["deleted"] == 4, d'
SB_BASE="$root/data3" SB_STATE="$root/state3" SB_SCORE_DIR="$root/score3" sh "$score" data 86400 > "$root/data3c.json"
python3 - "$root/data3c.json" <<'PY'
import json, pathlib, os, sys
root = pathlib.Path(os.environ['MOCK_ROOT'])
d = json.load(open(sys.argv[1]))
assert len(d['nodes']) == 2 and all(n['config_name'] == '配置乙' and n['rounds'] == 1 for n in d['nodes']), d
for hist in (root / 'score3/history').glob('*.tsv'):
    for line in hist.read_text().splitlines():
        assert line.split('\t')[6] == 'cfg2', line
PY

# Metadata cache signatures include the config id and content digest.
mkdir -p "$root/data4/configs" "$root/state4" "$root/score4"
"$SB_UCI" set singbox.cfg4a.name='配置甲4'
"$SB_UCI" set singbox.cfg4b.name='配置\乙4'
python3 - <<'PY'
import json, os, pathlib
root = pathlib.Path(os.environ['MOCK_ROOT'])
cfg_a = {'outbounds': [{'tag': 'X-1', 'type': 'vless', 'server': '10.0.0.10', 'server_port': 443, 'uuid': 'uuid-same'}]}
cfg_b = {'outbounds': [{'tag': 'Y-1', 'type': 'vless', 'server': '10.0.0.11', 'server_port': 443, 'uuid': 'uuid-same'}]}
text_a = json.dumps(cfg_a, ensure_ascii=False)
text_b = json.dumps(cfg_b, ensure_ascii=False)
assert len(text_a) == len(text_b), (len(text_a), len(text_b))
pa = root / 'data4/configs/cfg4a.json'
pb = root / 'data4/configs/cfg4b.json'
pa.write_text(text_a)
pb.write_text(text_b)
os.utime(pa, (1700000000, 1700000000))
os.utime(pb, (1700000000, 1700000000))
(root / 'state4/running').write_text('cfg4a')
(root / 'outbounds.json').write_text(json.dumps({'outbounds': [{'tag': 'X-1', 'type': 'vless'}]}, ensure_ascii=False))
PY
SB_BASE="$root/data4" SB_STATE="$root/state4" SB_SCORE_DIR="$root/score4" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 1 and d["present"] == 1, d'
python3 - <<'PY'
import json, os, pathlib
root = pathlib.Path(os.environ['MOCK_ROOT'])
(root / 'state4/running').write_text('cfg4b')
(root / 'outbounds.json').write_text(json.dumps({'outbounds': [{'tag': 'Y-1', 'type': 'vless'}]}, ensure_ascii=False))
PY
SB_BASE="$root/data4" SB_STATE="$root/state4" SB_SCORE_DIR="$root/score4" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 2 and d["present"] == 1 and d["missing"] == 1, d'
python3 - <<'PY'
import json, os, pathlib
root = pathlib.Path(os.environ['MOCK_ROOT'])
cfg_b = {'outbounds': [{'tag': 'Z-1', 'type': 'vless', 'server': '10.0.0.11', 'server_port': 443, 'uuid': 'uuid-same'}]}
pb = root / 'data4/configs/cfg4b.json'
pb.write_text(json.dumps(cfg_b, ensure_ascii=False))
os.utime(pb, (1700000000, 1700000000))
(root / 'outbounds.json').write_text(json.dumps({'outbounds': [{'tag': 'Z-1', 'type': 'vless'}]}, ensure_ascii=False))
PY
SB_BASE="$root/data4" SB_STATE="$root/state4" SB_SCORE_DIR="$root/score4" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 2 and d["present"] == 1 and d["missing"] == 1, d'
python3 - <<'PY'
import pathlib, os
root = pathlib.Path(os.environ['MOCK_ROOT'])
rows = [line.split('\t') for line in (root / 'score4/nodes.tsv').read_text().splitlines()]
cfg_b = [r for r in rows if r[8] == 'cfg4b']
assert len(cfg_b) == 1 and cfg_b[0][0] == 'uuid-same@10.0.0.11' and cfg_b[0][4] == 'Z-1' and cfg_b[0][5] == '1', rows
PY
SB_BASE="$root/data4" SB_STATE="$root/state4" SB_SCORE_DIR="$root/score4" sh "$score" data 86400 > "$root/data4.json"
python3 - "$root/data4.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
n = next(x for x in d['nodes'] if x['server'] == '10.0.0.11')
assert n['config_name'] == '配置\\乙4', n
PY

# Best-node election: current config, present nodes, 3 rounds and 9 probes per node.
bnow=1800000000
mkdir -p "$root/data5/configs" "$root/state5" "$root/score5/history"
echo cfg > "$root/state5/running"
"$SB_UCI" set singbox.cfg.name='最佳配置'
"$SB_UCI" set singbox.other.name='其他配置'
cat > "$root/score5/nodes.tsv" <<'EOF'
key-a	uuid-a	10.0.0.1	443	Node-A	1	1800000000	vless	cfg	最佳配置	probe-a
key-b	uuid-b	10.0.0.2	443	Node-B	1	1800000000	vless	cfg	最佳配置	probe-b
key-c	uuid-c	10.0.0.3	443	Node-C	1	1800000000	vless	cfg	最佳配置	probe-c
key-d	uuid-d	10.0.0.4	443	Node-D	1	1800000000	vless	cfg	最佳配置	probe-d
key-e	uuid-e	10.0.0.5	443	Node-E	1	1800000000	vless	cfg	最佳配置	probe-e
key-f	uuid-f	10.0.0.6	443	Node-F	1	1800000000	vless	other	其他配置	probe-f
key-g	uuid-g	10.0.0.7	443	Node-G	0	1800000000	vless	cfg	最佳配置	probe-g
EOF
bhf="$root/score5/history/2099-01-01.tsv"
for t in $((bnow - 1800)) $((bnow - 1200)) $((bnow - 600)); do
 printf '%s\tkey-a\t3\t100\t0\t0\tcfg\n' "$t"
 printf '%s\tkey-b\t3\t200\t0\t0\tcfg\n' "$t"
 printf '%s\tkey-c\t2\t300\t1\t0\tcfg\n' "$t"
 printf '%s\tkey-e\t0\t-\t3\t0\tcfg\n' "$t"
 printf '%s\tkey-f\t3\t50\t0\t0\tother\n' "$t"
 printf '%s\tkey-g\t3\t50\t0\t0\tcfg\n' "$t"
done > "$bhf"
for t in $((bnow - 1200)) $((bnow - 600)); do
 printf '%s\tkey-d\t3\t50\t0\t0\tcfg\n' "$t"
done >> "$bhf"
SB_NOW="$bnow" SB_BASE="$root/data5" SB_STATE="$root/state5" SB_SCORE_DIR="$root/score5" sh "$score" data 86400 > "$root/data5.json"
python3 - "$root/data5.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d['best_ready'] is True and d['best_count'] == 3 and d['best_min_rounds'] == 3 and d['best_min_probes'] == 9, d
assert d['best_keys'] == ['key-a', 'key-b', 'key-c'], d['best_keys']
by = {n['key']: n for n in d['nodes']}
for key, rank in [('key-a', 1), ('key-b', 2), ('key-c', 3)]:
    n = by[key]
    assert n['best'] == 1 and n['best_rank'] == rank, n
for key in ['key-d', 'key-e', 'key-f', 'key-g']:
    n = by[key]
    assert n['best'] == 0 and n['best_rank'] == 0, n
assert by['key-a']['score'] == 100 and by['key-b']['score'] == 98 and by['key-c']['score'] == 73, by
PY
SB_NOW="$((bnow + 2400))" SB_BASE="$root/data5" SB_STATE="$root/state5" SB_SCORE_DIR="$root/score5" sh "$score" data 3600 > "$root/data5b.json"
python3 - "$root/data5b.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d['best_ready'] is False and d['best_keys'] == [], d
assert all(n['best'] == 0 and n['best_rank'] == 0 for n in d['nodes']), d['nodes']
PY
mkdir -p "$root/state6" "$root/score6"
SB_NOW="$bnow" SB_SCORE_DIR="$root/score6" SB_STATE="$root/state6" sh "$score" data 86400 | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["best_ready"] is False and d["best_keys"] == [] and d["best_count"] == 3 and d["best_min_rounds"] == 3 and d["best_min_probes"] == 9, d'

# Legacy 12-column nodes and server-keyed history migrate to UUID-keyed history on first sync.
now_mig=$(date +%s)
mkdir -p "$root/data7/configs" "$root/state7" "$root/score7/history"
echo cfg7 > "$root/state7/running"
"$SB_UCI" set singbox.cfg7.name='配置7'
python3 - "$root" <<'PY'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
cfg = {'outbounds': [{'tag': 'N-7', 'type': 'vless', 'server': '10.0.0.77', 'server_port': 443, 'uuid': 'u7'}]}
(root / 'data7/configs/cfg7.json').write_text(json.dumps(cfg, ensure_ascii=False))
(root / 'outbounds.json').write_text(json.dumps({'outbounds': [{'tag': 'N-7', 'type': 'vless'}]}, ensure_ascii=False))
PY
printf 'u7\tu7\t10.0.0.77\t443\tN-7\t1\t1\t%s\tvless\tcfg7\t配置7\tp-N-7\n' "$now_mig" > "$root/score7/nodes.tsv"
hf_mig="$root/score7/history/$(date -r "$now_mig" '+%Y-%m-%d' 2>/dev/null || date -d "@$now_mig" '+%Y-%m-%d').tsv"
printf '%s\t10.0.0.77\t3\t120\t0\t0\tcfg7\n' "$now_mig" > "$hf_mig"
SB_BASE="$root/data7" SB_STATE="$root/state7" SB_SCORE_DIR="$root/score7" sh "$score" sync | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["total"] == 1 and d["present"] == 1 and d["missing"] == 0, d'
python3 - "$root/score7/nodes.tsv" "$hf_mig" <<'PY'
import pathlib, sys
rows = [line.split('\t') for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert len(rows) == 1 and len(rows[0]) == 11, rows
assert rows[0][0] == 'u7' and rows[0][1] == 'u7' and rows[0][5] == '1', rows
hist = [line.split('\t') for line in pathlib.Path(sys.argv[2]).read_text().splitlines()]
assert len(hist) == 1 and hist[0][1] == 'u7', hist
PY
[ -f "$root/score7/.history-keyed" ]
SB_NOW="$now_mig" SB_SCORE_DIR="$root/score7" SB_STATE="$root/state7" sh "$score" data 86400 | python3 -c 'import json,sys; n=json.load(sys.stdin)["nodes"][0]; assert n["key"] == "u7" and n["rounds"] == 1 and n["avg"] == 120, n'

echo 'Score tests passed'

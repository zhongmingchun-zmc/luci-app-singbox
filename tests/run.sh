#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ -f "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js" ]
[ -f "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/icon.svg" ]
[ -f "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" ]
[ ! -e "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox-lite" ]
if grep -R -q 'singbox-lite' "$repo/luci-app-singbox"; then echo 'legacy name remains in active package' >&2; exit 1; fi
if grep -R -q 'base64' "$repo/luci-app-singbox"; then echo 'base64 dependency remains in active package' >&2; exit 1; fi
if grep -q 'control.sh restart' "$repo/packaging/install.sh"; then echo 'installer must not restart core' >&2; exit 1; fi
if grep -q 'control.sh start' "$repo/luci-app-singbox/Makefile"; then echo 'package scripts must not start core' >&2; exit 1; fi
pkg_version=$(sed -n 's/^PKG_VERSION:=//p' "$repo/luci-app-singbox/Makefile")
pkg_release=$(sed -n 's/^PKG_RELEASE:=//p' "$repo/luci-app-singbox/Makefile")
[ -n "$pkg_version" ] && [ -n "$pkg_release" ] || { echo 'package version missing from Makefile' >&2; exit 1; }
grep -q "luci-app-singbox-${pkg_version}-r${pkg_release}.apk" "$repo/packaging/install.sh" || { echo 'installer must reference current APK' >&2; exit 1; }
grep -q "'luci-app-singbox-${pkg_version}-r${pkg_release}'" "$repo/packaging/install.sh" || { echo 'installer must check current installed version' >&2; exit 1; }
python3 - "$repo" <<'PY'
import json
import pathlib
import re
import sys

repo = pathlib.Path(sys.argv[1])
overview = (repo / 'luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js').read_text()
match = re.search(r"for \(const method of \[([^\]]+)\]\)", overview)
methods = set(re.findall(r"'([a-z_]+)'", match.group(1)))
rpcd = (repo / 'luci-app-singbox/root/usr/libexec/rpcd/singbox').read_text()
listed = json.loads(re.search(r"cat <<'JSON'\n(.*?)\nJSON", rpcd, re.S).group(1))
acl = json.loads((repo / 'luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json').read_text())['luci-app-singbox']
allowed = set(acl.get('read', {}).get('ubus', {}).get('singbox', [])) | set(acl.get('write', {}).get('ubus', {}).get('singbox', []))
missing_list = sorted(methods - set(listed))
missing_acl = sorted(methods - allowed)
if missing_list or missing_acl:
    sys.stderr.write('RPC registration mismatch: rpcd list missing %s; ACL missing %s\n' % (missing_list, missing_acl))
    sys.exit(1)
PY
grep -q 'score.sh post-start' "$repo/luci-app-singbox/root/usr/libexec/singbox/run.sh" || { echo 'kernel start must trigger score sync' >&2; exit 1; }
if grep -q 'API_BASE/proxies/.*/delay' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"; then echo 'scoring must not call main proxy delay API' >&2; exit 1; fi
if grep -q 'clash' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"; then echo 'scoring must not depend on Clash API' >&2; exit 1; fi
[ -f "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-api.uc" ]
grep -q '"$PROBE_API_UC" await' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must use native API future await' >&2; exit 1; }
grep -q '"$PROBE_API_UC" outbounds' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must read nodes from native API outbounds' >&2; exit 1; }
grep -q 'SubscribeGroups' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-api.uc" || { echo 'native API future must read probe results' >&2; exit 1; }
grep -q 'SubscribeOutbounds' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-api.uc" || { echo 'native API list must use SubscribeOutbounds' >&2; exit 1; }
grep -q "type: 'api'" "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must expose native API service' >&2; exit 1; }
if grep -q 'clash_api' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc"; then echo 'probe config must not use Clash API' >&2; exit 1; fi
grep -q 'tolerance: 65535' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe URLTest groups must use large tolerance' >&2; exit 1; }
grep -q 'singbox.score.url' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-setup.sh" || { echo 'probe setup must read scoring URL at startup' >&2; exit 1; }
grep -q 'DEFAULT_URL=.http://www.gstatic.com/generate_204.' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'default scoring URL must be http 204' >&2; exit 1; }
grep -q '"update_restart":{}' "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox" || { echo 'rpc must expose update_restart' >&2; exit 1; }
grep -q 'update_restart) "$CTL" update-restart' "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox" || { echo 'rpc must dispatch update_restart' >&2; exit 1; }
grep -q '"update_restart"' "$repo/luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json" || { echo 'acl must allow update_restart' >&2; exit 1; }
grep -q '"direct":{}' "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox" || { echo 'rpc must expose direct' >&2; exit 1; }
grep -q 'direct) "$DIRECT" snapshot' "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox" || { echo 'rpc must dispatch direct' >&2; exit 1; }
grep -q '"direct"' "$repo/luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json" || { echo 'acl must allow direct' >&2; exit 1; }
if grep -q "E('select'" "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'native selects must not be used in the overview UI' >&2; exit 1; fi
grep -q 'auto_redirect_output_mark' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must derive TUN bypass mark' >&2; exit 1; }
grep -q '0x2024' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must default TUN bypass mark to 0x2024' >&2; exit 1; }
[ -f "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-setup.sh" ]
grep -q 'score-probe-setup.sh' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must prepare persistent probe instance' >&2; exit 1; }
grep -q 'score-probe-setup.sh prepare' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must prepare probe config before launch' >&2; exit 1; }
grep -q 'score-probe-setup.sh ready' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must publish probe api only after readiness' >&2; exit 1; }
grep -q 'procd_open_instance score_probe' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must manage score_probe procd instance' >&2; exit 1; }
grep -q 'PROBE_API_FILE' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must read persistent probe API state' >&2; exit 1; }
grep -q 'probe_health' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must health-check probe API before use' >&2; exit 1; }
grep -q '"$PROBE_API_UC" ready' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring health check must verify probe marker' >&2; exit 1; }
grep -q '"$PROBE_API_UC" ready' "$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh" || { echo 'control readiness must verify probe marker' >&2; exit 1; }
grep -q '"$PROBE_API_UC" ready' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-setup.sh" || { echo 'probe publisher must verify probe marker' >&2; exit 1; }
grep -q '__sb_probe__ready' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must expose readiness marker' >&2; exit 1; }
grep -q '__sb_probe__ready' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-api.uc" || { echo 'native API helper must verify readiness marker' >&2; exit 1; }
grep -q 'file_digest' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'metadata cache must include content digest' >&2; exit 1; }
grep -q 'SCORE_DATA_REFRESH_MS' "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js" || { echo 'score dashboard must refresh stale rolling data' >&2; exit 1; }
if grep -Eq "trap '[^']*' EXIT HUP INT TERM" "$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh" "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox"; then echo 'signal traps must exit after cleanup' >&2; exit 1; fi
grep -q 'const endpoints = list(config.endpoints)' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must include endpoints' >&2; exit 1; }
if grep -q '!item.uuid && !item.password' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc"; then echo 'probe config must not require uuid/password credentials' >&2; exit 1; fi
grep -q '"score_save_settings":.*"threads":1' "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox" || { echo 'rpc score defaults must use one thread' >&2; exit 1; }
if grep -q 'start_probe_instance\|cleanup_probe' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"; then echo 'scoring must not spawn or kill probe instance' >&2; exit 1; fi
grep -q 'service_instance_pid main' "$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh" || { echo 'control must resolve main instance pid' >&2; exit 1; }
grep -q 'service_instance_pid score_probe' "$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh" || { echo 'control must resolve probe instance pid' >&2; exit 1; }
for file in "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/luci-app-singbox/root/etc/init.d/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; do sh -n "$file"; done
node --check "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"
node "$repo/tests/ui-draft.js"
node "$repo/tests/ui-score.js"
node "$repo/tests/ui-profile.js"
if grep -q 'this.log(result.message' "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'generic RPC success message must not be logged by UI' >&2; exit 1; fi
if ! grep -q "require uci" "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'UI must use LuCI uci module' >&2; exit 1; fi
if ! grep -q "ui.showIndicator('singbox-changes'" "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'UI must show unsaved change indicator' >&2; exit 1; fi
if grep -q 'setCoreLevel\|loadCoreLevel' "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'core log level must be display-only' >&2; exit 1; fi
if grep -Eq '[[:space:]]od[[:space:]]' "$repo/luci-app-singbox/root/usr/libexec/singbox/control.sh" "$repo/luci-app-singbox/root/usr/libexec/rpcd/singbox"; then echo 'od applet is unavailable in default OpenWrt BusyBox' >&2; exit 1; fi
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/luci/menu.d/luci-app-singbox.json" >/dev/null
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json" >/dev/null
if command -v shellcheck >/dev/null 2>&1; then shellcheck -S warning -s sh "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; fi
"$repo/tests/control.sh"
sh "$repo/tests/score.sh"
sh "$repo/tests/direct.sh"

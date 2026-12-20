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
grep -q 'score.sh post-start' "$repo/luci-app-singbox/root/usr/libexec/singbox/run.sh" || { echo 'kernel start must trigger score sync' >&2; exit 1; }
if grep -q 'API_BASE/proxies/.*/delay' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh"; then echo 'scoring must not call main proxy delay API' >&2; exit 1; fi
grep -q 'PROBE_API_BASE/group/' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must use isolated probe group delay' >&2; exit 1; }
grep -q 'auto_redirect_output_mark' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must derive TUN bypass mark' >&2; exit 1; }
grep -q '0x2024' "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe.uc" || { echo 'probe config must default TUN bypass mark to 0x2024' >&2; exit 1; }
[ -f "$repo/luci-app-singbox/root/usr/libexec/singbox/score-probe-setup.sh" ]
grep -q 'score-probe-setup.sh' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must prepare persistent probe instance' >&2; exit 1; }
grep -q 'score-probe-setup.sh prepare' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must prepare probe config before launch' >&2; exit 1; }
grep -q 'score-probe-setup.sh ready' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must publish probe api only after readiness' >&2; exit 1; }
grep -q 'procd_open_instance score_probe' "$repo/luci-app-singbox/root/etc/init.d/singbox" || { echo 'init must manage score_probe procd instance' >&2; exit 1; }
grep -q 'PROBE_API_FILE' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must read persistent probe API state' >&2; exit 1; }
grep -q 'probe_health' "$repo/luci-app-singbox/root/usr/libexec/singbox/score.sh" || { echo 'scoring must health-check probe API before use' >&2; exit 1; }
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

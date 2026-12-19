#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ -f "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js" ]
[ -f "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/icon.svg" ]
[ ! -e "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox-lite" ]
if grep -R -q 'singbox-lite' "$repo/luci-app-singbox"; then echo 'legacy name remains in active package' >&2; exit 1; fi
if grep -R -q 'base64' "$repo/luci-app-singbox"; then echo 'base64 dependency remains in active package' >&2; exit 1; fi
if grep -q 'control.sh restart' "$repo/packaging/install.sh"; then echo 'installer must not restart core' >&2; exit 1; fi
if grep -q 'control.sh start' "$repo/luci-app-singbox/Makefile"; then echo 'package scripts must not start core' >&2; exit 1; fi
for file in "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/luci-app-singbox/root/etc/init.d/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; do sh -n "$file"; done
node --check "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"
node "$repo/tests/ui-draft.js"
if grep -q 'this.log(result.message' "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'generic RPC success message must not be logged by UI' >&2; exit 1; fi
if ! grep -q "require uci" "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'UI must use LuCI uci module' >&2; exit 1; fi
if ! grep -q "ui.showIndicator('singbox-changes'" "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"; then echo 'UI must show unsaved change indicator' >&2; exit 1; fi
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/luci/menu.d/luci-app-singbox.json" >/dev/null
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json" >/dev/null
if command -v shellcheck >/dev/null 2>&1; then shellcheck -S warning -s sh "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; fi
"$repo/tests/control.sh"

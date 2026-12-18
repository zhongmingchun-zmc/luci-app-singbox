#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ -f "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js" ]
[ ! -e "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox-lite" ]
if grep -R -q 'singbox-lite' "$repo/luci-app-singbox"; then echo 'legacy name remains in active package' >&2; exit 1; fi
if grep -R -q 'base64' "$repo/luci-app-singbox"; then echo 'base64 dependency remains in active package' >&2; exit 1; fi
for file in "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/luci-app-singbox/root/etc/init.d/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; do sh -n "$file"; done
node --check "$repo/luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js"
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/luci/menu.d/luci-app-singbox.json" >/dev/null
python3 -m json.tool "$repo/luci-app-singbox/root/usr/share/rpcd/acl.d/luci-app-singbox.json" >/dev/null
if command -v shellcheck >/dev/null 2>&1; then shellcheck -S warning -s sh "$repo"/luci-app-singbox/root/usr/libexec/singbox/*.sh "$repo"/luci-app-singbox/root/usr/libexec/rpcd/singbox "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; fi
"$repo/tests/control.sh"

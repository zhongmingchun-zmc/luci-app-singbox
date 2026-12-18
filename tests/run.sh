#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
for file in "$repo"/luci-app-singbox-lite/root/usr/libexec/singbox-lite/*.sh "$repo"/luci-app-singbox-lite/root/usr/libexec/rpcd/singbox-lite "$repo"/luci-app-singbox-lite/root/etc/init.d/singbox-lite "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; do sh -n "$file"; done
node --check "$repo/luci-app-singbox-lite/htdocs/luci-static/resources/view/singbox-lite/overview.js"
python3 -m json.tool "$repo/luci-app-singbox-lite/root/usr/share/luci/menu.d/luci-app-singbox-lite.json" >/dev/null
python3 -m json.tool "$repo/luci-app-singbox-lite/root/usr/share/rpcd/acl.d/luci-app-singbox-lite.json" >/dev/null
if command -v shellcheck >/dev/null 2>&1; then shellcheck -S warning -s sh "$repo"/luci-app-singbox-lite/root/usr/libexec/singbox-lite/*.sh "$repo"/luci-app-singbox-lite/root/usr/libexec/rpcd/singbox-lite "$repo"/packaging/install.sh "$repo"/scripts/build-run.sh; fi
"$repo/tests/control.sh"

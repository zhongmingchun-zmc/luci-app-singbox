#!/bin/sh
set -u
[ "${1:-}" = scheduled ] || exit 1
[ "$(uci -q get singbox.main.auto_update 2>/dev/null)" = 1 ] || exit 0
/usr/libexec/singbox/control.sh scheduled-update >/dev/null

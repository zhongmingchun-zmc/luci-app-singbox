#!/bin/sh
set -u
CTL=/usr/libexec/singbox-lite/control.sh
UCI=uci
[ "${1:-}" = scheduled ] || exit 1
[ "$("$UCI" -q get singbox-lite.main.auto_update 2>/dev/null)" = 1 ] || exit 0
id=$("$UCI" -q get singbox-lite.main.active_config 2>/dev/null) || exit 0
[ -n "$id" ] || exit 0
"$CTL" update "$id" >/dev/null

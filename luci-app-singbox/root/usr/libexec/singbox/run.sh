#!/bin/sh
set -eu
id=${1:-}
case "$id" in ''|*[!a-zA-Z0-9_-]*) exit 1;; esac
cd /etc/singbox
exec /usr/bin/sing-box run -c "/etc/singbox/configs/$id.json"

#!/bin/sh
set -eu
id=${1:-}
case "$id" in ''|*[!a-zA-Z0-9_-]*) exit 1;; esac
cd /etc/singbox
mkdir -p /var/run/singbox
chmod 700 /var/run/singbox
exec /usr/bin/sing-box run --disable-color -c "/etc/singbox/configs/$id.json" >> /var/run/singbox/core.log 2>&1

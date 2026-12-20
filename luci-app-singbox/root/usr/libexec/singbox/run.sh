#!/bin/sh
set -eu
id=${1:-}
case "$id" in ''|*[!a-zA-Z0-9_-]*) exit 1;; esac
cd /etc/singbox
mkdir -p /var/run/singbox
chmod 700 /var/run/singbox
if [ -x /usr/libexec/singbox/score.sh ]; then
 ( /usr/libexec/singbox/score.sh post-start </dev/null >/dev/null 2>&1 & )
fi
exec /usr/bin/sing-box run --disable-color -c "/etc/singbox/configs/$id.json" >> /var/run/singbox/core.log 2>&1

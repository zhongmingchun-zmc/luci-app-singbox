#!/bin/sh
set -eu
fail() { printf 'SingBox: %s\n' "$1" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail '请以 root 安装'
[ "$(uname -m)" = aarch64 ] || fail '仅支持 R3S ARM64'
[ -r /etc/openwrt_release ] || fail '无法识别固件'
. /etc/openwrt_release
[ "${DISTRIB_ID:-}" = iStoreOS ] && [ "${DISTRIB_RELEASE:-}" = 25.12.6 ] && [ "${DISTRIB_REVISION:-}" = 2026112721 ] &&
 [ "${DISTRIB_TARGET:-}" = rockchip/armv8 ] && [ "${DISTRIB_ARCH:-}" = aarch64_generic ] || fail '固件版本或包架构不匹配'
command -v ubus >/dev/null 2>&1 && command -v jsonfilter >/dev/null 2>&1 || fail '固件缺少 ubus 或 jsonfilter'
board=$(ubus -S call system board 2>/dev/null | jsonfilter -e '@.board_name' 2>/dev/null) || fail '无法读取设备型号'
[ "$board" = 'friendlyarm,nanopi-r3s-lts' ] || fail '仅支持已确认的 NanoPi R3S LTS'
command -v apk >/dev/null 2>&1 || fail '未找到 apk 包管理器'
[ -f ./luci-app-singbox-0.1.0-r3.apk ] && [ -f ./sing-box_1.14.10_openwrt_aarch64_generic.apk ] || fail '安装包文件缺失'
echo '39d1cfac5cea20e6d7fb33117c3be831a9f714a14881abb1c032e15c54cb1f54  ./sing-box_1.14.10_openwrt_aarch64_generic.apk' | sha256sum -c - >/dev/null || fail '核心 APK 完整性校验失败'
available=$(df -k /overlay 2>/dev/null | awk 'NR==2 {print $4}')
case "$available" in ''|*[!0-9]*) fail '无法确认可用空间';; esac
[ "$available" -ge 122880 ] || fail '可用空间不足 120 MiB'
if [ -e /usr/bin/sing-box ] && ! apk info -e sing-box >/dev/null 2>&1; then
 fail '发现其他来源的 sing-box 核心；请先手动处理文件归属冲突'
fi
current_running=0
if [ -x /usr/libexec/singbox/control.sh ]; then
 ubus -S call service list '{"name":"singbox"}' 2>/dev/null |
  jsonfilter -e '@.*.instances.*.pid' 2>/dev/null | grep -q '[0-9]' && current_running=1
fi
legacy=0
if apk info -e luci-app-singbox-lite >/dev/null 2>&1 || [ -f /etc/config/singbox-lite ] || [ -d /etc/singbox-lite ]; then
 legacy=1
 umask 077
 mkdir -p /etc/singbox
 if [ -d /etc/singbox-lite ]; then
  cp -a /etc/singbox-lite/. /etc/singbox/ || fail '旧配置数据复制失败'
 fi
 if [ -f /etc/config/singbox-lite ]; then
  cp /etc/config/singbox-lite /etc/singbox/migration-uci || fail '旧设置备份失败'
 fi
 if [ -x /etc/init.d/singbox-lite ]; then
  /etc/init.d/singbox-lite enabled >/dev/null 2>&1 && : > /etc/singbox/restore-enabled
  ubus -S call service list '{"name":"singbox-lite"}' 2>/dev/null |
   jsonfilter -e '@.*.instances.*.pid' 2>/dev/null | grep -q '[0-9]' && : > /etc/singbox/restore-running
  /usr/libexec/singbox-lite/control.sh stop >/dev/null 2>&1 || :
  /etc/init.d/singbox-lite disable >/dev/null 2>&1 || :
 fi
 if apk info -e luci-app-singbox-lite >/dev/null 2>&1; then
  apk del luci-app-singbox-lite || fail '旧版插件卸载失败，未安装新版'
 fi
fi
set --
if ! apk info -v sing-box 2>/dev/null | grep -qx 'sing-box-1.14.10-r0'; then
 set -- "$@" ./sing-box_1.14.10_openwrt_aarch64_generic.apk
fi
if ! apk info -v luci-app-singbox 2>/dev/null | grep -qx 'luci-app-singbox-0.1.0-r3'; then
 set -- "$@" ./luci-app-singbox-0.1.0-r3.apk
fi
if [ "$#" -gt 0 ]; then
 apk add --allow-untrusted "$@" || fail 'apk 安装失败；旧设置备份保留在 /etc/singbox/migration-uci'
fi
if [ "$legacy" = 1 ]; then
 [ ! -f /etc/singbox/migration-uci ] || fail '旧设置迁移未完成'
 if [ -f /etc/crontabs/root ]; then
  cron_tmp=$(mktemp /etc/crontabs/root.XXXXXX) || fail '清理旧定时任务失败'
  sed '/# singbox-lite-managed$/d' /etc/crontabs/root > "$cron_tmp" || fail '清理旧定时任务失败'
  chmod 600 "$cron_tmp"
  mv -f "$cron_tmp" /etc/crontabs/root || fail '清理旧定时任务失败'
  /etc/init.d/cron reload >/dev/null 2>&1 || :
 fi
 rm -rf /etc/singbox-lite
 rm -f /etc/config/singbox-lite
 rm -rf /var/run/singbox-lite
fi
[ -x /usr/bin/sing-box ] && /usr/bin/sing-box version | grep -q '1.14.10' || fail '核心安装后版本校验失败'
if [ "$current_running" = 1 ] && [ "$#" -gt 0 ]; then
 /usr/libexec/singbox/control.sh restart | grep -q '"ok":true' || fail '核心已升级，但插件服务重启失败'
fi
printf 'SingBox 与官方 sing-box 1.14.10 核心已安装；请到「服务 → SingBox」查看。\n'

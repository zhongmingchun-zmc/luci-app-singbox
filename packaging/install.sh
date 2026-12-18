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
[ -f ./luci-app-singbox-0.1.0-r1.apk ] && [ -f ./sing-box_1.14.9_openwrt_aarch64_generic.apk ] || fail '安装包文件缺失'
echo 'e182a979ab0ba7b177632f29c020be01a2465bac7dc2486163c199c8b5d3ddbb  ./sing-box_1.14.9_openwrt_aarch64_generic.apk' | sha256sum -c - >/dev/null || fail '核心 APK 完整性校验失败'
available=$(df -k /overlay 2>/dev/null | awk 'NR==2 {print $4}')
case "$available" in ''|*[!0-9]*) fail '无法确认可用空间';; esac
[ "$available" -ge 122880 ] || fail '可用空间不足 120 MiB'
if [ -e /usr/bin/sing-box ] && ! apk info -e sing-box >/dev/null 2>&1; then
 fail '发现其他来源的 sing-box 核心；请先手动处理文件归属冲突'
fi
legacy=0; was_running=0; was_enabled=0
if apk info -e luci-app-singbox-lite >/dev/null 2>&1; then
 legacy=1
 umask 077
 mkdir -p /etc/singbox-lite
 if [ -f /etc/config/singbox-lite ]; then
  cp /etc/config/singbox-lite /etc/singbox-lite/migration-uci || fail '旧设置备份失败'
 fi
 /etc/init.d/singbox-lite enabled >/dev/null 2>&1 && was_enabled=1
 ubus -S call service list '{"name":"singbox-lite"}' 2>/dev/null |
  jsonfilter -e '@.*.instances.*.pid' 2>/dev/null | grep -q '[0-9]' && was_running=1
 apk del luci-app-singbox-lite || fail '旧版插件卸载失败，未安装新版'
fi
apk add --allow-untrusted ./sing-box_1.14.9_openwrt_aarch64_generic.apk ./luci-app-singbox-0.1.0-r1.apk || fail 'apk 安装失败；旧设置备份保留在 /etc/singbox-lite/migration-uci'
if [ "$legacy" = 1 ]; then
 if [ -f /etc/singbox-lite/migration-uci ]; then
  cp /etc/singbox-lite/migration-uci /etc/config/singbox-lite || fail '旧设置恢复失败'
  chmod 600 /etc/config/singbox-lite
 fi
 auto=$(uci -q get singbox-lite.main.auto_update 2>/dev/null || echo 0)
 cron=$(uci -q get singbox-lite.main.update_cron 2>/dev/null || :)
 if [ -z "$cron" ]; then
  legacy_times=$(uci -q get singbox-lite.main.update_times 2>/dev/null || :)
  cron='0 9,19 * * *'
  if [ "$legacy_times" != '09:00,19:00' ]; then
   auto=0
   printf '旧版自定义更新时间无法无损转换为单条 Cron 表达式，已暂停自动更新；请在页面设置。\n'
  fi
 fi
 delay=$(uci -q get singbox-lite.main.startup_delay 2>/dev/null || echo 10)
 panel=$(uci -q get singbox-lite.main.panel_url 2>/dev/null || :)
 /usr/libexec/singbox-lite/control.sh apply-settings "$auto" "$cron" "$delay" "$panel" "$was_enabled" >/dev/null || fail '旧设置已恢复，但重新应用设置失败'
 [ "$was_running" = 0 ] || /usr/libexec/singbox-lite/control.sh start >/dev/null || fail '旧设置已恢复，但服务未能重新启动'
 rm -f /etc/singbox-lite/migration-uci
fi
[ -x /usr/bin/sing-box ] && /usr/bin/sing-box version | grep -q '1.14.9' || fail '核心安装后版本校验失败'
printf 'SingBox 与官方 sing-box 1.14.9 核心已安装；请到「服务 → SingBox」查看。\n'

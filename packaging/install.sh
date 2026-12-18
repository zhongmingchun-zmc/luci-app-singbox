#!/bin/sh
set -eu
fail() { printf 'Sing-box Lite: %s\n' "$1" >&2; exit 1; }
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
[ -f ./luci-app-singbox-lite-0.1.0-r5.apk ] && [ -f ./sing-box_1.14.9_openwrt_aarch64_generic.apk ] || fail '安装包文件缺失'
echo 'e182a979ab0ba7b177632f29c020be01a2465bac7dc2486163c199c8b5d3ddbb  ./sing-box_1.14.9_openwrt_aarch64_generic.apk' | sha256sum -c - >/dev/null || fail '核心 APK 完整性校验失败'
available=$(df -k /overlay 2>/dev/null | awk 'NR==2 {print $4}')
case "$available" in ''|*[!0-9]*) fail '无法确认可用空间';; esac
[ "$available" -ge 122880 ] || fail '可用空间不足 120 MiB'
if [ -e /usr/bin/sing-box ] && ! apk info -e sing-box >/dev/null 2>&1; then
 fail '发现其他来源的 sing-box 核心；请先手动处理文件归属冲突'
fi
apk add --allow-untrusted ./sing-box_1.14.9_openwrt_aarch64_generic.apk ./luci-app-singbox-lite-0.1.0-r5.apk || fail 'apk 安装失败，请检查软件源和依赖'
[ -x /usr/bin/sing-box ] && /usr/bin/sing-box version | grep -q '1.14.9' || fail '核心安装后版本校验失败'
printf 'Sing-box Lite 与官方 sing-box 1.14.9 核心已安装；请到「服务 → Sing-box Lite」导入并选择配置。\n'

#!/bin/sh
set -eu
fail() { printf 'SingBox: %s\n' "$1" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail '请以 root 安装'
[ "$(uname -m)" = aarch64 ] || fail '仅支持 AArch64 (arm64) 设备'
[ -r /etc/openwrt_release ] || fail '无法识别 OpenWrt 固件'
. /etc/openwrt_release
case "${DISTRIB_RELEASE:-}" in 25.12.*) :;; *) fail '仅支持 OpenWrt 25.12.x';; esac
case "${DISTRIB_ARCH:-}" in aarch64|aarch64_*) :;; *) fail '仅支持 AArch64 包架构';; esac
command -v ubus >/dev/null 2>&1 && command -v jsonfilter >/dev/null 2>&1 || fail '固件缺少 ubus 或 jsonfilter'
command -v apk >/dev/null 2>&1 || fail '未找到 apk 包管理器'
command -v tar >/dev/null 2>&1 || fail '固件缺少 tar'
[ -f ./luci-app-singbox-0.1.0-r73.apk ] && [ -f ./sing-box-1.14.10-linux-arm64-musl.tar.gz ] || fail '安装包文件缺失'
echo 'a7d6e6d3a77e572735994a3dda96a48f60b454463d2b03a6fa65bf783e3726a1  ./sing-box-1.14.10-linux-arm64-musl.tar.gz' | sha256sum -c - >/dev/null || fail '内核压缩包完整性校验失败'
available=$(df -k /overlay 2>/dev/null | awk 'NR==2 {print $4}')
case "$available" in ''|*[!0-9]*) fail '无法确认可用空间';; esac
[ "$available" -ge 122880 ] || fail '可用空间不足 120 MiB'
if [ -e /usr/bin/sing-box ]; then
 if [ ! -x /usr/bin/sing-box ] || ! /usr/bin/sing-box version 2>/dev/null | grep -q '1.14.10'; then
  if apk info -e sing-box >/dev/null 2>&1; then
   fail '已安装其他版本的 sing-box 包；请先升级或移除后再安装'
  fi
  fail '发现其他来源的 sing-box 核心；请先手动处理文件归属冲突'
 fi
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
  /usr/libexec/singbox-lite/control.sh stop >/dev/null 2>&1 || :
  /etc/init.d/singbox-lite disable >/dev/null 2>&1 || :
 fi
 if apk info -e luci-app-singbox-lite >/dev/null 2>&1; then
  apk del luci-app-singbox-lite || fail '旧版插件卸载失败，未安装新版'
 fi
fi
set --
for pkg in ca-bundle firewall4 kmod-inet-diag kmod-nft-queue kmod-tun conntrack tcpdump; do
 apk info -e "$pkg" >/dev/null 2>&1 || set -- "$@" "$pkg"
done
if [ "$#" -gt 0 ]; then
 apk add "$@" || fail '缺少 sing-box 运行依赖；请确认软件源提供 conntrack、tcpdump、firewall4、kmod-inet-diag、kmod-nft-queue 和 kmod-tun'
fi
if [ ! -x /usr/bin/sing-box ]; then
 core_tmp=$(mktemp /usr/bin/.sing-box.XXXXXX) || fail '无法写入 sing-box 内核'
 license_tmp=${core_tmp}.license
 trap 'rm -f "$core_tmp" "$license_tmp"' EXIT HUP INT TERM
 tar -xzOf ./sing-box-1.14.10-linux-arm64-musl.tar.gz sing-box-1.14.10-linux-arm64-musl/sing-box > "$core_tmp" || fail 'sing-box 内核解压失败'
 chmod 755 "$core_tmp" || fail 'sing-box 内核权限设置失败'
 mkdir -p /usr/share/licenses/sing-box || fail '无法创建许可目录'
 tar -xzOf ./sing-box-1.14.10-linux-arm64-musl.tar.gz sing-box-1.14.10-linux-arm64-musl/LICENSE > "$license_tmp" || fail 'sing-box 许可文件解压失败'
 chmod 644 "$license_tmp" || fail 'sing-box 许可文件权限设置失败'
 mv -f "$core_tmp" /usr/bin/sing-box || fail 'sing-box 内核安装失败'
 mv -f "$license_tmp" /usr/share/licenses/sing-box/LICENSE || fail 'sing-box 许可文件安装失败'
 trap - EXIT HUP INT TERM
fi
set --
if ! apk info -v luci-app-singbox 2>/dev/null | grep -qx 'luci-app-singbox-0.1.0-r73'; then
 set -- "$@" ./luci-app-singbox-0.1.0-r73.apk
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
if [ -x /usr/libexec/singbox/control.sh ]; then
 /usr/libexec/singbox/control.sh stop >/dev/null 2>&1 || :
fi
printf 'SingBox 与官方 sing-box 1.14.10 核心已安装；请到「服务 → SingBox」查看。\n'

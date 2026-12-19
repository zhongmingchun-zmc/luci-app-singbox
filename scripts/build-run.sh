#!/bin/sh
# Build a package with a prepared OpenWrt 25.12.6 rockchip/armv8 SDK.
set -eu
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
: "${SDK_DIR:?Set SDK_DIR to the verified OpenWrt 25.12.6 rockchip/armv8 SDK directory}"
[ -f "$SDK_DIR/rules.mk" ] || { echo 'Invalid SDK_DIR' >&2; exit 1; }
sdk=$(CDPATH='' cd -- "$SDK_DIR" && pwd)
[ -x "$repo/tools/makeself/makeself.sh" ] || { echo 'Install megastep/makeself release-2.5.0 in tools/makeself' >&2; exit 1; }
mkdir -p "$sdk/package/luci-app-singbox" "$repo/dist/payload"
cp -R "$repo/luci-app-singbox/." "$sdk/package/luci-app-singbox/"
core_apk=${CORE_APK:-$repo/dist/sing-box_1.14.10_openwrt_aarch64_generic.apk}
if [ ! -f "$core_apk" ]; then
 curl --fail --location --proto '=https' --output "$core_apk" \
  https://github.com/SagerNet/sing-box/releases/download/v1.14.10/sing-box_1.14.10_openwrt_aarch64_generic.apk
fi
printf '%s  %s\n' 39d1cfac5cea20e6d7fb33117c3be831a9f714a14881abb1c032e15c54cb1f54 "$core_apk" | sha256sum -c -
make -C "$sdk" defconfig
make -C "$sdk" package/luci-app-singbox/clean
make -C "$sdk" package/luci-app-singbox/compile V=s
apk_file=$(find "$sdk/bin/packages" -type f -name 'luci-app-singbox-0.1.0-r15.apk' -print -quit)
[ -n "$apk_file" ] || { echo 'SDK did not produce the LuCI APK' >&2; exit 1; }
find "$repo/dist/payload" -maxdepth 1 -type f -name 'luci-app-singbox*.apk' -delete
find "$repo/dist/payload" -maxdepth 1 -type f -name 'sing-box_*_openwrt_aarch64_generic.apk' -delete
cp "$apk_file" "$repo/dist/payload/"
cp "$core_apk" "$repo/dist/payload/"
cp "$repo/packaging/install.sh" "$repo/dist/payload/install.sh"
chmod 755 "$repo/dist/payload/install.sh"
"$repo/tools/makeself/makeself.sh" --nox11 --gzip --sha256 \
 "$repo/dist/payload" "$repo/dist/luci-app-singbox-v0.1.0-arm64.run" \
 'SingBox Installer' ./install.sh
sh "$repo/dist/luci-app-singbox-v0.1.0-arm64.run" --check
(cd "$repo/dist" && sha256sum luci-app-singbox-v0.1.0-arm64.run > luci-app-singbox-v0.1.0-arm64.run.sha256)

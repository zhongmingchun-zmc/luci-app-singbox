#!/bin/sh
# Build a package with a prepared OpenWrt 25.12.6 rockchip/armv8 SDK.
set -eu
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
: "${SDK_DIR:?Set SDK_DIR to the verified OpenWrt 25.12.6 rockchip/armv8 SDK directory}"
[ -f "$SDK_DIR/rules.mk" ] || { echo 'Invalid SDK_DIR' >&2; exit 1; }
sdk=$(CDPATH='' cd -- "$SDK_DIR" && pwd)
[ -x "$repo/tools/makeself/makeself.sh" ] || { echo 'Install megastep/makeself release-2.5.0 in tools/makeself' >&2; exit 1; }
mkdir -p "$sdk/package/luci-app-singbox-lite" "$repo/dist/payload"
cp -R "$repo/luci-app-singbox-lite/." "$sdk/package/luci-app-singbox-lite/"
core_apk=${CORE_APK:-$repo/dist/sing-box_1.14.9_openwrt_aarch64_generic.apk}
if [ ! -f "$core_apk" ]; then
 curl --fail --location --proto '=https' --output "$core_apk" \
  https://github.com/SagerNet/sing-box/releases/download/v1.14.9/sing-box_1.14.9_openwrt_aarch64_generic.apk
fi
printf '%s  %s\n' e182a979ab0ba7b177632f29c020be01a2465bac7dc2486163c199c8b5d3ddbb "$core_apk" | sha256sum -c -
make -C "$sdk" defconfig
make -C "$sdk" package/luci-app-singbox-lite/clean
make -C "$sdk" package/luci-app-singbox-lite/compile V=s
apk_file=$(find "$sdk/bin/packages" -type f -name 'luci-app-singbox-lite-0.1.0-r5.apk' -print -quit)
[ -n "$apk_file" ] || { echo 'SDK did not produce the LuCI APK' >&2; exit 1; }
rm -f "$repo/dist/payload/luci-app-singbox-lite-0.1.0-r1.apk" "$repo/dist/payload/luci-app-singbox-lite-0.1.0-r2.apk" "$repo/dist/payload/luci-app-singbox-lite-0.1.0-r3.apk" "$repo/dist/payload/luci-app-singbox-lite-0.1.0-r4.apk" "$repo/dist/payload/singbox-lite-core-1.14.9-r1.apk"
cp "$apk_file" "$repo/dist/payload/"
cp "$core_apk" "$repo/dist/payload/"
cp "$repo/packaging/install.sh" "$repo/dist/payload/install.sh"
chmod 755 "$repo/dist/payload/install.sh"
"$repo/tools/makeself/makeself.sh" --nox11 --gzip --sha256 \
 "$repo/dist/payload" "$repo/dist/singbox-lite-v0.1.0-arm64.run" \
 'Sing-box Lite Installer' ./install.sh
sh "$repo/dist/singbox-lite-v0.1.0-arm64.run" --check
(cd "$repo/dist" && sha256sum singbox-lite-v0.1.0-arm64.run > singbox-lite-v0.1.0-arm64.run.sha256)

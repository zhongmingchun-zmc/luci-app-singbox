#!/bin/sh
# Build a package with a prepared OpenWrt 25.12.6 SDK.
set -eu
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
: "${SDK_DIR:?Set SDK_DIR to the verified OpenWrt 25.12.6 SDK directory}"
[ -f "$SDK_DIR/rules.mk" ] || { echo 'Invalid SDK_DIR' >&2; exit 1; }
sdk=$(CDPATH='' cd -- "$SDK_DIR" && pwd)
[ -x "$repo/tools/makeself/makeself.sh" ] || { echo 'Install megastep/makeself release-2.5.0 in tools/makeself' >&2; exit 1; }
pkg_version=$(sed -n 's/^PKG_VERSION:=//p' "$repo/luci-app-singbox/Makefile")
pkg_release=$(sed -n 's/^PKG_RELEASE:=//p' "$repo/luci-app-singbox/Makefile")
[ -n "$pkg_version" ] && [ -n "$pkg_release" ] || { echo 'Invalid package version in Makefile' >&2; exit 1; }
run_name="luci-app-singbox-v${pkg_version}-r${pkg_release}-arm64.run"
apk_name="luci-app-singbox-${pkg_version}-r${pkg_release}.apk"
mkdir -p "$sdk/package/luci-app-singbox" "$repo/dist/payload"
cp -R "$repo/luci-app-singbox/." "$sdk/package/luci-app-singbox/"
core_tar=${CORE_TAR:-$repo/dist/sing-box-1.14.10-linux-arm64-musl.tar.gz}
if [ ! -f "$core_tar" ]; then
 curl --fail --location --proto '=https' --output "$core_tar" \
  https://github.com/SagerNet/sing-box/releases/download/v1.14.10/sing-box-1.14.10-linux-arm64-musl.tar.gz
fi
printf '%s  %s\n' a7d6e6d3a77e572735994a3dda96a48f60b454463d2b03a6fa65bf783e3726a1 "$core_tar" | sha256sum -c -
tar -tzf "$core_tar" | grep -qx 'sing-box-1.14.10-linux-arm64-musl/sing-box' || { echo 'Invalid sing-box core archive' >&2; exit 1; }
make -C "$sdk" defconfig
make -C "$sdk" package/luci-app-singbox/clean
make -C "$sdk" package/luci-app-singbox/compile V=s
apk_file=$(find "$sdk/bin/packages" -type f -name "$apk_name" -print -quit)
[ -n "$apk_file" ] || { echo 'SDK did not produce the LuCI APK' >&2; exit 1; }
find "$repo/dist/payload" -maxdepth 1 -type f \( -name 'luci-app-singbox*.apk' -o -name 'sing-box_*_openwrt_*.apk' -o -name 'sing-box-*-linux-arm64-musl.tar.gz' \) -delete
cp "$apk_file" "$repo/dist/payload/"
cp "$core_tar" "$repo/dist/payload/"
cp "$repo/packaging/install.sh" "$repo/dist/payload/install.sh"
chmod 755 "$repo/dist/payload/install.sh"
"$repo/tools/makeself/makeself.sh" --nox11 --gzip --sha256 \
 "$repo/dist/payload" "$repo/dist/$run_name" \
 'SingBox Installer' ./install.sh
sh "$repo/dist/$run_name" --check
(cd "$repo/dist" && sha256sum "$run_name" > "$run_name.sha256")

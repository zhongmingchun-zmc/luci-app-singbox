# SingBox (MVP v0.1.0)

适用于已确认的 FriendlyElec NanoPi R3S LTS、iStoreOS 25.12.6（修订 `2026112721`，`rockchip/armv8`，包架构 `aarch64_generic`）的 LuCI 管理插件。单个 `.run` 包含 LuCI 插件 APK 和官方 sing-box 1.14.10 OpenWrt APK；不内置面板或代理配置。插件保存完整 JSON 原始文件，并用本机 `sing-box check` 校验，不改写配置内容。

**状态：旧版插件已在 R3S 通过 iStore 安装；用户确认在 TUN 配置加入 `auto_redirect: true` 后，直连和代理均可访问。新版页面、订阅下载、核心 APK 集成及其余真机场景仍待验收。** 当前构建使用 OpenWrt 25.12.6 `rockchip/armv8` 官方 SDK；在完成 A01–A18 的真机项目后，才能将 `.run` 标记为正式可用。

## 安装前提

- 目标设备输出已锁定：`aarch64`、iStoreOS `25.12.6` / `2026112721`、`aarch64_generic`、`friendlyarm,nanopi-r3s-lts`、`/usr/bin/apk`。
- `.run` 内嵌[官方 v1.14.10 发布的 OpenWrt aarch64_generic APK](https://github.com/SagerNet/sing-box/releases/tag/v1.14.10)，SHA-256 为 `39d1cfac5cea20e6d7fb33117c3be831a9f714a14881abb1c032e15c54cb1f54`；构建和安装时均校验该哈希。它安装 `/usr/bin/sing-box`，并按官方包内容安装其原生默认 UCI 配置、JSON 和 init 脚本；本插件不编辑这些文件，也不启动原生服务。
- 可用的软件源需提供 `luci-base`、`rpcd`、`jsonfilter`、`curl`、`ca-bundle`，以及官方核心 APK 声明的 `firewall4`、`kmod-inet-diag`、`kmod-nft-queue`、`kmod-tun`。安装脚本不会跳过依赖验证。
- 含 TUN 的配置还需要固件提供相应内核模块、权限和网络环境。插件不自动设置防火墙、DNS、路由或 TUN。
- R3S 上使用 `auto_route` 的用户配置已通过加入 `auto_redirect: true` 恢复直连和代理访问；这是用户 JSON 中的设置，插件不会自动注入。
- 订阅必须返回完整、可独立运行的 sing-box JSON；不支持 Clash YAML、Base64 节点列表、节点 URI 或订阅转换。相对资源路径以 `/etc/singbox` 为工作目录。首次下载和故障时，请确保路由器自身仍有可用的 HTTP 或 HTTPS 网络路径。

若设备原来运行 MoMo、OpenClash 或其他 sing-box 服务，请先由用户自行停止旧服务并检查规则清理，再启动本插件。插件检测到其他代理进程时会拒绝启动，不会停止其他服务。

## 构建

在 Linux x86_64 构建机上准备已核对 SHA-256 的 [OpenWrt 25.12.6 rockchip/armv8 SDK](https://downloads.openwrt.org/releases/25.12.6/targets/rockchip/armv8/)；SDK 文件哈希固定为 `2a45cbfa7e6cce588d006039205afba03bd242e90d2df4dc442920716a642ce0`。将 [megastep/makeself](https://github.com/megastep/makeself/tree/release-2.5.0) `release-2.5.0`（commit `09488c50c6bdc40aec8e3a9b23a539c5054a634c`）放在 `tools/makeself`。

```sh
./tests/run.sh
SDK_DIR=/path/to/openwrt-sdk-25.12.6-rockchip-armv8 ./scripts/build-run.sh
```

构建脚本默认下载并校验官方核心 APK；也可用 `CORE_APK=/path/to/sing-box_1.14.10_openwrt_aarch64_generic.apk` 指定已下载的相同文件。生成 `dist/luci-app-singbox-v0.1.0-arm64.run`、同名 `.sha256`，以及 `dist/payload/` 下的两个 APK。GitHub Actions 执行相同构建与 `.run --check`。目标 iStoreOS 25.12.6 使用 apk，因此不生成 IPK。

推送 `v*` 标签会自动构建、校验并创建 GitHub Release，同时上传 `.run` 和 `.sha256`：

```sh
git tag v0.1.0-r15
git push origin v0.1.0-r15
```

## 安装与使用

先对照发布的 `.sha256` 校验 `.run`。在 iStore 软件商店 → 手动安装上传 `.run`，或通过 SSH 执行：

```sh
sh /tmp/luci-app-singbox-v0.1.0-arm64.run
```

若设备上已有旧版服务和配置（`singbox-lite`），新版 `.run` 会复制其配置、备份、UCI 设置，记录运行与自启状态，安装新版后清理旧路径；已安装的旧版包会在安装前卸载。迁移会短暂停止服务。旧版自定义多时段设置无法无损转换为单条 Cron 表达式时，自动更新会暂停。迁移待 R3S 真机验收。

无论首次安装还是升级安装，安装过程都会停止现有 SingBox 服务；安装完成后内核保持未运行状态，需要手动启动或等待下次开机的延迟自启。核心升级后的配置兼容性与网络连通性待 R3S 真机验收。

随后打开 **服务 → SingBox**。运行状态固定显示，下方为“首页”“配置管理”“开机自启”“日志”标签。首页选择运行配置，并设置定时更新及五段 Cron 表达式；任务只处理当前选中的订阅型配置，下载校验后重启正在运行的内核，失败时保留或回滚旧配置。配置管理页用弹窗新增链接或本地 JSON，列表支持查看、编辑、更新、删除。查看原样显示配置文件文本内容；编辑仅修改名称与订阅 URL，不改动本地 JSON 文件。新增与更新订阅时仍执行 `sing-box check`，运行中更新会重启并在失败时回滚。订阅 URL 与配置内容仅对有权限的管理员开放。修改启动配置、定时更新、Cron、开机自启或启动延迟后，右上角会实时显示未保存的配置数量；右下角 LuCI 保存按钮一次性保存全部变更项，运行中切换启动配置会重启内核，失败时回滚并保留未保存状态。开机自启默认启用，启动延迟默认 10 秒；涉及增删改的操作期间页面全局锁定，防止重复点击。日志页分客户端和内核两个子标签，各自独立设置日志级别（默认 `info`），支持跳转顶部/底部及清空；内核日志级别写入当前托管配置的 `log.level`，订阅再次更新时可能被覆盖。每份日志只展示最近 500 行。插件通过 `rpcd reload` 加载新方法，避免升级时主动重启 `rpcd`；安装器跳过已安装的相同版本 APK。若官方 API 只监听 `127.0.0.1`，LAN 浏览器无法直连面板。

运行状态来自本插件的 procd 实例 PID；“运行中”只表示进程存活，不表示代理已连通。客户端日志记录内核启动、停止、重启、订阅下载、配置校验和导入结果等关键节点；订阅下载成功日志会包含配置名称和完整订阅 URL。日志可能包含敏感信息，请仅授予可信管理员访问。插件不会把节点密码或配置内容写入客户端日志。配置文件和 UCI 元数据限 root 读取。

## 数据、卸载与恢复

- 原始配置：`/etc/singbox/configs/<id>.json`。
- 最近一份有效备份：`/etc/singbox/backups/<id>.json`。
- 订阅元数据及设置：`/etc/config/singbox`。
- 临时上传、锁、运行状态及两类日志：`/var/run/singbox`（重启后清空）。
- 卸载插件：`apk del luci-app-singbox`。包卸载钩子停止本插件服务、取消自启和定时任务；保留用户配置、备份和由官方 APK 安装的独立核心。若也要卸载核心，另执行 `apk del sing-box`。

若更新失败且自动恢复也失败，先在页面停止服务，检查 `/etc/singbox/backups/` 的最近有效文件及用户 JSON 依赖，再手动恢复所需配置并重新启动。不要把包含凭据的文件发到公开 issue。需要彻底删除用户数据时，卸载后由管理员手动删除 `/etc/singbox` 和 `/etc/config/singbox`；这不会删除独立核心。

## 验收状态

`./tests/run.sh` 覆盖 Shell/JS/ACL 静态检查、原始字节保存、无效配置拒绝、运行中更新回滚、停止态更新、cron 幂等、客户端关键日志与参数校验。GitHub Actions 检查 APK 构建、Makeself 完整性与 SHA-256。

**待 R3S 真机验收：** 新版 `.run` 安装与 LuCI 菜单、真实 `sing-box check` 与上传、HTTPS/TLS 错误处理、procd PID 与并发、其他管理器冲突、开机延迟取消、TUN 停止后网络恢复、重装升级卸载。A16 已有直连和代理访问成功的用户反馈，管理页、DNS 与停止后的恢复仍需分别记录。验收记录应按 `MVP.md` 的 A01–A18 逐项填写；未验证的项目不得视为通过。

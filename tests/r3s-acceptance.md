# R3S 真机验收记录

设备：FriendlyElec NanoPi R3S LTS，iStoreOS 25.12.6 / 2026112721，`rockchip/armv8`，`aarch64_generic`，apk。测试日期：2026-12-18。

| 场景 | 当前结果 | 证据与后续 |
| --- | --- | --- |
| A01 iStore 手动安装 | 部分通过 | 用户提供的 iStore 日志显示 `.run` SHA-256/MD5 完整性校验通过、`luci-app-singbox-lite 0.1.0-r1` 安装成功。上传文件 31413 字节，MD5 `32e6695fdb20083391bb5ede96c7846a` 与本地构建产物一致。LuCI 菜单是否出现仍待确认。 |
| A02 核心缺失 | 部分通过 | 安装日志明确提示未安装官方 sing-box 核心。LuCI 页面能否打开，以及导入/更新/启动按钮是否禁用仍待确认。 |
| A03–A18 | 待真机验收 | 核心尚未安装；按 `MVP.md` 场景逐项验证。 |

上述日志对应最初只包含 LuCI 插件的 `.run`。按用户要求改为内嵌官方 `sing-box_1.14.9_openwrt_aarch64_generic.apk` 后，新 `.run` 的 SHA-256 为 `1c9e6220f92ef8e9aaf26e49593898e656445fd403ef1c0e024cea37f523ae33`。新包的安装、依赖解析、核心版本和 LuCI 行为仍需重新验收。

用户已确认，旧版安装官方核心后可启动；用户 JSON 的 TUN 入站加入 `auto_redirect: true` 后，直连和代理均可访问。本次将插件运行时目录、UCI、LuCI 路由、RPC 对象和服务名统一改为 `singbox`。新 `.run` 的 SHA-256 为 `cd6713e4b6ad1257a8e36d944a0478c942936bd71a2e54644f0649b1f5dbed9d`，离线完整性校验通过。新版迁移、安装、LuCI 菜单和运行仍待 R3S 真机验收；上述旧包记录只用于追溯，不代表新版通过。

不得将部分通过视为完整验收通过。

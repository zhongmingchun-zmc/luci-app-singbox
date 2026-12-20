# SingBox for OpenWrt

适用于 OpenWrt 25.12.x AArch64 设备的 **sing-box LuCI 管理插件**，统一管理 sing-box 内核、订阅配置、定时更新与运行日志。

> **面向进阶玩家**：需要熟悉 sing-box JSON、订阅、TUN、DNS 与路由配置。**不适合新手小白。**

> 不限定设备型号或目标平台，只要运行 OpenWrt 25.12.x 且 CPU 为 AArch64 / arm64 即可；不支持 32 位 ARM。

[下载最新版本](https://github.com/zhongmingchun-zmc/luci-app-singbox/releases/latest)

## 界面预览

**首页**
![首页](img/img.png)

**配置管理**
![配置管理](img/img_1.png)

## 适用环境

| 项目 | 要求 |
| --- | --- |
| 系统 | OpenWrt 25.12.x / iStoreOS 25.12.x |
| 架构 | AArch64 / arm64（`aarch64_generic`、`aarch64_cortex-a53/a72/a76` 等） |
| 包管理器 | `apk` |
| 内核 | 官方 sing-box 1.14.10 |
| 运行依赖 | `ca-bundle`、`firewall4`、`kmod-inet-diag`、`kmod-nft-queue`、`kmod-tun` |
| 配置格式 | 完整、可独立运行的 sing-box JSON |

> 不支持 Clash YAML、Base64 节点列表、节点 URI 或订阅转换。

## 功能

- **内核控制**：启动、停止、重启，显示运行状态、当前配置与 PID。
- **配置管理**：新增链接或本地文件，支持查看、编辑、更新、删除；手动更新仅校验并覆盖配置文件，不重启内核。
- **定时更新**：仅链接类型配置可启用；按 Cron 表达式定时更新并重启运行中的内核，失败保留或回滚旧配置。
- **配置校验**：下载、导入后执行 `sing-box check`，失败保留或回滚旧配置。
- **面板入口**：一键打开官方 Dashboard 和 Clash Dashboard。
- **运行日志**：客户端与内核日志分离，级别选择仅过滤显示，不修改内核配置；支持跳转和清空。
- **开机自启**：支持启用开机自启及延迟启动。
- **变更管理**：右上角实时显示未保存配置数量，一次性保存全部修改。
- **节点评分**：默认关闭，可在页面总开关开启；按 `server` 去重对全部节点异步测速（连测 3 次取中位数），记录协议类型、可用率、当前/平均延迟与曲线；支持 1–30 天统计、定时测速、1–4 并发线程、内核失效节点置灰与清理（需启用 Clash API）。

## 特色

- **一体化安装包**：单个 `.run` 包含 LuCI 插件和官方 sing-box arm64 静态内核，不依赖目标机的 apk 包架构，不内置面板或代理配置。
- **不改写配置**：原样保存用户 JSON，不在插件内转换或注入节点规则。
- **失败可回滚**：运行中更新或切换配置失败时恢复旧配置并重启旧服务。
- **原生 LuCI 体验**：接入 UCI、未保存变更指示、统一保存与放弃更改。
- **安全优先**：敏感配置文件仅 root 可读，日志不记录节点密码或配置内容。

## 安装

从 Releases 下载 `.run` 和同名 `.sha256`，通过 SSH 执行：

```sh
sha256sum -c luci-app-singbox-v0.1.0-r36-arm64.run.sha256
sh luci-app-singbox-v0.1.0-r36-arm64.run
```

安装完成后进入 **服务 → SingBox**。

> 安装器会自动检查并安装缺失的运行依赖；设备需有至少 120 MiB 可用 `/overlay` 空间，且软件源可提供对应内核模块（缺失时可能需要联网安装）。

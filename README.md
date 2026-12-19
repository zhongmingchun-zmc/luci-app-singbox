# SingBox for iStoreOS

FriendlyElec NanoPi R3S LTS 上的 **sing-box LuCI 管理插件**，在 iStoreOS 中统一管理 sing-box 内核、订阅配置、定时更新与运行日志。

> **面向进阶玩家**：需要熟悉 sing-box JSON、订阅、TUN、DNS 与路由配置。**不适合新手小白。**

[下载最新版本](https://github.com/zhongmingchun-zmc/luci-app-singbox/releases/latest)

## 界面预览

**首页**
![首页](img/img.png)

**配置管理**
![配置管理](img/img_1.png)

**官方面板**
![官方面板](img/img_2.png)

## 适用环境

| 项目 | 要求 |
| --- | --- |
| 设备 | FriendlyElec NanoPi R3S LTS |
| 系统 | iStoreOS 25.12.6（`2026112721`） |
| 目标平台 | `rockchip/armv8` |
| 包架构 | `aarch64_generic` |
| 内核 | sing-box 1.14.10（安装包自带） |
| 配置格式 | 完整、可独立运行的 sing-box JSON |

> 不支持 Clash YAML、Base64 节点列表、节点 URI 或订阅转换。

## 功能

- **内核控制**：启动、停止、重启，显示运行状态、当前配置与 PID。
- **配置管理**：新增订阅链接或本地 JSON，支持查看、编辑、更新、删除。
- **订阅更新**：按 Cron 表达式定时更新当前订阅。
- **配置校验**：下载、导入后执行 `sing-box check`，失败保留或回滚旧配置。
- **面板入口**：一键打开官方 Dashboard 和 Clash Dashboard。
- **运行日志**：客户端与内核日志分离，支持级别过滤、跳转和清空。
- **开机自启**：支持启用开机自启及延迟启动。
- **变更管理**：右上角实时显示未保存配置数量，一次性保存全部修改。

## 特色

- **一体化安装包**：单个 `.run` 包含 LuCI 插件和官方 sing-box 内核 APK，不内置面板或代理配置。
- **不改写配置**：原样保存用户 JSON，不在插件内转换或注入节点规则。
- **失败可回滚**：运行中更新或切换配置失败时恢复旧配置并重启旧服务。
- **原生 LuCI 体验**：接入 UCI、未保存变更指示、统一保存与放弃更改。
- **安全优先**：敏感配置文件仅 root 可读，日志不记录节点密码或配置内容。

## 安装

从 Releases 下载 `.run` 和同名 `.sha256`，在 iStore 软件商店选择手动安装，或通过 SSH 执行：

```sh
sha256sum -c luci-app-singbox-v0.1.0-arm64.run.sha256
sh luci-app-singbox-v0.1.0-arm64.run
```

安装完成后进入 **服务 → SingBox**。

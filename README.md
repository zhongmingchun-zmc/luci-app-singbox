# SingBox for OpenWrt

适用于 OpenWrt 25.12.x AArch64 的 **sing-box LuCI 管理插件**，内核、订阅、定时更新与日志一屏掌控。

> 面向进阶玩家：需熟悉 sing-box JSON、订阅、TUN、DNS 与路由配置。

[下载最新版本](https://github.com/zhongmingchun-zmc/luci-app-singbox/releases/latest)

## 界面预览

**配置管理**
![配置管理](img/img_4.png)

**系统直连**
![系统直连](img/img_3.png)

**官方面板**
![官方面板](img/img_2.png)

## 功能

| 功能 | 说明 |
| --- | --- |
| 内核控制 | 启停重启，状态一览 |
| 配置管理 | 链接订阅与本地导入 |
| 定时更新 | 定时更新并重启 |
| 配置校验 | 失败自动回滚 |
| 面板入口 | 一键打开面板 |
| 运行日志 | 客户端内核分离 |
| 开机自启 | 支持延迟启动 |
| 变更管理 | 未保存项统一保存 |
| 节点评分 | 异步测速与曲线 |
| 最佳节点 | 每轮自动选前三 |
| 系统直连 | 直连连接实时观测 |

## 特色

- **一体化安装包**：插件与内核合一
- **不改写配置**：原样保存 JSON
- **失败可回滚**：更新失败自动恢复
- **原生 LuCI**：接入 UCI 与变更指示
- **安全优先**：敏感文件权限收紧

## 环境要求

| 项目 | 要求 |
| --- | --- |
| 系统 | OpenWrt / iStoreOS 25.12.x |
| 架构 | AArch64 / arm64 |
| 包管理器 | `apk` |
| 内核 | 官方 sing-box 1.14.10 |
| 依赖 | `conntrack`、`tcpdump`、`firewall4`、`kmod-tun` 等 |
| 配置 | 完整可运行的 sing-box JSON |

> 不支持 32 位 ARM、Clash YAML、Base64 节点列表、节点 URI 与订阅转换。

## 安装

从 Releases 下载 `.run` 与同名 `.sha256`，通过 SSH 执行：

```sh
sha256sum -c luci-app-singbox-v0.1.0-r73-arm64.run.sha256
sh luci-app-singbox-v0.1.0-r73-arm64.run
```

安装完成后进入 **服务 → SingBox**。

> 安装器会自动补齐缺失依赖；设备需预留 120 MiB `/overlay` 空间，且软件源可提供对应内核模块。

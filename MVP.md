# Sing-box Lite — MVP 开发需求文档

> 版本：v0.1.0（MVP）｜目标平台：友善 NanoPi R3S / iStoreOS 25.12.x / ARM64（aarch64）
>
> 项目暂定名：`luci-app-singbox-lite`；最终发布物：`singbox-lite-v0.1.0-arm64.run`

## 1. 项目目标

开发一个极轻量的 iStoreOS LuCI 插件，用于管理官方 sing-box 裸核心及完整 JSON 配置文件。用户自行维护 sing-box 的 DNS、TUN、Fake-IP、路由、出站及 Clash API 等配置；插件只负责获取配置、选择配置、启停核心、定时更新、开机启动和面板跳转。

**核心原则：不生成、不转换、不修改 sing-box 配置；不实现代理逻辑；不新增常驻管理进程。**

最终用户可以在 iStore 软件商店的手动安装入口上传一个 `.run` 文件，完成插件安装，无须手动复制 LuCI 文件。也支持 SSH 执行安装包。

## 2. 目标环境与约束

| 项目 | MVP 要求                                           |
| --- |--------------------------------------------------|
| 设备 | FriendlyELEC NanoPi R3S（RK3566）                  |
| CPU 架构 | ARM64 / aarch64，不绑定具体 Cortex 型号                  |
| 系统 | iStoreOS 25.12.x，基于 OpenWrt，使用现代 JavaScript LuCI |
| 代理核心 | 官方 sing-box 1.14.9；独立安装，默认路径 `/usr/bin/sing-box` |
| 内部安装包 | 首选 apk 格式, 适配 iStoreOS 25.12.x                                   |
| 对外安装包 | Makeself 生成的单个 `.run` 文件                         |
| 界面语言 | 简体中文                                             |

首个版本以 R3S 真机为验收对象，不承诺所有 ARM64 固件均兼容。开发前获取以下输出，锁定实际固件、包架构及 LuCI API；不根据 `aarch64` 猜测 apk 架构名。

```sh
uname -m
cat /etc/openwrt_release
ubus call system board
command -v apk
command -v sing-box
sing-box version
```

## 3. 功能范围（全部 P0）

| ID | 功能 | 需求与验收条件 |
| --- | --- | --- |
| F01 | 获取配置 | 支持 HTTPS 完整 sing-box JSON 订阅下载，以及本地 `.json` 文件上传；保存前执行核心校验，失败不覆盖已有文件。 |
| F02 | 选择配置 | 列出已保存的配置，单选启动配置；保存选择不自动启动已停止的核心；切换运行中的配置须经明确确认后重启，失败恢复原选择和运行配置。 |
| F03 | 定时更新 | 对选中的订阅型配置执行 cron 定时更新；允许启用/关闭、设置每日时分（支持多个时间）；默认关闭，建议时间 09:00、19:00。 |
| F04 | 运行管理 | 启动、停止、重启；展示本插件管理的进程状态、核心版本和错误提示。 |
| F05 | 打开面板 | 用户设置完整 HTTP/HTTPS 面板 URL，点击后浏览器新标签页打开，不代理请求、不集成面板。 |
| F06 | 开机启动 | 支持 enable/disable，启动延迟 0–300 秒（默认 10 秒），仅开机生效；手动启停不受该延迟影响。 |

必要辅助能力：配置命名、删除未被选用/运行的配置、显示最近更新结果、核心与配置可用性检查。这些不是额外的代理管理模块。

### 3.1 配置导入与订阅

- 订阅必须返回完整、可独立运行的 sing-box JSON，不接受 Clash YAML、Base64 节点列表、单个节点 URI；不内置转换器。
- 下载和导入时要求指定唯一名称（内部 ID 使用限定 ASCII 字符集，如 `[a-zA-Z0-9_-]`，展示名称可为中文）。同名时明确询问是否替换，不隐式覆盖。
- 以原始文件内容保存，不重排、格式化或注入任何字段。下载文件原样校验后落盘。
- 一个配置可绑定一个订阅 URL，手动导入的配置不参与定时更新；允许手动更新任意订阅型配置。
- 校验以已安装核心 `sing-box check -c <file>` 为准，同时检查顶层为 JSON 对象；远程规则集、外部文件、工作目录等依赖必须由用户提供。校验成功不代表网络一定可用。
- 核心缺失时禁用导入、更新和启动，提示先安装兼容的官方核心；不将未校验内容标为可运行配置。
- 下载超时、非 2xx、内容超限、校验失败时保留原配置，并展示脱敏错误。默认限制单份配置 10 MiB，连接超时 10 秒，总下载超时 60 秒；可在开发时调整为合理常量。

### 3.2 配置选择与运行状态

- 区分“已选择配置”和“实际运行配置”；页面同时显示，避免把保存选择误认为已生效。
- 使用 procd 管理唯一服务实例 `singbox-lite`，从 ubus service list 判断该实例的 PID 与运行状态，不用 `pidof sing-box` 判断，不用 `killall sing-box` 停止。
- 状态至少包含：未安装核心、未配置、已停止、启动延迟中、运行中、操作失败（错误可独立展示）。运行中只表示进程存活，并不代表代理连通。
- 启动前再次校验选中配置，检查可执行文件和运行所需环境。遇到其他管理器（MoMo、OpenClash、系统自带 sing-box 服务）运行时拒绝启动并提示用户处理；不得自动停止其他服务或清除其规则。
- 停止须取消本插件待执行的延迟启动，停止其 procd 实例；不影响其他进程。重复启动/停止应幂等。
- 状态轮询建议每 3 秒一次，离开页面后停止轮询。日志仅显示最近操作摘要及系统日志入口，不开发实时日志平台。

### 3.3 更新与回滚策略

定时更新只更新当前选中的订阅型配置。其他配置可手动更新。已停止核心不因下载或定时任务自动启动；更新未运行配置也不重启核心。

更新正在运行的配置时，按以下流程处理：

1. 获取互斥锁，记录当前选择、运行状态与旧配置；与手动启停及切换操作串行，避免竞争。
2. 使用临时文件下载，校验 HTTPS 证书，不使用 `curl -k`；设置超时和大小上限，限制协议与重定向；不将完整订阅 URL 写入日志。
3. 校验 JSON 和 `sing-box check`；若内容哈希未变化，记录“无更新”，不重启。
4. 备份最近一份有效配置；在目标配置所在文件系统内使用原子 `rename`/`mv` 替换。
5. 若原服务运行且使用该配置，执行受控重启，短时间检查 procd 实例持续存活；如果重启失败，恢复旧文件、旧选择并尝试恢复旧服务。
6. 记录结果与时间；失败回滚后仍明确标记更新失败，不能将回滚成功报告为更新成功。如果旧服务也无法恢复，展示高优先级错误，保留备份，停止无限重试。

文件替换、选择切换、启停和定时任务共用互斥机制；内部嵌套调用避免重复持锁死锁。进程存活检查不等于功能健康检查；MVP 不实现独立探测、故障转移或无缝切换。首次订阅下载及代理故障时必须具备获取订阅的网络路径；插件不自动修改 DNS、代理路由或防火墙来绕过问题。

### 3.4 开机自启与延迟

- 使用 `/etc/init.d/singbox-lite enable|disable` 管理真实开机状态；UCI 与 init.d 状态保持一致，以实际启用状态为准。
- 只在 `boot()` 路径安排延迟启动，不在通用 `start_service()` 中无条件 `sleep`。
- 延迟期间不阻塞整机启动；实现可取消的短生命周期延迟任务，手动停止或关闭自启可取消待启动任务；不得留下会在停止后重新启动核心的孤儿任务。
- 默认安装后不自启、不启动代理；用户明确选择配置并启动或启用自启。
- 可使用 procd 的有限崩溃重启策略，避免错误配置导致无限重启；运行状态必须如实显示。

### 3.5 控制面板

前端读取用户保存的面板 URL，验证仅允许 `http:` / `https:`，通过新标签页打开（`noopener,noreferrer`）。例如 `http://192.168.1.1:9090/ui/`。

插件不部署 Yacd、MetaCubeXD，不自动修改 Clash API，不通过 iframe 或反向代理嵌入面板。用户负责在 sing-box JSON 中配置 API、静态面板及访问密钥，并限制 API 仅供可信局域网使用。未设置 URL 时禁用按钮或提示配置。

## 4. LuCI 页面设计

菜单：`服务 → Sing-box Lite`（单页，不设多级子菜单）。使用原生 LuCI 表单、按钮、通知组件；兼容 iStoreOS 默认主题和手机浏览器。页面示意：

```text
Sing-box Lite
--------------------------------------------------
核心状态：运行中       核心版本：x.y.z
实际运行配置：home.json
[启动] [停止] [重启] [打开面板]

配置文件
启动配置： [home.json              v]
[下载订阅] [导入文件] [更新所选订阅] [删除未使用配置]
订阅名称 / 类型 / 最近更新时间 / 更新结果

自动更新
[ ] 启用定时更新       每日：[09:00,19:00]
最近更新：--           更新结果：--

启动设置
[ ] 开机自启           延迟：[10] 秒
面板地址：[http://本机IP:9090/ui/       ]

[保存并应用]
--------------------------------------------------
```

下载订阅、导入文件使用弹窗或原生上传控件；操作时禁用相关按钮，显示成功/失败；切换、重启或删除等可能影响网络的操作需确认。设置保存不自动重启核心，除非用户明确应用新的运行配置。页面刷新后应恢复持久化设置及真实运行状态。

## 5. 技术架构

| 模块 | 技术选择 |
| --- | --- |
| 前端 | ES JavaScript + LuCI 原生 `view`、`form`、`ui`、`uci`、`rpc`、`fs`、`poll` API（以目标版本为准） |
| 系统桥接 | OpenWrt 已有 rpcd / ubus + 最小权限 ACL；必要时使用小型受限 RPC 方法，不新增 HTTP 后端 |
| 系统脚本 | POSIX Shell / BusyBox ash |
| JSON 处理 | OpenWrt 原生工具（如 jsonfilter/jshn），仅用于元数据及检查，不重写用户配置 |
| 运行管理 | procd / init.d |
| 配置存储 | UCI + 原始 JSON 文件 |
| 定时任务 | 系统 cron |
| 下载 | curl + CA 证书 |
| 打包 | 匹配目标固件的 OpenWrt SDK + Makeself |
| CI | GitHub Actions（固定依赖版本） |

```text
浏览器 / LuCI JavaScript
         │ rpcd / ubus / 受限 fs.exec
         ▼
  Shell 操作入口 + UCI
     ├── 配置文件管理 / curl / sing-box check
     ├── cron 定时更新
     └── procd / init.d
                │
                ▼
      官方 sing-box 裸核心
                │
       用户原生 JSON 配置
```

无需 Vue、React、TypeScript、Node.js 运行时、Lua 后端、数据库、Java/Go Web 服务或自建守护程序。浏览器不能直接运行系统命令，RPC 和脚本是必要的系统操作层，而非独立后端。优先使用 LuCI 原生 `fs.exec` 等接口，仅授权固定操作入口；若目标版本的文件上传或权限 API 不满足安全要求，可增加最小的 RPC 方法。

## 6. 文件与数据设计

建议项目目录（可因目标 LuCI SDK 调整，不扩大功能范围）：

```text
singbox-lite/
├── MVP.md
├── README.md
├── luci-app-singbox-lite/
│   ├── Makefile
│   ├── htdocs/luci-static/resources/view/singbox-lite/
│   │   └── overview.js
│   └── root/
│       ├── etc/config/singbox-lite
│       ├── etc/init.d/singbox-lite
│       ├── usr/libexec/singbox-lite/
│       │   ├── control.sh
│       │   └── update.sh
│       └── usr/share/
│           ├── luci/menu.d/luci-app-singbox-lite.json
│           └── rpcd/acl.d/luci-app-singbox-lite.json
├── packaging/install.sh
├── scripts/build-run.sh
├── tests/
└── .github/workflows/build.yml
```

设备端持久化布局：

```text
/etc/config/singbox-lite              # UCI 设置及订阅元数据
/etc/singbox-lite/configs/<id>.json   # 原始配置文件
/etc/singbox-lite/backups/<id>.json   # 最近一份有效备份
/var/run/singbox-lite/                # 锁、临时状态、运行配置 ID
/usr/libexec/singbox-lite/            # 插件自己的脚本
/usr/bin/sing-box                    # 独立安装的核心
```

UCI 示例（仅结构示意，无默认订阅）：

```uci
config main 'main'
    option active_config ''
    option auto_update '0'
    list update_time '09:00'
    list update_time '19:00'
    option startup_delay '10'
    option panel_url ''

config profile 'home'
    option name 'Home'
    option source 'subscription'
    option url 'https://example.invalid/config.json'
```

开机启用状态由 init.d 管理，不必再存一份可能不一致的开关。最近更新结果可存于受限状态文件；若要求重启后保留，仅在更新完成时写入持久化元数据，不按轮询频率写闪存。UCI、JSON、备份和含凭据元数据需限制为 root 可读写（文件 0600、目录 0700），除非目标 LuCI 的授权访问设计明确需要其他权限；不得将原始配置放入 Web 静态目录。

### 6.1 Shell 操作契约

建议固定入口 `control.sh <action> [validated-args]`，提供 `status`、`list`、`import`、`download`、`select`、`update`、`start`、`stop`、`restart`、`apply-settings`、`delete`。具体分拆允许调整。

- 标准输出提供机器可读 JSON 或 LuCI 可解析的结果；非零退出码表示失败，stderr 提供脱敏错误。
- 禁止 `eval`、拼接 shell 命令、用户指定任意路径和通用命令执行接口；参数使用严格校验并引用。
- 启动核心示意：`/usr/bin/sing-box run -c /etc/singbox-lite/configs/<id>.json`；实际通过 `procd_set_param command` 按参数传递，不使用 `nohup` 或 `&` 管理核心。为所有 check/run 调用固定一致的工作目录，支持用户约定的相对资源路径。
- 定时任务示例（由插件维护，不允许页面直接输入任意 Shell 或 cron 命令）：

```cron
0 9,19 * * * /usr/libexec/singbox-lite/update.sh scheduled # singbox-lite-managed
```

保存时间时校验 HH:MM，生成对应 cron 条目，只替换本插件有明确标记的条目，保留其他任务，按目标固件机制刷新 cron。禁用后移除本插件条目。定时任务使用路由器本地时区。

## 7. 安全与稳定性要求

- 插件不创建或修改 nftables、iptables、ip rule、DNS、DHCP、TUN 配置；这些由官方核心和用户配置负责。需要 TUN 的配置要求目标环境已有相应内核模块、权限及兼容防火墙组件。
- RPC 仅允许已授权的 LuCI 管理用户访问本插件 UCI 命名空间、固定文件与固定操作；不要开放 `/bin/sh`、`/bin/ash`、任意文件写入或通用执行权限。
- 上传文件放入隔离暂存区，限制大小，拒绝路径穿越、符号链接、任意文件覆盖；仅接受受控配置 ID。下载 URL 默认 HTTPS，禁止 file 等协议及不安全重定向。仅信任管理员明确提供的配置及订阅；订阅文件可改变整台路由器的流量路径，须视为高权限输入。
- 不记录订阅 token、节点密码、API secret；不得向第三方传输配置或采集遥测。授权页面的 URL 输入默认遮盖敏感部分或提供可控显示。
- 不自动修改、卸载或停用 MoMo；迁移时用户先停止它并确认旧规则清理完毕，再启动本插件。
- 更新、选择、启动、安装均应有清晰错误提示；重复操作不产生重复进程、cron 条目或开机任务。确保磁盘/临时空间足够再写入。
- 安装、升级、卸载不重置网络或无条件重启系统；升级保留已有配置和订阅，不静默启动原本停止的核心。若需要停止/恢复本插件实例，保留原运行状态。

## 8. 构建与发布：唯一面向用户的 `.run`

### 8.1 打包决策

采用 **标准 LuCI IPK + install.sh + Makeself**，不直接使用 `cp` 将散装文件覆盖到路由器系统目录。标准包管理负责文件归属、依赖和卸载。仅当真机固件使用 apk 时采用对应原生包；首版无需同时维护两套固件包。

`.run` 默认只包含管理插件，不内置 sing-box 核心、不包含面板资源。安装脚本检测核心是否存在；缺失时仍允许安装 LuCI 管理界面，并明确提示安装官方核心，核心相关操作不可用。此决策使插件可独立升级，不强制安装或替换用户现有核心。若用户以后要求离线完整一键安装，另设发布变体，不纳入本 MVP。

### 8.2 构建流程

1. 选择与 R3S 实际 iStoreOS/OpenWrt 版本匹配的 SDK，构建 `luci-app-singbox-lite` IPK（文本架构 `all`）。
2. 将 IPK、`install.sh` 和必要的版本/依赖元数据放入 `dist/payload/`。
3. 固定 Makeself 发布版本或 commit，使用 gzip 压缩及无 X11 模式，生成 `.run`。
4. 在 Linux CI 中检查安装包结构、Shell 语法、Makefile、LuCI JS 和 ACL；执行 `.run --check`，生成 SHA-256 文件；在目标设备真机测试后才标记正式可用。

```text
dist/
├── payload/
│   ├── install.sh
│   └── luci-app-singbox-lite_0.1.0_all.ipk
├── singbox-lite-v0.1.0-arm64.run
└── singbox-lite-v0.1.0-arm64.run.sha256
```

构建示例（真实文件名以 SDK 输出为准）：

```sh
chmod +x dist/payload/install.sh
./tools/makeself/makeself.sh \
  --nox11 --gzip --sha256 \
  ./dist/payload \
  ./dist/singbox-lite-v0.1.0-arm64.run \
  'Sing-box Lite Installer' ./install.sh
sh ./dist/singbox-lite-v0.1.0-arm64.run --check
sha256sum ./dist/singbox-lite-v0.1.0-arm64.run \
  > ./dist/singbox-lite-v0.1.0-arm64.run.sha256
```

`install.sh` 使用 POSIX Shell，检查 root 权限、aarch64、目标固件/包管理器、依赖、可用空间及包文件；通过 `apk install` 安装明确的本地 IPK（不使用 `--force-depends`、`--force-architecture`）。目标固件若不是已支持版本，应明确报错退出，而非强行安装。包声明实际所需 LuCI/rpcd/curl/CA 等依赖，以已确认的固件包名为准。依赖无法获得时安装失败并提示；单个 `.run` 不代表所有系统依赖都已离线内置。

安装后按目标 LuCI 机制刷新必要的菜单缓存/RPC 权限，确保服务菜单出现；不得为此重启整台路由器。重复安装同版本可安全处理；升级保留配置及用户设置。标准包卸载应停止本插件实例、取消延迟启动、禁用自启、清理本插件 cron；默认保留用户配置和独立核心，README 说明手工清除数据的方式。

### 8.3 用户安装方式

- iStore → 手动安装 → 上传 `singbox-lite-v0.1.0-arm64.run` → 查看安装结果 → 服务 → Sing-box Lite。
- SSH 备选：`sh /tmp/singbox-lite-v0.1.0-arm64.run`。
- README 需说明独立核心的安装前提、TUN 模块等要求、完整配置订阅要求、旧插件迁移、卸载与故障恢复。发布时附带 SHA-256 供校验，不将完整订阅或真实密钥放入仓库。

## 9. MVP 明确不做的功能

- 不提供节点编辑、订阅转换、节点合并或代理组编辑。
- 不提供 DNS、Fake-IP、路由、规则集、防火墙、TProxy 或 TUN 配置界面。
- 不修改用户 JSON，不自动增加任何 inbound/outbound。
- 不做核心自动更新、面板部署、流量统计、独立健康探测、故障切换、复杂日志系统。
- 不做多核心、多实例、云端账户、数据库、独立 Web 服务。
- 不追求同时支持所有 OpenWrt 版本、CPU 架构和包管理器。

## 10. 验收清单（Definition of Done）

| 编号 | 验收场景 | 通过标准 |
| --- | --- | --- |
| A01 | R3S iStore 手动安装 `.run` | 安装成功，LuCI 菜单正常出现，无需重启整机。 |
| A02 | 核心缺失 | 界面可打开，明确提示，不能启动或导入未经校验的配置。 |
| A03 | 上传有效 JSON | 保存成功，文件哈希与上传内容一致。 |
| A04 | 上传错误 JSON、恶意文件名、超限文件 | 拒绝且不覆盖已有配置；无目录穿越。 |
| A05 | 下载完整 HTTPS 订阅 | 保存成功，原始字节保留；订阅 token 不进入日志。 |
| A06 | 下载超时、HTTP 错误、TLS 错误、无效配置 | 保留旧配置及旧运行状态，错误可见。 |
| A07 | 启停、重启、反复点击 | 仅一个本插件管理实例，状态与真实 PID 一致。 |
| A08 | 切换不同配置 | 选中和运行状态正确；启动失败时恢复旧配置及选择。 |
| A09 | 定时更新 | 路由器本地指定时间执行，其他 cron 条目不受影响，关闭后不再执行。 |
| A10 | 运行中更新/无变化/回滚 | 内容变化才重启；失败恢复旧文件；未运行服务不被意外启动。 |
| A11 | 并发手动与自动更新 | 互斥生效，无半写文件或重复进程。 |
| A12 | 面板跳转 | HTTP/HTTPS URL 新标签打开；无效协议被拒绝。 |
| A13 | 开机启动与延迟 | 启用后重启按延迟启动；关闭后不启动；手动启动无延迟。 |
| A14 | 延迟期间停止 | 待启动任务取消，等待超过延迟后仍保持停止。 |
| A15 | 其他代理实例存在 | 提示冲突，不误杀或改写其他服务规则。 |
| A16 | TUN 接管与停止 | 使用用户提供的有效 TUN 配置验证 LAN 代理、路由器管理页、DNS、停止后网络恢复；插件不额外写入网络规则。 |
| A17 | 重装、升级、卸载 | 保留用户配置；卸载清除自有进程、任务和菜单，不删除独立核心。 |
| A18 | 构建与完整性 | CI 可重复构建，`.run --check` 通过，发布 SHA-256，真机安装通过。 |

CI 自动化覆盖可执行的静态检查、参数校验、更新回滚及打包测试；无法在 CI 验证的 iStore 上传、procd、开机延迟和实际网络接管必须在 R3S 真机完成并记录结果。未真机验证不得宣称支持全部 ARM64 设备。

## 11. 开发顺序（供 Codex 执行）

1. 确认 R3S 固件、SDK、包管理器、核心安装路径与 LuCI API；建立最小插件和菜单。
2. 完成 UCI、ACL、配置导入/下载/校验和持久化。
3. 完成 procd 服务、状态显示、选择切换、自启及可取消的开机延迟。
4. 完成 cron、更新互斥、备份回滚、面板跳转。
5. 完成 IPK、Makeself `.run` 构建脚本、GitHub Actions、README 和测试。
6. 在 R3S 验收并修复问题，发布 v0.1.0。

禁止为简化开发而引入常驻自建后端、绕过配置校验或放宽 RPC 权限。优先复用系统能力；仅在必要时增加少量脚本或受限 RPC。

## 12. 参考资料

- [FriendlyELEC NanoPi R3S 官方 Wiki](https://wiki.friendlyelec.com/wiki/index.php/NanoPi_R3S/zh)
- [iStoreOS R3S 固件页面](https://site.istoreos.com/firmware/r3s/)
- [iStoreOS 官方定制固件文档（IPK + Makeself）](https://doc.istoreos.com/zh/guide/istoreos/istoreos_custom.html)
- [Makeself 官方项目](https://github.com/megastep/makeself)
- [OpenWrt LuCI 官方源码及示例](https://github.com/openwrt/luci/tree/master/applications/luci-app-example)
- [OpenWrt procd 官方源码](https://github.com/openwrt/openwrt/blob/master/package/system/procd/files/procd.sh)
- [sing-box 官方配置文档](https://sing-box.sagernet.org/configuration/)

本文件为开发规格，不代表插件已实现或真机安装已通过。R3S 当前固件版本、包管理器及已安装 sing-box 版本仍待现场确认。

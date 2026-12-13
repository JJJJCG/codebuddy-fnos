# CodeBuddy for fnOS

[![GitHub Actions](https://github.com/JJJJCG/codebuddy-fnos/actions/workflows/build.yml/badge.svg)](https://github.com/JJJJCG/codebuddy-fnos/actions/workflows/build.yml)
[![下载 FPK](https://img.shields.io/github/v/release/JJJJCG/codebuddy-fnos?label=FPK)](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)

在飞牛桌面上使用腾讯 CodeBuddy CLI 自带的 Web 工作台。这个社区项目提供原生 FPK、管理页和飞牛统一网关适配，复用飞牛 Node.js 22，无需 Docker。项目由社区独立维护，与腾讯和飞牛官方无隶属关系。

**[下载最新 FPK](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)** · [构建记录](https://github.com/JJJJCG/codebuddy-fnos/actions) · [反馈问题](https://github.com/JJJJCG/codebuddy-fnos/issues)

## 安装前

| 项目 | 要求 |
| --- | --- |
| 系统 | 支持统一网关和未签名手动安装的 fnOS，国内版最低 1.1.3100 |
| 处理器 | Intel / AMD x86_64 或 ARM64，使用同一个 `all.fpk` |
| 运行环境 | 飞牛应用中心的 Node.js v22，包含 npm |
| 网络与存储 | 首次安装 CLI 和切换新版本需要访问 registry.npmjs.org，建议预留至少 2 GB |
| 账号 | 飞牛管理员账号，以及使用 CodeBuddy 所需的腾讯账号或官方支持的认证方式 |

当前版本为**未签名的手动安装体验包**，未上架飞牛商店。系统若要求开发者签名，请勿关闭系统安全校验。GitHub Actions 在两种架构的 Ubuntu 运行器中模拟飞牛网关并拉起真实 CLI，尚未验证飞牛真机安装、腾讯账号登录和实际模型调用。

## 从 0.1.0 升级

在应用中心手动安装新版 FPK，按提示更新现有应用，无需卸载。关闭旧标签页，从飞牛桌面重新打开应用。升级会移除旧管理密码的校验文件，保留 CLI 数据与工作目录。所有飞牛管理员均可直接管理同一个工作台。

## 从飞牛桌面开始

1. 打开 [Releases](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)，下载文件名以 `-all.fpk` 结尾的安装包。`SHA256SUMS` 提供 SHA-256 校验值。
2. 在飞牛「应用中心」选择「手动安装」，导入 FPK，根据提示安装 Node.js v22 依赖。
3. 用局域网内的电脑或手机登录飞牛管理员账号，启动应用并点击桌面上的 **CodeBuddy**。无需单独设置或输入应用密码。管理页会在后台通过 npm 安装 `@tencent-ai/codebuddy-code@2.191.0`。可在「运行记录」查看进度。
4. 显示「运行中」后，点击 **打开工作台**，根据 [腾讯登录指南](https://www.codebuddy.cn/docs/cli/quickstart) 完成账号授权。飞牛登录负责进入管理页，腾讯授权用于调用模型。
5. 默认工作区为 `codebuddy/projects` 共享目录。需要其他项目时，在飞牛应用设置中仅授权所需的目录，重启飞牛应用，然后从管理页选择该目录或输入已有子目录的绝对路径。

工作台在新的浏览器标签页打开。它复用了 [CodeBuddy Web UI](https://www.codebuddy.cn/docs/cli/web-ui)，支持对话、文件浏览与终端，功能取决于上游版本与平台依赖。应用仅为自己的子进程配置 `codebuddy` 命令，不修改系统的全局 npm 或 SSH 用户环境。

## 版本与运行管理

- **启停**。管理页可启停或重启工作台。停止整个飞牛应用会同时关闭管理页和工作台。
- **升级与回退**。点击「检查更新」查询 npm 正式版。可升级至最新版或输入指定的三段版本号。在独立目录安装后，工作台会重启并检查鉴权。若新版本不能启动，应用会尝试恢复上一个版本。回退操作同时关闭自动更新。更换版本或目录前，请先处理未完成的任务。
- **自动更新**。默认关闭。启用后，每连续运行 24 小时检查一次，下载新版并在下次启动飞牛应用时切换。管理器禁用 CLI 自更新以免绕开版本管理。
- **数据**。`TRIM_PKGVAR/home` 保存 CLI 用户目录、登录状态、会话、MCP 与 Skills 配置。`versions` 存放当前、上一版和待启用版本，另有 npm 缓存。更换版本只切换程序，不回退配置或项目文件。卸载前请备份需要保留的数据，不要将凭据提交到仓库。

## 权限范围

管理页使用 `/app/codebuddy/`，工作台使用 `/app/codebuddy/ide/`。管理服务监听应用目录下的 Unix Socket，逐次检查统一网关提供的用户 ID 和管理员标记，不创建独立管理会话。局域网设备可以使用平时访问飞牛的 IP、主机名或域名，无需匹配内部转发地址。CLI 只绑定回环地址的动态端口，每次启动使用随机网关密码。管理器仅转发允许的请求头，避免把 NAS Cookie 传给 CLI。

请确保所有飞牛管理员都可信。所有管理员共享同一个应用用户、腾讯登录和工作台。工作目录选择器只限制启动位置。终端和 AI 工具仍可以访问应用用户有权限访问的其他文件。请使用可信网络与 HTTPS，只授权必要目录，不要在工作台运行来源不明的项目或脚本。

## 常见问题

| 现象 | 处理办法 |
| --- | --- |
| 首次下载失败 | 检查 NAS 的 DNS、npm 官方源连通性、磁盘空间及 Node.js v22，然后点击「安装并启动」 |
| 打开时提示无权限 | 使用管理员登录飞牛，再从桌面图标进入。避免直接访问回环端口 |
| 项目目录未授权 | 检查飞牛文件夹读写授权，重启整个应用后重新选择目录 |
| 新版启动失败 | 从管理页切换回之前的可用版本，保留运行记录用于排查 |
| 能打开管理页但账号未登录 | 前往工作台完成腾讯授权。不要把令牌或带认证参数的链接发到 Issues |

## 云端打包

主分支推送、PR 以及手动触发都会运行 [GitHub Actions](.github/workflows/build.yml)。工作流校验并使用飞牛 `fnpack 1.3.4`，在云端绘制图标、检查脚本并打包。两个架构的任务使用独立临时目录，验证安装与升级回调、启停、局域网地址转发、管理员权限、工作目录切换与官方 API 代理。

发布时将 [manifest](fpk/manifest) 的版本改为 `X.Y.Z`，推送对应的 `vX.Y.Z` 标签。只有打包和两个架构的检查都通过后，工作流才会把 FPK 与 `SHA256SUMS` 附到 GitHub Release。无需本地构建环境。

FPK 只包含本仓库封装代码。腾讯 CLI 由用户设备从 [官方 npm 包](https://www.npmjs.com/package/@tencent-ai/codebuddy-code) 安装，使用时适用腾讯的服务条款。参考 [腾讯安装指南](https://www.codebuddy.cn/docs/cli/installation) 和 [飞牛应用开发文档](https://developer.fnnas.com/docs/)。

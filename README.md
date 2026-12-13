# CodeBuddy for fnOS

[![GitHub Actions](https://github.com/JJJJCG/codebuddy-fnos/actions/workflows/build.yml/badge.svg)](https://github.com/JJJJCG/codebuddy-fnos/actions/workflows/build.yml)
[![下载 FPK](https://img.shields.io/github/v/release/JJJJCG/codebuddy-fnos?label=FPK)](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)

在飞牛桌面上使用腾讯 CodeBuddy 的 Web 工作台，或通过 SSH 执行 `codebuddy` 和 `cbc`。这个社区项目提供原生 FPK、管理页和飞牛统一网关适配，复用飞牛 Node.js 22，无需 Docker。项目由社区独立维护，与腾讯和飞牛官方无隶属关系。

**[下载最新 FPK](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)** · [构建记录](https://github.com/JJJJCG/codebuddy-fnos/actions) · [反馈问题](https://github.com/JJJJCG/codebuddy-fnos/issues)

## 安装前

| 项目 | 要求 |
| --- | --- |
| 系统 | 支持统一网关和未签名手动安装的 fnOS，国内版最低 1.1.3100 |
| 处理器 | Intel / AMD x86_64 或 ARM64，使用同一个 `all.fpk` |
| 运行环境 | 飞牛应用中心的 Node.js v22，已装 v24 也可保留。切换到其他 CLI 版本时需要 npm |
| 网络与存储 | 推荐版本支持离线文件或联网下载，建议预留至少 2 GB，使用腾讯云模型需要联网 |
| 账号 | 飞牛管理员账号，以及使用 CodeBuddy 所需的腾讯账号或官方支持的认证方式 |

当前版本为**未签名的手动安装体验包**，未上架飞牛商店。系统若要求开发者签名，请勿关闭系统安全校验。GitHub Actions 在两种架构的 Ubuntu 运行器中模拟飞牛网关并拉起真实 CLI，尚未验证飞牛真机安装、腾讯账号登录和实际模型调用。

## 安装、升级和绑定

1. 在应用中心安装飞牛 Node.js 22。下载 [最新 FPK](https://github.com/JJJJCG/codebuddy-fnos/releases/latest)，选择「手动安装」。已安装的用户可以直接覆盖升级。安装前可用 `type -a codebuddy cbc` 检查同名命令，安装脚本会拒绝覆盖其他工具的命令。
2. 启动应用。**首次安装和升级都需要绑定**。请用本人非 root 飞牛管理员账号登录 NAS 的 SSH，执行以下命令，不要在命令前加 sudo。

   ```bash
   codebuddy --bind-admin
   ```

   默认项目目录为 `~/CodeBuddy`。如需其他项目，可改用 `codebuddy --bind-admin "/vol1/项目目录"`，替换成已有且本人可读写的路径。使用旧共享目录时请填写实际路径，并确认本人有读写权限。
3. 用同一管理员账号从飞牛桌面打开 CodeBuddy。网关核对 UID 和管理员身份后，开始准备个人 CLI。未绑定时只显示操作说明。首次运行可能需要重新登录腾讯，详见[腾讯登录指南](https://www.codebuddy.cn/docs/cli/quickstart)。
4. 点击 **打开工作台 ↗** 或旁边的 **终端 ↗**。终端为交互式 Bash，可输入 `whoami` 和 `pwd` 核对身份和工作目录。终端本身无需腾讯登录。断开、停用或切换工作台、切换身份会结束会话。断网超过两分钟后会回收会话。

应用或 NAS 重启后，需要本人再次执行绑定命令。指定过项目时请带上原路径。若 SSH 退出后系统回收了该用户后台进程，也需再次绑定。换人时，原管理员先执行 `codebuddy --unbind-admin`，再由新管理员绑定。解除绑定会关闭工作台，保留本人的 FPK 安装和项目。

### 旧版应用账号怎么处理

从 0.3.0 起，CLI、工作台和终端仅用指定管理员的非 root 身份运行。升级时自动移除旧共享 CLI、npm 缓存和下载缓存，保留旧应用账号的私有登录数据和原项目，不复制腾讯令牌。无需手动删除系统用户或更改目录属主。飞牛管理的 `codebuddy` 包账号仍负责统一网关和应用生命周期。卸载前请先关闭旧版 SSH 中运行的任务。

绑定沿用系统已有的 `sudo -u codebuddy` 权限登记本人 UID，SSH 可能提示输入 sudo 密码。应用不改 sudoers，网页不接收系统密码。使用 [fnOS 统一网关](https://developer.fnnas.com/docs/core-concepts/gateway-registration/) 登录时，允许局域网设备使用平时访问飞牛的 IP、主机名或域名。

## SSH 命令行

飞牛通过 `usr-local-linker` 注册 `/usr/local/bin/codebuddy` 和 `/usr/local/bin/cbc`。绑定并从飞牛桌面进入一次，等个人 CLI 就绪后，运行以下命令。

```bash
codebuddy --fnos-info
codebuddy --version
codebuddy
```

`cbc` 是同一个入口的简写。SSH、网页终端和工作台共用本人的 HOME、CLI 版本与配置。运行命令时，位于所选项目内就保留当前位置，否则回到所选目录。与自行用 npm 全局安装相比，FPK 额外提供飞牛统一网关、工作台、网页终端、版本管理和离线安装。两者使用同一上游 CLI，无需另装 npm 版。

## 卸载

请先备份重要文件，退出 SSH 中运行的 CLI。若已绑定管理员，请保持工作台在线，从飞牛应用中心卸载。若提示无法连接管理员，请用原账号再次绑定，然后重试。

| 内容 | 默认卸载 | 勾选「同时永久删除」 |
| --- | --- | --- |
| FPK 程序、命令链接 | 由飞牛移除 | 同左 |
| FPK 安装的 CLI、缓存、设置、日志、绑定、旧应用账号私有数据 | 清理 | 清理 |
| 当前绑定者的 `~/.local/share/codebuddy-fnos/` | 清理应用创建的数据和空目录 | 同左 |
| 共享的 `codebuddy/projects` 及当前管理员绑定过的默认 `~/CodeBuddy` | 保留全部内容 | 永久删除两个默认目录中的内容，包含代码、隐藏文件和离线包 |
| 其他自定义项目、个人 `~/.codebuddy`、单独安装的 npm 版和飞牛 Node.js | 保留 | 保留 |

卸载向导的项目选项默认不勾选。选中后，**默认目录中的子项目也会被删除**。清理不会按管理页保存的工作路径递归删除，不跟随指向其他位置的符号链接。管理员默认目录以新版绑定时记录的目录身份为准。飞牛管理的目录外壳可能由系统保留。

卸载脚本无法访问已解除绑定的其他用户的私有目录。需要清理这类安装时，由该用户在应用卸载前运行 `codebuddy --purge-admin`。此命令移除本人 FPK 运行数据和本人的绑定，保留项目与个人 `~/.codebuddy`。要通过向导连默认项目一起删除，请保持绑定后直接卸载。

## 安装失败时

0.1.2 起，推荐版本不在 NAS 上执行 `npm install`。GitHub Actions 为两个架构分别解析依赖。每个文件的来源顺序为已校验的下载缓存、离线文件、首选下载源和备用下载源。所有文件均与构建时保存的 SHA-512 比对，通过后才会解压。下载源可在「安装与下载」中切换，默认先用 npm 官方源，再用 npmmirror。其他版本使用所选源和飞牛的 npm 安装。

如果旧版本安装失败，升级后应用会尝试读取自己最近一份 npm 日志的错误码。「上一次 npm 日志」只说明过去的失败原因，本次安装结果以最新运行记录为准。

| 报错 | 处理方式 |
| --- | --- |
| `ENOTFOUND`、`EAI_AGAIN`、`ETIMEDOUT` | 检查 NAS 网络、DNS 和时间。可切换首选下载源后再点击「安装并启动」，或使用离线文件 |
| `EINTEGRITY` | 文件内容与构建清单不一致，重新下载提示中的文件并保留原名 |
| `EACCES`、`EROFS` | 检查应用所在存储空间是否可写，以及当前管理员对离线文件的读取权限 |
| `ENOSPC`、`EDQUOT` | 检查应用所在存储空间的剩余容量和配额 |
| `ETARGET`、`E404` | 镜像可能尚未同步该版本。可切换为 npm 官方源或使用推荐版本 |

### 离线安装推荐版本

1. 从管理页「安装与下载」展开离线说明，点击「下载文件清单」。清单根据当前 CPU 架构和所选下载源生成。
2. 在能访问下载源的设备上，用批量下载工具导入文本中的全部链接，保留文件名。无需在该设备安装 Node.js。
3. 在绑定目录（默认 `~/CodeBuddy`）中新建 `codebuddy-offline` 文件夹，把下载好的所有 `.tgz` 文件直接放进去，无需解压。
4. 点击「安装推荐版本」。已校验通过的文件无需再次下载，缺失或校验失败的文件会尝试从网络补齐。安装完成后可移走离线文件。

## 版本与运行管理

- **启停**。管理页可启停或重启工作台。停止整个飞牛应用会同时关闭管理页和工作台。
- **升级与回退**。点击「检查更新」查询 npm 正式版。可升级至最新版或输入指定的三段版本号。在独立目录安装后，工作台会重启并检查鉴权。若新版本不能启动，应用会尝试恢复上一个版本。回退操作同时关闭自动更新。更换版本或目录前，请先处理未完成的任务。
- **自动更新**。默认关闭。启用后，每连续运行 24 小时检查一次，下载新版并在下次启动飞牛应用时切换。管理器禁用 CLI 自更新以免绕开版本管理。
- **个人数据**。FPK 使用 `~/.local/share/codebuddy-fnos/` 管理版本、设置、日志和缓存。CLI 使用管理员本人的主目录保存登录与会话。切换版本前请先退出 SSH 中的 CLI。

## 权限和验证

工作目录只决定启动位置。终端和 AI 工具可以访问该管理员权限范围内的其他文件，可能包括密钥及其他共享文件夹。请使用可信网络和 HTTPS，仅打开可信项目。能够控制应用账号、应用文件及网关的用户也需要可信。

[GitHub Actions](.github/workflows/build.yml) 在 x86_64 和 ARM64 Ubuntu 上模拟飞牛目录及网关。检查安装、升级、无绑定拒绝、管理员身份、真实 CLI 和终端、重启重绑、默认卸载与明确删除项目。x86_64 运行器还在 Chrome 中打开终端并验证 `whoami`。两种架构通过后才会使用 fnpack 打包。发布时会核对 SHA-256 并上传 FPK 与 `SHA256SUMS`。

FPK 包含本仓库封装代码、依赖下载清单和 [xterm.js](https://github.com/xtermjs/xterm.js) 终端前端及许可文件。腾讯 CLI 由用户设备从 [官方 npm 包](https://www.npmjs.com/package/@tencent-ai/codebuddy-code) 安装，使用时适用腾讯的服务条款。参考 [腾讯安装指南](https://www.codebuddy.cn/docs/cli/installation) 和 [飞牛应用开发文档](https://developer.fnnas.com/docs/)。

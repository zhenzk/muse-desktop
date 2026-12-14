# Muse Desktop (Unofficial)

[![CI](https://github.com/zhenzk/muse-desktop/actions/workflows/ci.yml/badge.svg)](https://github.com/zhenzk/muse-desktop/actions/workflows/ci.yml)
[![Build](https://github.com/zhenzk/muse-desktop/actions/workflows/build-windows.yml/badge.svg)](https://github.com/zhenzk/muse-desktop/actions/workflows/build-windows.yml)
[![Latest release](https://img.shields.io/github/v/release/zhenzk/muse-desktop)](https://github.com/zhenzk/muse-desktop/releases/latest)

> **免责声明：非官方开源项目，与 Meta 无关、未经 Meta 背书或授权。**
> Muse 是 Meta 的个人 AI 助手产品。本项目只是一个桌面外壳，把
> [muse.ai](https://muse.ai) 装进一个本地窗口，不重新实现 Muse，
> 也不代表 Meta。仓库中不含任何 Meta / Muse 的商标、图标或品牌素材，
> 应用图标为原创绘制。

English version: [README_EN.md](README_EN.md).

## 是什么

一个 Windows 桌面客户端：打开即是一个放大的
muse.ai 窗口，带托盘、双窗口并排、多账号窗口、每窗口独立缩放、
快速聊天小窗和快捷键，还有 4 个可换的主题。登录用你自己的
Muse 账号，在 muse.ai 页面内完成。

只做 Windows：v0.7.0 也发过 macOS / Linux 构建，但从本版起
不再维护——官方已有 Mac 版。

## 登录说明

登录在应用内完成：用你的 Meta 账号登录 muse.ai，含双重验证（2FA）
也是在应用里走完。登录会短暂经过 Meta 的登录页（auth.meta.com
等），这些页面留在应用内，不会跳到系统浏览器。如果登录中途卡住，
退出应用重开再登一次即可（一次没登成的会话不会带到下次）。

## 登录保持（长登录）

登一次之后不用反复登：

- 登录状态按账号保存在应用的会话分区里（cookie 等），退出时和
  每次打开 muse.ai 后都会强制写到磁盘，不只留在内存里。
- 下次启动，已经登过的账号直接进入 muse.ai，不再经过欢迎页；
  没登过的账号还是先显示欢迎页。
- 想回到欢迎页：应用菜单“帮助 → 显示欢迎页”，或托盘菜单
  “显示欢迎页”。

老实说一个上限：**不能保证永远不用再登录。** Meta 可能在服务端
让会话过期（比如长时间没用、改密码、账号安全变动），那时 muse.ai
会重新跳到登录页，登一次就好，登完又会记住。应用本身从不向你要
密码，也看不到、存不了你的密码。

## 功能

- 主窗口（最小 960×640），首次打开显示本地欢迎页，点按钮进入
  muse.ai；登过的账号下次启动直接进入 muse.ai，不再经过欢迎页
  （见“登录保持”）；每个窗口的位置和大小都会记住，下次打开回到原处
- 快速聊天：`Ctrl+Alt+M` 随时唤出一个 480×360 的小窗（置顶显示，
  与默认账号共用登录状态，直接打开 muse.ai）；再按一次或按 `Esc`
  收起来，关掉小窗不会退出应用；托盘菜单也有“快速聊天”
- 双窗口：默认 + 工作两个窗口左右并排，托盘菜单“打开双窗口 /
  关闭双窗口”或 `Ctrl+Shift+D` 切换；开着双窗口退出后，重启
  自动恢复成两个窗口
- 多账号：托盘菜单“切换账号”列出已有账号，点一个就打开（或聚焦）
  它的窗口；“新开一个账号窗口”会新建账号 3、账号 4……每个账号
  用独立会话分区（`persist:profile-3` 等），可同时登多个账号；
  窗口标题会写清是哪个账号
- 每窗口缩放：`Ctrl+0` / `Ctrl++` / `Ctrl+-` 只改当前窗口，缩放
  跟着账号保存，重启还在
- 系统托盘：显示/隐藏窗口、快速聊天、重新加载、缩放、打开开发者
  工具、退出；关闭窗口收到托盘；单实例（重复启动会聚焦已有窗口）
- 设置（托盘菜单和应用菜单的“设置”里都能改，存在 `settings.json`）：
  开机启动、关闭窗口时收到托盘（默认开；关掉后关掉最后一个窗口
  即退出应用）、启动时检查更新（默认关，不主动联网）
- 语音输入：muse.ai 页面里的语音输入可用。麦克风权限只放给
  muse.ai 和 Meta 登录页，其他来源一律拒绝；点页面里的麦克风
  图标就能说话。注意：麦克风真录音只能在有麦克风的 Windows 真机
  上验证，本机没有麦克风、验不了。
- 文件与下载：把文件直接拖进 muse.ai 对话框就能发给对话（由页面
  自己处理）；拖到窗口别处不会把页面带跑（file:// 导航仍被挡下）。
  在 muse.ai 里下载文件时会弹保存对话框让你选位置，取消就是取消
  下载，不再默默进默认下载文件夹
- 原生通知：更新检查发现新版本、托盘菜单“发送测试通知”时会弹
  Windows 原生通知。Muse 的回复提醒由 muse.ai 网页自己提供，
  壳子看不到页面里的回复，不会替它发通知
- 主题：欢迎页和窗口底色可以换主题（墨青 / 午夜 / 暖沙 / 雾蓝），
  欢迎页上的“主题”按钮、应用菜单“查看 → 主题”或托盘菜单
  “主题”里切换，存在 `settings.json` 里，重启还在。主题只改
  壳子自己的界面，不动 muse.ai 页面的样子
- 检查更新 / 一键更新：托盘菜单或帮助菜单“检查更新”，先走
  electron-updater 到 GitHub Releases 查最新版；发现新版会先问你
  要不要“下载并安装”（默认就是下载），下载完再问你要不要“现在安
  装并重启”。**下载和安装都不会悄悄进行，不问你就不动**；也可以选
  “打开发布页”手动下载，或“稍后”下次再提示。启动时检查更新默认
  关，不主动联网。如果自动更新不可用（比如没联网、或 Release 里没
  有更新信息），会退回原来的方式：只弹通知、问你要不要打开下载页，
  绝不自动下载。如果 `package.json` 的 repository 还是 `<你的账号>`
  占位，检查更新会直接告诉你“尚未配置仓库地址”，不会报错；也
  可以用环境变量 `MUSE_DESKTOP_UPDATE_REPO=owner/repo` 指定一
  个已发布的仓库来测试这条链路。版本号只有一个来源
  （`package.json`）：欢迎页页脚、“关于”对话框和更新提示里
  显示的版本都来自它，CI 会拦住任何写死的版本号（v0.7.1 的
  界面曾误显示 0.7.0，v0.7.2 已修复）
- 右键菜单与编辑菜单（v0.7.4）：在页面里右键有复制/粘贴/剪切/
  全选（输入框里还有撤销/重做和拼写建议），链接可打开或复制地址，
  图片可另存为（走保存对话框）、复制图片或复制图片地址；应用菜单
  也有“编辑”一项。Electron 本身不带右键菜单，此前右键什么都不弹
- 外部链接：非 muse.ai 的链接用系统默认浏览器打开，不在应用内打开
- 快捷键：`Ctrl+R` 刷新，`Ctrl+0` / `Ctrl++` / `Ctrl+-` 缩放，
  `Ctrl+Shift+D` 双窗口切换，`Ctrl+Alt+M` 快速聊天，
  `Ctrl+Shift+I` 开发者工具
- 菜单栏在 Windows 上默认隐藏（按 `Alt` 呼出）

## 代理

在无法直连 muse.ai 的网络环境里，可以让本应用的窗口走你自己
已有的代理。入口：「设置 → 代理」（应用菜单和托盘菜单都有）。
四种模式，所有账号窗口和快速聊天小窗共用同一设置，切换后自动
重新加载页面：

- **直连**（默认）：不使用代理，和以前版本行为一致。
- **跟随系统代理**：用 Windows 系统代理设置。
- **自定义代理**：填你本机代理客户端的本地地址（http / https /
  socks5，必须带端口），或一个 PAC 脚本地址（两个都填时以 PAC
  为准）。例如 mihomo（Clash Meta）默认混合端口：
  `socks5://127.0.0.1:7890`；sing-box 常用
  `socks5://127.0.0.1:10808`（以你自己客户端的入站端口为准）。
  不支持带账号密码的代理地址：`settings.json` 是明文，本应用
  不保存代理凭据；需要鉴权的远程代理请先在本机用上述客户端
  转发，再填本地地址。
- **Xray sidecar（自备内核与配置）**：应用负责启动/停止一个由
  你提供的 [Xray-core](https://github.com/XTLS/Xray-core) 二进制
  （`xray run -c <你的配置>`），并把窗口流量指向它配置里的本地
  socks 入站。**本仓库和安装包不内置 xray.exe，也不提供任何
  节点或订阅**——请从 Xray 官方 Release 下载 Windows 版
  （`Xray-windows-64.zip`），解压后在「设置 → 代理 → 设置 Xray
  路径与配置」里指定 `xray.exe` 和你自己的 `config.json` 路径；
  也可以把它们放到应用目录或 userData 目录下的 `xray` 文件夹
  （`xray/xray.exe` + `xray/config.json`），应用会自动找。
  配置文件以你的为准，应用不会改写它；配置里需要有一个本地
  socks 入站，例如
  `{"tag":"socks-in","listen":"127.0.0.1","port":10808,"protocol":"socks","settings":{"udp":true}}`，
  端口以配置文件里的为准。Xray-core 采用 MPL-2.0 许可证：
  你自行下载使用没有问题；如果你再分发修改过的 Xray 二进制，
  需按 MPL-2.0 提供对应源码等义务，本项目的 MIT 许可证不覆盖
  Xray 本身。

「测试连接」会用当前代理设置实际请求一次 muse.ai 并报告结果
（Chromium 解析出的代理 + HTTP 状态或错误）。

**失效时不直连**：自定义 / Xray 模式下代理不可用（地址没填、
xray 没起来、进程退出）时，连接会被阻断并弹窗说明，不会悄悄
改走直连。

**风险与免责**：本应用只负责把窗口流量送到你指定的代理出口，
不提供节点、不保证连通性，**更不保证账号安全**。使用代理（尤其
是共享节点、机房 IP、频繁切换出口 IP / 地区）可能触发 Meta 的
账号风控，严重时可能限制或封禁账号，后果由使用者自行承担；
建议使用自己长期固定的独享出口，不要频繁换地区；网上爬取的
免费共享代理 IP（透明代理居多、来源与安全性都不可控）恰是
封号与安全风险最高的方案，本项目不集成、也不推荐。请遵守当地
法律法规与 Meta 服务条款；本功能仅供在合法合规的前提下访问
你自己的账号。

## 开发用命令行参数

```powershell
npm start -- --dual              # 直接以双窗口模式启动
npm start -- --profile=工作       # 只打开“工作”账号的窗口
npm start -- --profile=账号 3     # 只打开指定账号的窗口
npm start -- --quick-chat        # 启动时同时打开快速聊天小窗
npm start -- --check-update      # 启动时跑一次更新检查并记日志
npm start -- --test-notification # 启动时发一条测试通知
npm start -- --open-url=https://example.com  # 开发调试：在默认主窗口打开指定网址
npm start -- --screenshot=docs/screenshots/welcome-ink.png  # 开发调试：截默认窗口（欢迎页）存为 PNG 后退出
```

`--profile` 按账号 id 或显示名匹配（`default` / `work` / `账号 3`），
找不到就打开默认窗口。双窗口模式下两个窗口会放小最小尺寸
（480×600），以便在较窄的屏幕上也能左右并排。`--open-url` 从页面
内跳转（`location.href`），会走 will-navigate 守卫，和登录后 2FA
页面的客户端跳转同一条路径；主进程直接调 loadURL 不会触发该守卫，
测不到它。

## 安装

| 平台 | 下载 |
| --- | --- |
| Windows 10/11 x64 | [安装包 MuseDesktop-0.7.4-setup-x64.exe](https://github.com/zhenzk/muse-desktop/releases/download/v0.7.4/MuseDesktop-0.7.4-setup-x64.exe) · [便携版 MuseDesktop-0.7.4-portable-x64.exe](https://github.com/zhenzk/muse-desktop/releases/download/v0.7.4/MuseDesktop-0.7.4-portable-x64.exe) |

- v0.7.0 也发过 macOS / Linux 构建（见
  [v0.7.0 Release](https://github.com/zhenzk/muse-desktop/releases/tag/v0.7.0)），
  从本版起不再维护：官方已有 Mac 版，本项目只做 Windows。
- 也可以从源码自己构建（见下），仓库里不提交任何预编译产物。

## 界面

欢迎页（默认主题“墨青”）：

![欢迎页（墨青主题）](docs/screenshots/welcome-ink.png)

四个主题（欢迎页上的“主题”按钮可切换，菜单里也有）：

| 主题 | 样子 |
| --- | --- |
| 墨青（默认） | ![欢迎页（墨青主题）](docs/screenshots/welcome-ink.png) |
| 午夜 | ![欢迎页（午夜主题）](docs/screenshots/welcome-midnight.png) |
| 暖沙 | ![欢迎页（暖沙主题）](docs/screenshots/welcome-sand.png) |
| 雾蓝 | ![欢迎页（雾蓝主题）](docs/screenshots/welcome-mist.png) |

截图都是用本应用在 Linux 上真实截的欢迎页（`--screenshot`
参数），不是效果图。进入 muse.ai 后的对话界面由 muse.ai 提供，
主题不改动它。

Windows 真机渲染（未登录状态：v0.7.4 安装包在 windows-latest
跑手上静默安装后，用 Playwright 驱动已安装程序实测截取）：

| 主题 | Windows 上的样子 |
| --- | --- |
| 墨青（默认） | ![欢迎页（墨青主题，Windows）](docs/screenshots/welcome-windows-ink.png) |
| 午夜 | ![欢迎页（午夜主题，Windows）](docs/screenshots/welcome-windows-midnight.png) |
| 暖沙 | ![欢迎页（暖沙主题，Windows）](docs/screenshots/welcome-windows-sand.png) |
| 雾蓝 | ![欢迎页（雾蓝主题，Windows）](docs/screenshots/welcome-windows-mist.png) |

快速聊天窗口（未登录，muse.ai 登录页真实加载）：

![快速聊天窗口（Windows，未登录）](docs/screenshots/quick-chat-windows.png)

## Windows 真机验证

长登录、语音、下载、托盘、主题、自动更新这几项只能在真实
Windows 上验。维护者整理了一份一次测完的清单（约 10 分钟，
含自动更新全流程的正确测法和回报模板）：
[docs/WINDOWS_VERIFICATION.md](docs/WINDOWS_VERIFICATION.md)。
测完欢迎把结果发到对应 issue：
[#1 长登录](https://github.com/zhenzk/muse-desktop/issues/1) ·
[#2 语音与文件](https://github.com/zhenzk/muse-desktop/issues/2) ·
[#3 真机验证清单](https://github.com/zhenzk/muse-desktop/issues/3) ·
[#4 自动更新](https://github.com/zhenzk/muse-desktop/issues/4)。

## 从源码构建

需要 Node.js 24 LTS。

```powershell
git clone https://github.com/zhenzk/muse-desktop.git
cd muse-desktop
npm ci
npm run dist:win     # Windows：NSIS 安装包 + 便携版
```

构建产物在 `dist/`：

- `MuseDesktop-0.7.4-setup-x64.exe`：Windows NSIS 安装包
- `MuseDesktop-0.7.4-portable-x64.exe`：Windows 便携版

只想看解包后的目录（不做安装包）：

```powershell
npm run pack:win-dir
```

> 注意：在 Linux 上跑 `npm run dist:win` 的 NSIS 安装包需要
> `wine`（electron-builder 用 wine 运行 makensis）；没有 wine 时
> NSIS 步骤会失败，但 `pack:win-dir`（解包目录）不受影响。
> 正式的安装包请走下面说的 GitHub Actions（windows-latest）。

开发运行（需要图形界面）：

```powershell
npm start
```

## 安装包是怎么产生的

本仓库不提交任何预编译产物。构建由 GitHub Actions 完成：
`.github/workflows/build-windows.yml` 在 windows-latest 上跑
`npm run dist:win`，把安装包、便携版和更新信息（`latest.yml`）
作为 Artifacts 上传。打 tag `v*` 或在 Actions 页手动触发即可。

## 隐私

- 无遥测、无统计、无账号收集。
- 登录在 muse.ai 页面内完成，应用不接触你的账号和密码。
- 聊天内容只保存在 muse.ai 的会话与浏览器分区里；本应用本地只存
  `profiles.json`（账号 id / 显示名 / 会话分区、窗口位置大小、
  每账号缩放、双窗口开关、是否已登录）和 `settings.json`（开机启动、
  收到托盘、启动时检查更新、主题、代理模式与地址——不含代理
  凭据，带账号密码的代理地址会被拒绝），不含账号与聊天内容。

## 技术

Electron + 纯 JavaScript，无 TypeScript 构建步骤。
`nodeIntegration` 关闭，`contextIsolation` 开启；preload 桥接
（版本号、“打开 muse.ai”、主题）只暴露给本地欢迎页，muse.ai
等远程页面看不到它，主进程还会校验 IPC 发送方。窗口只允许加载
muse.ai、Meta 登录页和自带欢迎页（精确路径匹配，其他本地文件
一律挡下）；交给系统浏览器打开的链接只允许 http/https。
URL 策略在 `src/url-policy.js`，有单元测试（`npm test`）。

## 许可证

MIT，见 [LICENSE](LICENSE)。

## 参考

同类独立开源项目（均为 muse.ai 的桌面外壳，与本项目无隶属关系）：
SeanShaffer88/MuseDesktop、xusofty-cyber/muse-ai-Desktop、
Kongbai333/muse-desktop。

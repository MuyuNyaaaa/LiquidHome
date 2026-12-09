# LiquidHome

[![Latest Release](https://img.shields.io/github/v/release/XiGuaOhh/LiquidHome?color=3b82f6&label=Release)](https://github.com/XiGuaOhh/LiquidHome/releases/latest)
[![CI](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml/badge.svg)](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Deploy](https://img.shields.io/badge/Runtime-Cloudflare%20Workers%20%7C%20PHP%208.3-f38020)](docs/cloudflare-deploy.md)
[![Free Subdomain](https://img.shields.io/badge/Free%20Subdomain-*.kipfel.fans-10b981)](https://kipfel.fans)

用液态玻璃风格做一个属于自己的个人主页，展示简介、照片、文章动态与实时状态，让朋友来留言。换头像、调布局、换语言、发动态、在线更新，全部都可以在网页后台可视完成。

**[看首页效果](https://xiguaohh.github.io/LiquidHome/)** · [免登录体验后台](https://xiguaohh.github.io/LiquidHome/admin/dashboard.html) · **[部署我的主页](#cloudflare-deploy)** · **[免费领 *.kipfel.fans 域名](https://kipfel.fans)** · [更新日志](CHANGELOG.md)

![LiquidHome 演示首页，展示液态玻璃导航、照片墙和留言入口](docs/images/liquidhome-preview.jpg)

可以在演示后台试着发一条动态或调整配置。改动只保存在当前浏览器，可随时重置。

## 核心亮点

- **🎁 免费申领专属子域名（`*.kipfel.fans`）**：凡使用 LiquidHome 原版或二改搭建个人主页，凭 GitHub 账号即可前往 **[kipfel.fans](https://kipfel.fans)** 免费申领 **1 个专属二级域名**（如 `你的名字.kipfel.fans`），自助管理 `A / AAAA / CNAME / TXT` 解析。
- **零服务器一键上线 + 传统主机全兼容**：基于 Cloudflare Workers + D1 + R2 实现 **0 元/月无服务器运行**；同时原生支持 Docker / 1Panel / 宝塔 / 普通 PHP 8.3 主机（SQLite / MySQL / JSON 文件三存储驱动）。
- **内置在线更新中心**：后台可直接检查上游更新，自动汇总**「当前版本 → 最新版本」跨版本中文改动报告**与源码差异链接；针对安全/重要修复弹出风险警示条，支持更新前**一键生成整站数据备份**，并支持 Cloudflare 一键同步重部署（完整保留 D1/R2 数据）与 PHP 校验升级回滚。
- **液态玻璃多主题 & 模块化首页**：内置多套主题预设与亮/暗模式切换，支持可视化拖拽编排首页卡片模块、自定义个人档案简介块，以及开关「入场构建动画」。
- **多语言切换与精细隐私控制**：内置 **简体中文 / English / 日本語** 全站切换器与后台默认语言设置；联系方式支持按字段显隐（关闭项服务端直接裁剪脱敏），友链支持总开关、单条开关及 **28+ 平台可视化图标选择器**。
- **智能传图压缩 & 音乐与状态联动**：照片墙、文章插图与背景图支持客户端超限自适应压缩并明确反馈服务端上限；内置吸底音乐播放器（支持 **网易云歌单联动**、自动播放开关与默认 30% 音量控制）；支持 **VRChat 实时状态联动**（状态灯直显自定义状态名、世界信息、在线时长与 30 天热力图名片）。
- **全链路安全与数据容灾**：服务端 HTML XSS 白名单净化、上传图片重编码剥离 EXIF 隐私信息、SSRF 防护、CSRF + 持久化限流，以及整站 JSON 备份原子恢复与历史版本快照。

## 🎁 免费申领专属子域名（`*.kipfel.fans`）

还没有域名？只要你的站点使用 **LiquidHome 原版或任意二次开发版本**，都可以免费领取 **1 个专属二级域名**：

- **免费福利**：注册并登录 GitHub 账号，即可前往 **[https://kipfel.fans](https://kipfel.fans)** 免费申请 **1 个** `你的名字.kipfel.fans` 子域名，每人严格限领 1 个，永久免费使用。
- **自助解析与审核**：支持管理最多 5 条 `A / AAAA / CNAME / TXT` 记录并实时同步生效；提供 **48 小时** 部署宽限期，系统会自动识别 LiquidHome 接口指纹（深度二改项目也可填写自己的仓库地址申请站长人工豁免）。
- **适用说明**：完美适配 **Docker / 1Panel / 宝塔 / VPS / 普通 PHP 主机**（填服务器公网 IP 的 `A`/`AAAA` 记录）及其他支持自定义域名的托管平台；若使用 Cloudflare Workers 无服务器版，因 Cloudflare 平台禁止跨账号 `CNAME` 指向 `*.workers.dev`（Error 1014），需绑定你自己在 Cloudflare 托管的域名。

<a name="cloudflare-deploy"></a>

## 用 Cloudflare 上线

**适合没有服务器的用户。** 准备 GitHub 和 Cloudflare 账号，就可以在浏览器里完成部署。Cloudflare 会分配一个 `workers.dev` 网址，自定义域名可以以后再绑。

首次使用 R2（用来存放图片），请先到 Cloudflare 的「存储与数据库 → R2 → 概览」按提示开通。R2 有每月免费额度，超出部分按量计费。[R2 开通说明](https://developers.cloudflare.com/r2/get-started/#before-you-begin) · [免费额度与价格](https://developers.cloudflare.com/r2/pricing/#free-tier)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/XiGuaOhh/LiquidHome)

1. **发布项目。** 点击上方按钮，按页面提示连接 GitHub 和 Cloudflare，使用默认部署配置。完成后复制 Cloudflare 显示的 `workers.dev` 网址。
2. **设置安装口令。** 在 Cloudflare 打开「Workers & Pages → 你的 Worker → Settings（设置）→ Variables and Secrets（变量和密钥）」，点 **Add**。类型选 **Secret**，名称填 `INSTALL_TOKEN`，值用密码管理器生成 32 个随机字符，然后点 **Deploy** 使它生效。
3. **创建管理员。** 在刚才复制的网址末尾加上 `/admin/install.php`。填入第 2 步设置的口令，再填写站点名称和你自己的管理员账号、密码。点击「完成初始化并进入后台」。初次体验可以保留「导入开源示例内容」。

**把首页换成你的名字。** 在后台打开「站点与外观 → 基础信息与简介」，改「主标题」，点「保存基础信息与简介」。刷新首页看到新标题，就可以把地址发给朋友了。之后用 `/admin/index.php` 进入后台。

<details>
<summary>安装页提示「网页初始化尚未启用」</summary>

回到 Worker 的设置，核对名称 `INSTALL_TOKEN`、类型 **Secret** 和至少 16 个字符的口令。点 **Deploy** 后刷新安装页。安装完成后，可以从 Worker 设置中移除这条安装口令。

</details>

需要绑定自己的域名、配置邮件通知（Resend）、手动部署，或启用**后台一键云端在线更新**，可查看 [Cloudflare 详细指南](docs/cloudflare-deploy.md)。

## 已有服务器或 PHP 环境

| 你手头的环境 | 安装方法 |
| --- | --- |
| 已装 Docker | [Docker Compose + SQLite](docs/php-deploy.md#docker-compose) |
| 用 1Panel 或宝塔管理网站 | [面板部署](docs/php-deploy.md#panel-deploy) |
| 有 PHP 虚拟主机或自管服务器 | [普通 PHP 主机](docs/php-deploy.md#php-host) |
| 只想在自己的电脑上试跑 | [本机 PHP](docs/php-deploy.md#local-preview) |

## 扩展与维护

- 免费申领专属二级域名（支持原版与二改）。[前往 kipfel.fans 申请](https://kipfel.fans)
- 在主页显示 VRChat 在线状态。[VRChat 联动指南](docs/vrchat-bridge.md)
- 在播放器中接入网易云歌单。[网易云音乐联动指南](docs/netease-music.md)
- 查看各版本改动与升级记录。[更新日志（CHANGELOG）](CHANGELOG.md) · [升级说明](docs/php-deploy.md#upgrade)

由 XiGua_Ohh 开发，以 MIT 协议开源。[作者主页](https://github.com/XiGuaOhh) · [许可证](LICENSE) · [CI 检查](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml) · [安全策略](SECURITY.md)

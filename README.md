> **这是 [XiGuaOhh/LiquidHome](https://github.com/XiGuaOhh/LiquidHome) 的修改版（fork）。**
> 新增：固定天气卡片、相册「查看前确认」、播放器音量滑条、AI 翻译、标签页/分享标题自定义、留言墙硬删除修复。
> 在线演示：<https://muyunyaaaa.github.io> · 更新源：本仓库 Releases。

# LiquidHome

用液态玻璃风格做一个属于自己的个人主页，展示简介、照片和动态，让朋友来留言。换头像、发动态、审核留言，都可以在网页后台完成。

**[看首页效果](https://muyunyaaaa.github.io/)** · [免登录体验后台](https://muyunyaaaa.github.io/admin/dashboard.html) · **[部署我的主页](docs/php-deploy.md#docker-compose)**

![LiquidHome 暮雨修改版演示首页（深色主题），展示液态玻璃导航、天气卡片与留言入口](docs/images/liquidhome-preview.png)

可以在演示后台试着发一条动态。改动只保存在当前浏览器，可随时重置。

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

需要绑定自己的域名、配置邮件通知或手动部署时，可查看 [Cloudflare 详细指南](docs/cloudflare-deploy.md)。

## 已有服务器或 PHP 环境

| 你手头的环境 | 安装方法 |
| --- | --- |
| 已装 Docker | [Docker Compose + SQLite](docs/php-deploy.md#docker-compose) |
| 用 1Panel 或宝塔管理网站 | [面板部署](docs/php-deploy.md#panel-deploy) |
| 有 PHP 虚拟主机或自管服务器 | [普通 PHP 主机](docs/php-deploy.md#php-host) |
| 只想在自己的电脑上试跑 | [本机 PHP](docs/php-deploy.md#local-preview) |

## 扩展与维护

- 在主页显示 VRChat 在线状态。[VRChat 联动指南](docs/vrchat-bridge.md)
- 在播放器中接入网易云歌单。[网易云音乐联动指南](docs/netease-music.md)
- 迁移旧文章图片或升级 VRChat 联动组件。[升级说明](docs/php-deploy.md#upgrade)

由 XiGua_Ohh 开发，以 MIT 协议开源。[作者主页](https://github.com/XiGuaOhh) · [许可证](LICENSE) · [CI 检查](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml) · [安全策略](SECURITY.md)

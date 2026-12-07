# LiquidHome

[![CI](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml/badge.svg)](https://github.com/XiGuaOhh/LiquidHome/actions/workflows/ci.yml)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/XiGuaOhh/LiquidHome)
[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-8b5cf6)](https://xiguaohh.github.io/LiquidHome/)
[![Author: XiGua_Ohh](https://img.shields.io/badge/Author-XiGua__Ohh-d92b55)](https://github.com/XiGuaOhh)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

由 **XiGua_Ohh** 设计与开发，基于 **Liquid Glass（液态玻璃）** 设计语言的开源个人主页系统。前后台视觉 100% 同源，**同时原生支持 Cloudflare 无服务器（Workers Static Assets + D1 + R2）一键免费部署** 与传统 PHP 服务器（**MySQL / MariaDB**、**SQLite 3**、**JSON 文件**）三种存储模式，支持 Docker Compose、1Panel / 宝塔及传统虚拟主机部署。

---

## 在线演示站

- **GitHub Pages 纯前端沙盒演示**：https://xiguaohh.github.io/LiquidHome/
  - 前台主页与后台管理控制台（`/admin/index.html`）均可直接在线体验，所有修改保存在本地浏览器 `localStorage`，支持随时重置演示数据。
  - 若需体验真实 PHP + MySQL/SQLite 完整服务端能力，请参照下方方式 1–4 部署。

---

## 核心特性

- **统一 Liquid Glass 审美体系**：前后台共享设计令牌（`glass-tokens.css`），流动柔和粉彩渐变背景、多层通透磨砂玻璃与高光描边、物理弹簧微交互，并自动同步浅色 / 深色模式（`gScheme`）。
- **三种存储引擎自由选择**：
  - **MySQL / MariaDB（推荐）**：安装向导填写数据库账密并一键测试连接、自动建表，支持 `SELECT ... FOR UPDATE` 行锁事务与多并发安全写入。
  - **SQLite 3 单文件数据库**：零额外数据库账号依赖，自动开启 WAL 并发模式并隔离存放在 `storage/`。
  - **本地隔离 JSON 文件**：极简零数据库部署，基于排他锁 + 原子重命名写入。
- **丰富的个人主页模块**：
  - 个人简介、公告条、友链卡片与联系方式
  - 富文本帖子动态（支持标签筛选、置顶、定时发布、分页阅读模式与收藏）
  - 时间线照片墙（批量上传、EXIF 方向自动修正、WebP 缩略图与首页照片轮播）
  - 公开留言墙（先审后发、表情互动、站长回复与置顶）与右下角快速留言面板
  - 好感度查询页（支持公开限流查询与后台维护）
  - 音乐播放器（本地歌单 + LRC 歌词，支持可选接入自建 NeteaseCloudMusicApi 网易云歌单）
  - VRChat 实时状态联动（支持 `vrc-cloud-bridge/` 1Panel 云端容器低频监控，含私密房脱敏、临时隐身、近 30 天在线热力图、新好友同步好感度与失效邮件提醒）
- **安全加固设计**：
  - `public/` 为唯一 Web 根目录，核心后端 `app/` 与存储目录 `storage/` 均位于 Web 根外；同时 `storage/` 内置 `.htaccess` 与安装锁 `install.lock`。
  - 所有管理员写接口强制 `POST` + `Origin` + `X-CSRF-Token` 校验；所有数据库操作统一采用 PDO 预处理与合法表前缀白名单校验。

---

## 目录结构

```text
liquid-home/
├── app/                   # 核心 PHP 后端逻辑（位于 Web 根外）
├── public/                # 唯一 Web 根目录（网站运行目录请指向此处）
│   ├── admin/             # 三模式一键安装向导、Liquid Glass 管理后台与接口
│   ├── assets/            # 内置开源 SVG 默认头像、图标与占位图
│   ├── js/                # 前台交互脚本
│   ├── style/             # 前后台共享设计令牌与样式表
│   └── uploads/           # 用户上传的公开图片（严禁执行 PHP）
├── storage.example/       # 开源示例数据模板
├── deploy/                # OpenResty/Nginx、Caddy、Apache 安全配置与权限脚本
├── docs/                  # 扩展功能集成指南（VRChat 云端/本地 Bridge / 网易云）
├── vrc-cloud-bridge/      # 可直接运行于 1Panel/Docker 的云端 VRChat 监控容器
├── Dockerfile             # 单容器镜像（PHP 8.3 FPM + Nginx + GD/Exif/PDO）
├── docker-compose.yml     # 一键容器编排
└── .env.example           # 环境变量配置示例
```

---

## 运行环境要求

- **PHP**：推荐 **8.2 – 8.4**（最低兼容 8.1，生产环境建议使用仍在官方安全维护周期内的 PHP 8.2+）
- **扩展**：`json`、`mbstring`、`openssl`、`fileinfo`、`gd`（图片重绘剥离 EXIF 与 WebP 缩略图）、`pdo_mysql`（用 MySQL 时）或 `pdo_sqlite`（用 SQLite 时）；推荐开启 `exif`（手机照片方向自动校正）
- **重要部署前提**：Web 服务器的网站运行目录（DocumentRoot / `root`）**必须指向项目下的 `public/` 子目录**，切勿直接将项目根目录暴露为 Web 根目录。

---

## 全部安装部署方式

### 方式零（最推荐 · 0 元无服务器）：一键部署到 Cloudflare Workers (D1 + R2)

无需购买服务器或配置 PHP/MySQL/1Panel，借助 Cloudflare 免费额度（Workers + D1 + R2 对象存储）即可 **0 成本上线全部前后台功能**（含文章、照片墙、留言墙、好感度、VRChat 实时同步与 Resend 邮件通知）：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/XiGuaOhh/LiquidHome)

1. 点击上方按钮并登录授权你的 GitHub 与 Cloudflare 账号（首次使用 R2 需在 R2 面板同意免费额度条款）。
2. 等待 Cloudflare 自动创建 D1 数据库 `liquidhome-db` 与 R2 存储桶 `liquidhome-media` 并部署完成（约 1–2 分钟）。
3. 先在 Worker 中设置 Secret `INSTALL_TOKEN`，再访问分配网址下的 `/admin/install.php`。输入安装密钥并设置站点名称与后台账号密码。
4. 详情请参阅：[Cloudflare 无服务器一键部署指南](docs/cloudflare-deploy.md)。

### 已有站点升级

PHP 站点升级时，旧文章媒体目录 `uploads/post_images` 和 `uploads/post_covers` 需要由更新后的 Web 服务器配置交给应用检查公开权限。也可以把旧文件迁移到 `storage/private_uploads/` 下对应的 `post_images`、`post_covers` 子目录。先前缓存的公开副本可能继续存在，应清除可控的 CDN 缓存。

已启用 VRChat 联动的站点需同步升级站点和 Bridge、VRCX 导入等签名发送端，以使用新版签名协议。详见 [VRChat 联动文档](docs/vrchat-bridge.md)。

---

> **传统 PHP 主机首次安装安全口令说明**：为防止公网或内网穿透环境下被他人抢先初始化，PHP 模式 `/admin/install.php` **默认强制校验一次性安装口令**。你可在 `.env` 中预先配置 `INSTALL_TOKEN`，或首次打开安装页后查看服务器 `storage/.install_token` 文件获取口令（安装成功后该口令文件会自动销毁）。

### 方式一：经典上传 + 网页填数据库账密一键安装（适合虚拟主机 / LNMP / 传统服务器）

1. 将整个 `liquid-home/` 上传到站点目录，并将网站 **运行目录（DocumentRoot）** 指向 **`liquid-home/public`**。
2. 在数据库面板（如 phpMyAdmin / 1Panel 数据库）新建一个空数据库与独立数据库用户。
3. 浏览器打开 `https://你的域名/admin/install.php`：
   - 输入 `storage/.install_token` 中的一次性安装口令；
   - 存储方式选择 **MySQL / MariaDB**；
   - 填写数据库主机、端口、库名、用户名、密码、表前缀（默认 `lh_`），点击 **「测试数据库连接」** 确认无误；
   - 设置站点名称与管理员账号密码，勾选是否导入示例数据，点击 **「一键初始化并进入后台」** 即可自动建表并锁死安装向导。

### 方式二：1Panel / 宝塔面板部署（推荐面板用户）

1. 上传源码至站点目录（例如 `/opt/1panel/www/sites/your-site/liquid-home`）。
2. 在面板「网站设置 → 运行目录」选择 **`liquid-home/public`**。
3. 将 [deploy/nginx-openresty.conf](deploy/nginx-openresty.conf) 的安全规则（含 `location ^~ /uploads/` 禁 PHP 与 CSP 沙盒规则）复制到网站配置并重载 OpenResty。
4. 在面板终端运行权限初始化脚本（1Panel 默认运行用户常见为 `www-data` 或 `1000`）：
   ```bash
   sh deploy/init-permissions.sh www-data
   ```
5. 访问 `https://你的域名/admin/install.php`，输入 `storage/.install_token` 中的一次性口令，选择 MySQL（填面板创建的数据库账密）或 SQLite 3 一键完成安装。

### 方式三：Docker Compose 一键部署（最省心）

1. 复制 `.env.example` 为 `.env`，建议在 `.env` 中填入随机 `INSTALL_TOKEN`：
   ```bash
   cp .env.example .env
   ```
2. （可选）如需同时拉起 MariaDB 容器，取消 `docker-compose.yml` 中 `mariadb` 与底部 `volumes` 注释，并在 `.env` 中设置 `DB_ROOT_PASS` 与 `DB_PASS`。
3. 一键构建并启动：
   ```bash
   docker compose up -d --build
   ```
4. 默认仅绑定宿主机回环 `127.0.0.1:8080`（推荐通过宿主机 Nginx / Caddy / 1Panel 配置 HTTPS 反向代理至 `http://127.0.0.1:8080` 后访问 `https://你的域名/admin/install.php`；若在内网环境需直接通过端口访问，可在 `.env` 中将 `APP_BIND` 改为 `0.0.0.0`）。单容器可直接选 **SQLite 3**，全栈编排可选 **MySQL / MariaDB**（主机填 `mariadb`）。

### 方式四：极简零数据库部署（本地体验或轻量主机）

无需安装和配置任何数据库服务：
- 本机或单机直接运行 `php -S 127.0.0.1:8080 -t public`（或使用任意 PHP Web 环境指向 `public/`），打开 `http://127.0.0.1:8080/admin/install.php`，存储方式选择 **SQLite 3** 或 **本地隔离 JSON 文件** 即可瞬间跑起来。

---

## 扩展文档

- [Cloudflare 无服务器（D1 + R2）一键部署指南](docs/cloudflare-deploy.md)
- [VRChat 本地状态桥接指南](docs/vrchat-bridge.md)
- [网易云音乐接口联动指南](docs/netease-music.md)

## 开源协议

本项目由 **XiGua_Ohh** 创作并基于 [MIT License](LICENSE) 开源。

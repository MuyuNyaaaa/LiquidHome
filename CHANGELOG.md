# LiquidHome 更新日志（Changelog）

> 每次发版都会同步更新本文件，并自动生成对应 GitHub Release 更新报告；后台「在线更新中心」会自动汇总你当前版本到最新版本之间的全部改动与安全建议。
> **更新前建议**：无论使用 Cloudflare Serverless 还是 PHP 服务器，执行跨版本升级前都建议先点击一次「一键生成整站数据备份」并下载本地留存，以防意外情况需要核对或恢复内容数据。

---

## [v1.0.0] - 2026-12-10

**版本号统一**

### 改动说明
- 本项目（暮雨修改版）版本号统一为 `1.0.0`，不再跟随上游版本号；代码基线仍为上游 v1.5.7 + 本地定制。
- 新增功能：首页固定天气卡片、相册「查看前确认」、播放器音量滑条、AI 翻译、标签页/分享标题自定义、留言墙硬删除修复。

---

## [v1.5.7] - 2026-12-10

**更新级别：`[重要修复]`**

### 改动说明
- **修复网易云歌单播放中遇到无直链曲目时自动切回本地歌单的问题**：
  - **前后端错误语义分离**：Cloudflare Workers（`worker/src/routes/modules.ts`）与 PHP 后端（`app/netease.php`、`public/admin/netease-public.php`）在单曲直链为空时返回 HTTP `422` 与 `code: "TRACK_UNAVAILABLE"`，与上游服务故障 `503` 严格区分；
  - **前端智能跳曲与缓存优化**：[public/js/music-player.js](public/js/music-player.js) 将单曲无直链标记并自动顺延跳过（继续留在网易云歌单播放，不再因连续 2 首 VIP/无版权曲目切回本地歌单），同时将服务故障切回阈值提高至 3 次、网易云直链缓存有效期延长至 3 分钟、并优化播放流异常衔接；
  - **新增可选开关「取曲目直链时携带已绑定账号 Cookie」**：在后台「媒体与状态 → 网易云音乐联动」新增默认关闭的 `use_cookie_for_tracks` 开关（个人站点按需开启后可解锁需登录态/VIP 曲目直链，默认关闭以防开源公网高频访问触发风控）。

---

## [v1.5.6] - 2026-12-09

**更新级别：`[重要修复]`**

### 改动说明
- **修复留言墙后台点击「移除」后前台消失但后台仍残留的问题**：
  - 在 Cloudflare Workers（`worker/src/routes/modules.ts`）、PHP 后端（`public/admin/community.php`）及静态演示沙盒（`scripts/build-demo.mjs`）中，后台移除留言时改为从当前 `wall` 列表正式移除该条记录（同时照常生成变更前历史快照以便误删找回），并在管理列表接口与前端筛选中过滤历史软删除残留项；
  - 在管理后台 [public/admin/assets/admin-app.js](public/admin/assets/admin-app.js) 点击留言墙「移除」时补充二次确认弹窗，避免误操作。

---

## [v1.5.5] - 2026-12-09

**更新级别：`[重要修复]`**

### 改动说明
- **修复开源部署分享到 QQ / 微信 / Discord 时卡片仍显示作者名与默认图标的问题**：
  - 清理 [public/index.html](public/index.html) 与 [public/manifest.webmanifest](public/manifest.webmanifest) 中的个人昵称硬编码，静态默认兜底统一改为中性 `LiquidHome`；
  - **Cloudflare Workers & PHP 双端支持服务端动态注入社交 Meta 与 PWA Manifest**：在 `worker/src/routes/public-meta.ts`、`app/public_meta.php`、`public/index.php` 与 `public/post.php` 中按当前站点数据库配置实时渲染 `<title>`、`<meta name="description">`、`og:*`、`itemprop="name/description/image"`、`twitter:*` 及浏览器 Favicon；
  - 分享缩略图 `og:image` / `itemprop="image"` 自动补全为 `https://...` 绝对地址（首页使用站点头像，文章阅读页优先使用文章封面图），彻底解决 QQ 爬虫不执行 JS 及不识别相对路径 SVG 导致的默认蓝图标与错误昵称问题；
  - 同步更新 `deploy/nginx-openresty.conf` 与 `deploy/docker-nginx.conf` 默认首页索引顺序为 `index index.php index.html;`，优先经 PHP 动态渲染首页分享卡片。
- **Cloudflare 配置同步与免费子域引导**：
  - 在 `wrangler.jsonc` 同步补齐 `compatibility_flags: ["fetch_redirect_error"]`，防止重新部署冲掉网易云音乐接口兼容开关；
  - 在文档与管理后台「概览与统计」新增 `*.kipfel.fans` 免费专属子域名申请指引。

---

## [v1.5.4] - 2026-12-09

**更新级别：`[重要修复]` / `[安全修复]`**

### 改动说明
- **P1 数据无损与更新回滚原子性修复（2 项）**：
  - **消除备份/快照恢复静默截断丢数据**：`worker/src/restore.ts`、`app/content.php` 与 `public/admin/photo-wall.php` 全面移除静默 `slice` / `array_slice` 裁切（对齐保存与恢复上限：支持 >5,000 篇文章及 >1,000 张节点照片完整无损恢复，超限则在写入前明确报错拒收）；
  - **PHP 更新回滚中途失败自动撤销**：`lh_updater_rollback()` 在逐个写回文件前先快照目标原有状态，若中途任一文件替换失败立即逆序回撤，绝不留下新旧混合版本。
- **部署、备份与媒体快照保护修复（4 项）**：
  - **独立克隆仓库配置解耦**：Cloudflare 独立副本即使提交过自定义 `wrangler.jsonc`（Worker 名称或 D1/R2 绑定）发生分叉，一键更新也会自动保留本地 `wrangler.jsonc` 并拉取 `upstream/main` 最新代码继续部署；
  - **PHP 大备份导入支持**：网页端备份上传上限放宽至 100 MiB，并在超限时给出明确的 `storage/backups/` 服务端本地恢复指引；
  - **保留历史快照引用的头像与背景图**：PHP 与 Cloudflare 在更换/重置头像或背景后不再立即物理删除仍被存活 `content` 快照引用的旧文件，恢复历史快照不破图；
  - **精确部署 Run 追踪**：利用 GitHub `return_run_details: true` 返回的精确 `workflow_run_id` 锁定本次触发的工作流并核验实际部署步骤结果，杜绝并发串台。

---

## [v1.5.3] - 2026-12-09

**更新级别：`[重要修复]` / `[安全修复]`**

### 改动说明
- **高优先级数据完整性与升级链路修复（5 项）**：
  - **修复 Cloudflare 长文章恢复静默截断**：移除 `worker/src/restore.ts` 中 400,000 字符硬截断，与保存端 `MAX_SINGLE_POST_BYTES`（1.5 MiB）上限完全对齐，超限明确报错绝不静默丢正文；
  - **修复 D1 旧文章迁移中断不再续迁**：`migrateLegacyPostsIfNeeded()` 改用 `lh_posts_staging` 暂存表 + 单事务原子切换，中途失败自动清理暂存且下次读操作可完整续迁；
  - **修复 >20 MiB 文章总量下无法恢复有效备份**：`restore_backup` 覆盖前对超限文章自动切分为多个 `posts_delta` 增量快照块并支持按块恢复；
  - **修复 PHP 在线更新回滚静默跳过缺失文件导致新旧混用**：`lh_updater_rollback()` 改为两阶段校验——先确认整份备份源文件齐全可读后再原子覆盖，且清理新增文件延后到旧文件写回成功之后；
  - **修复 Cloudflare 独立仓库升级因工作流变更权限受阻**：解耦上游合并部署与可选推回仓库（支持可选 `UPSTREAM_SYNC_TOKEN`），即使含 `.github/workflows/*` 变更也不会阻断部署。
- **体验与可靠性完善（3 项）**：
  - 统一更新中心备份提醒为「内容 JSON 备份（不含 R2 / uploads 媒体文件）」；
  - 修复 PHP JSON 模式 `lh_write_kinds_atomic()` 在后续栏目写入失败时被中途裁剪丢失既有 40 条快照的问题（裁剪延后至整次原子写入全部成功后执行）；
  - `workflow_dispatch` 缺失部署密钥时直接报错失败，后台轮询精确跟踪本次触发的 `run_id` 及 `Deploy Worker with Wrangler` 步骤实际执行结果，彻底消除误报成功。

---

## [v1.5.2] - 2026-12-09

**更新级别：`[重要更新]`**

### 改动说明
- **在线更新中心全面升级**：
  - 支持读取上游多个版本发布记录，在后台直观呈现**「当前版本 → 最新版本」跨越版本的完整改动报告**与源码对比链接；
  - 新增 **安全/重要更新风险分级提示**（安全漏洞修复标红提醒、重要数据安全/Bug 修复标橙提醒），明确标注是否强烈建议更新；
  - 新增更新前 **「一键生成整站数据备份」** 快捷按钮（生成后可直接下载 JSON 备份文件），无需切换到备份页签；
  - GitHub 发版流水线（`.github/workflows/release.yml`）自动提取本文件中的对应版本说明作为正式 Release 报告。
- **VRChat 实时状态显示优化**：
  - 当存在自定义状态文字且非离线状态时，状态灯后方直接展示自定义状态名（例如直接显示自定义短语替代默认的「可以问我」「在线」），并支持超长状态文本自动缩放与两行省略保护，消除重复状态描述。
- **前台联系页 UI 修复**：
  - 修复公开联系页底部「最近回复（Recent Replies）」玻璃卡片因缺少内边距与溢出裁剪导致标题及徽章贴边或溢出卡片外框的问题。

---

## [v1.5.1] - 2026-12-09

**更新级别：`[安全修复]` / `[重要修复]`**

### 改动说明
- **Cloudflare Workers 运行时关键修复**：
  - 修复网易云音乐接口集成测试/同步时因 `fetch(..., { redirect: 'error' })` 抛出 `Invalid redirect value` 错误的问题，改为 `redirect: 'manual'` 配合显式拦截 `3xx` 重定向，兼顾 SSRF 安全与 Workers 兼容性。
- **数据安全与恢复加固（Round 5 P1 修复 4 项）**：
  - **大批量文章恢复原子化**：新增 D1 暂存表 `lh_posts_staging`，79 篇及以上大规模恢复先落入暂存表再在单事务内切换，中途失败不影响现有线上文章；
  - **>20 MiB 文章管理防死锁**：当文章总量超过 20 MiB 时，保存/删除自动降级生成 `posts_delta` 增量变更快照，不再阻塞删文腾空间，并支持增量快照按篇合并恢复；
  - **PHP 更新回滚彻底清理新增文件**：PHP 在线更新在 `manifest.json` 中记录 `added_files`，回滚旧版本时同步清理新版本引入的文件与空目录；
  - **照片墙历史快照防挤出误删**：PHP 照片清理改查全量 `photos` 类别快照，避免其它板块历史超过 100 条时把旧相册快照挤出列表导致旧图误删。
- **部署与上传体验优化（P2 修复 4 项）**：
  - 在线一键更新兼容通过 Deploy to Cloudflare 按钮生成的独立克隆仓库（自动走 Workflow `sync_upstream=true` 拉取上游）；
  - PHP 批量传图按 `max_file_uploads` 与体积双重分批，清晰提示漏传明细；
  - 补全 `docs/php-deploy.md` Nginx `Host` 反代配置，对齐 PWA `offline.html` 离线范围说明。

---

## [v1.5.0] - 2026-12-09

**更新级别：`[重要更新]`**

### 改动说明
- **在线更新中心上线（Cloudflare Serverless & PHP 双模式）**：
  - 支持 Cloudflare 后台一键同步上游仓库并触发 GitHub Actions 自动构建重部署，开启 `keep_vars: true` 保护控制台文本变量、保留 D1 与 R2 全部数据，并内置 GitHub API 匿名限流免配额回退检测；
  - 支持传统 PHP 服务器检查、SHA-256 校验拉取官方 Release、手动上传 `.zip`、`.php` 语法预检以及回滚（默认由 `ENABLE_WEB_UPDATER=true` 开关保护）。
- **图片上传自适应压缩与限制反馈**：后台传图支持前端超限自动缩放压缩，并精确识别 PHP `upload_max_filesize` 超限提示。
- **隐私与展示开关扩展**：新增联系方式按字段显隐开关、友链总开关与单条开关、28+ 社交/开发平台图标可视化点选。
- **音乐默认音量与语言切换**：背景音乐新增自动播放开关与默认音量控制（默认 30%），全站新增 简体中文 / English / 日本語 三语切换器。

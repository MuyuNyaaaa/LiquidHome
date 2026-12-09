# Cloudflare 无服务器（Serverless）一键部署指南

借助 **Cloudflare Workers Static Assets + D1（免费 SQLite）+ R2（免费对象存储）**，你可以实现 **0 元/月、无需购买 VPS、无需安装 PHP/MySQL/1Panel**，约 2–3 分钟即可拥有完整功能的个人主页（含后台编辑、文章、照片墙、留言审核、好感度与 VRChat 实时同步）。

---

## 一、一键部署流程（推荐小白使用）

1. **点击一键部署按钮**（前往项目首页 `README.md` 点击 **Deploy to Cloudflare**），按提示登录并授权你的 **GitHub** 与 **Cloudflare** 账号。
   > 如果是第一次使用 Cloudflare R2，需要在 Cloudflare 控制台的 R2 页面勾选同意免费额度条款（不会产生费用，个人主页 10GB/月空间 + 免出站流量费）。
2. **等待自动建库与发布（约 1–2 分钟）**：
   - Cloudflare 会自动克隆仓库到你的 GitHub 账号下，并根据 `wrangler.jsonc` 自动创建 D1 数据库 `liquidhome-db` 和 R2 存储桶 `liquidhome-media` 并完成构建部署。
3. **完成网页初始化安装**：
   - 在 Worker 的 **Settings → Variables and Secrets** 添加 Secret `INSTALL_TOKEN`。请使用密码管理器生成至少 32 个随机字符，部署允许的最小长度为 16 个字符。
   - 部署成功后打开分配的网址 + `/admin/install.php`（例如 `https://你的站点/admin/install.php`）。
   - 填写安装密钥、站点名称、管理员账号与密码。安装完成后可从 Worker 设置中移除 `INSTALL_TOKEN`。

部署自动化也可以在上线前配置 `ADMIN_USERNAME` 和 Secret `ADMIN_PASSWORD`。首次访问后台时会使用这组凭据初始化并导入示例内容。安装完成后可移除这两个部署变量。

---

## 二、强烈建议：绑定自己的域名（提升国内直连体验）

Cloudflare 免费赠送的 `*.workers.dev` 子域名在中国大陆部分地区网络较慢或可能被阻断，因此**建议绑定自己的个人域名**：

1. 在 Cloudflare 添加并托管你的域名 DNS（或把子域名解析到 Cloudflare）。
2. 打开 **Cloudflare 控制台 -> Workers & Pages -> `liquid-home` -> 设置（Settings）-> 域与路由（Domains & Routes）**。
3. 点击 **添加 -> 自定义域（Custom domain）**，填入例如 `home.你的域名.com`，Cloudflare 会自动签发免费 HTTPS 证书，通常 1 分钟生效。

> [!TIP]
> **没有个人域名？** 本项目同时提供 **[https://kipfel.fans](https://kipfel.fans)** 免费二级域名自助分发（凭 GitHub 账号每人可免费申领 **1 个** `你的名字.kipfel.fans`，支持原版与二改）。
> 需注意由于 Cloudflare 平台禁止跨账号直接 `CNAME` 指向 `*.workers.dev`（会触发 Error 1014），`kipfel.fans` 更适合改用 **[服务器 / Docker / 1Panel 部署](php-deploy.md)** 或其他支持自定义域名的托管平台时绑定；使用 Cloudflare Workers 模式仍需绑定托管在自己 Cloudflare 账号下的域名。

---

## 三、环境变量（在 Cloudflare Worker 控制台设置）

在 Worker **Settings → Variables and Secrets** 中添加：

| 变量名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `INSTALL_TOKEN` | Secret | 网页初始化必填，至少 16 个字符 |
| `ADMIN_USERNAME` | Text | 自动初始化管理员账号，3–40 位字母、数字、下划线、句点或连字符 |
| `ADMIN_PASSWORD` | Secret | 自动初始化管理员密码，8–1024 个字符，需与 `ADMIN_USERNAME` 一起设置 |
| `APP_SECRET` | Secret | 自定义 HMAC 签名密钥（至少 32 位）；留空则自动生成并安全存于 D1 |
| `RESEND_API_KEY` | Secret | Resend 邮件 API Key（也可直接在后台「邮件通知」卡片里可视化填写） |
| `RESEND_FROM_EMAIL` | Text | 已在 Resend 验证域名下的发件人邮箱 |
| `VRC_INGEST_SECRET` | Secret | VRChat 状态推送密钥（也可直接在后台「媒体与状态」里一键生成） |
| `APP_TIMEZONE` | Text | 默认 `Asia/Shanghai` |

---

## 四、邮件通知与 VRChat 实时同步说明

1. **邮件通知（替代传统 SMTP）**：
   - Cloudflare Workers 边缘节点出于反垃圾邮件策略屏蔽了传统 465/587 SMTP 端口，因此无服务器模式已无缝切换为 **[Resend](https://resend.com) HTTP 邮件 API**（免费版每月 3,000 封，个人站点绰绰有余）。
   - 登录后台 -> **邮件通知**，直接填入 Resend API Key 和发件人邮箱即可用于留言回复通知与 VRChat Cookie 失效告警。
2. **VRChat 实时状态联动**：
   - Cloudflare 版内置了 100% 协议兼容的 `/admin/vrc-ingest.php` 与 `/admin/vrc-status.php`。
   - 你只需在 `vrc-cloud-bridge`（或 VRCX 本地脚本）配置里，把目标网址改成你绑定好的 Cloudflare 自定义域名 + 后台生成的 `VRC Bridge 密钥` 即可正常工作。

整站内容 JSON 备份存于绑定的私有 R2（不含媒体文件；上传的图片/媒体独立保存于 R2 存储桶）。请保持 R2 存储桶的公开访问关闭。后台可下载最近 20 份内容 JSON 备份，每份最大 20 MiB。

---

## 五、后台一键在线更新与自动部署（可选）

使用 Cloudflare 无服务器部署时，你无需登录服务器手动解压或覆盖文件。你可以直接进入网页后台 **安全与维护 → 在线更新** 检查上游最新版本；如需在后台点击按钮**一键同步上游仓库并触发 Cloudflare 自动重部署**，只需完成下面三步：

1. **确认你拥有自己的 GitHub 仓库副本**：
   - 使用官方 **Deploy to Cloudflare** 按钮部署时，Cloudflare 会在你的 GitHub 下生成一个**独立克隆仓库**（非 GitHub Fork）；如果是自己在 GitHub 点击 Fork，则是 **Fork 仓库**。两者均支持后台一键更新（Fork 仓库由 GitHub API 直接 `merge-upstream`；独立克隆仓库通过下方第 2 步的 `.github/workflows/deploy-cloudflare.yml` 在 Actions 中自动同步上游最新代码，即使你在本地自定义并提交过 `wrangler.jsonc` 中的 Worker 名称或 D1/R2 绑定，工作流也会自动保留你的 `wrangler.jsonc` 并继续完成部署）。
   - 如果你的独立克隆仓库是在旧版本时创建的，建议先手动把本仓库最新版 `.github/workflows/deploy-cloudflare.yml` 同步一次到你的仓库，之后即可全自动一键升级。
2. **给 GitHub 仓库配置自动化部署密钥**：
   - 打开你自己的 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret**：
     - 添加 `CLOUDFLARE_API_TOKEN`（在 Cloudflare 控制台 → `My Profile → API Tokens` 使用 **Edit Cloudflare Workers** 模板生成）。
     - （可选，多账号时必填）添加 `CLOUDFLARE_ACCOUNT_ID`（你的 Cloudflare 账号 ID）。
     - （独立克隆仓库可选）如需在遇到 `.github/workflows/*` 更新时也一并把工作流改动写回你的仓库 `main` 分支，可补充一个具备 `Contents: Read and write` 与 `Workflows: Read and write` 权限的 PAT 到 `UPSTREAM_SYNC_TOKEN`；未配置时系统依然会正常部署上游最新代码，不会阻断升级。
   - 配置后，每次仓库推送代码或被工作流触发时，[`.github/workflows/deploy-cloudflare.yml`](../.github/workflows/deploy-cloudflare.yml) 会自动执行 `npm run cf:prepare && npx wrangler deploy`。
3. **（可选）打通网页后台一键触发按钮**：
   - 前往 GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens**，创建一个只授权该仓库以下权限的 Token：
     - **Contents**：`Read and write`（用于自动同步上游最新提交）
     - **Actions**：`Read and write`（用于触发并查询部署工作流进度）
   - 回到 Cloudflare Worker 控制台 → **Settings → Variables and Secrets** 添加：
     - `GITHUB_REPO`（Text）：填你的仓库名，例如 `你的用户名/LiquidHome`
     - `GITHUB_UPDATE_TOKEN`（Secret）：填入上面生成的 GitHub Token
   - 如不配置第 3 步，也可随时在 GitHub 仓库首页点一次 **Sync fork → Update branch**，或使用 **Deploy to Cloudflare** 关联的 GitHub 自动构建触发更新。

> 💡 **静态资源构建与数据安全说明**：后台触发更新只会更新代码与静态前端资产，**D1 数据库与 R2 存储桶中的文章、图片、配置和管理员账号密码都会完整保留**，无需任何手动迁移操作。

---

## 六、本地开发与端到端测试

```bash
npm install
npm run cf:dev     # 启动本地 Cloudflare Workers + D1 + R2 沙盒环境
npm run cf:e2e     # 运行全流程无服务器端到端自动化验证
npm run cf:deploy  # 手动部署到 Cloudflare
```

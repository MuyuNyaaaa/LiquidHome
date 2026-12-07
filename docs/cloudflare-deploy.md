# Cloudflare 无服务器（Serverless）一键部署指南

借助 **Cloudflare Workers Static Assets + D1（免费 SQLite）+ R2（免费对象存储）**，你可以实现 **0 元/月、无需购买 VPS、无需安装 PHP/MySQL/1Panel**，约 2–3 分钟即可拥有完整功能的个人主页（含后台编辑、文章、照片墙、留言审核、好感度与 VRChat 实时同步）。

---

## 一、一键部署流程（推荐小白使用）

1. **点击一键部署按钮**（前往项目首页 `README.md` 点击 **Deploy to Cloudflare**），按提示登录并授权你的 **GitHub** 与 **Cloudflare** 账号。
   > 如果是第一次使用 Cloudflare R2，需要在 Cloudflare 控制台的 R2 页面勾选同意免费额度条款（不会产生费用，个人主页 10GB/月空间 + 免出站流量费）。
2. **等待自动建库与发布（约 1–2 分钟）**：
   - Cloudflare 会自动克隆仓库到你的 GitHub 账号下，并根据 `wrangler.jsonc` 自动创建 D1 数据库 `liquidhome-db` 和 R2 存储桶 `liquidhome-media` 并完成构建部署。
3. **完成网页初始化安装**：
   - 部署成功后打开分配的网址 + `/admin/install.php`（例如 `https://你的站点/admin/install.php`）。
   - 填写站点名称、管理员账号与密码（建议开启「导入开源示例内容」），提交即可直接进入后台管理！

---

## 二、强烈建议：绑定自己的域名（提升国内直连体验）

Cloudflare 免费赠送的 `*.workers.dev` 子域名在中国大陆部分地区网络较慢或可能被阻断，因此**建议绑定自己的个人域名**：

1. 在 Cloudflare 添加并托管你的域名 DNS（或把子域名解析到 Cloudflare）。
2. 打开 **Cloudflare 控制台 -> Workers & Pages -> `liquid-home` -> 设置（Settings）-> 域与路由（Domains & Routes）**。
3. 点击 **添加 -> 自定义域（Custom domain）**，填入例如 `home.你的域名.com`，Cloudflare 会自动签发免费 HTTPS 证书，通常 1 分钟生效。

---

## 三、可选环境变量（在 Cloudflare Worker 控制台设置）

在 Worker **Settings -> Variables and Secrets** 中按需添加（均为可选）：

| 变量名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `INSTALL_TOKEN` | Secret | 安装保护口令；设置后访问 `/admin/install.php` 时必须输入对应口令，防止抢注 |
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

---

## 五、本地开发与端到端测试

```bash
npm install
npm run cf:dev     # 启动本地 Cloudflare Workers + D1 + R2 沙盒环境
npm run cf:e2e     # 运行全流程无服务器端到端自动化验证
npm run cf:deploy  # 手动部署到 Cloudflare
```

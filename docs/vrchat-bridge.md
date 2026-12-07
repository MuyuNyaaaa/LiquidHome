# VRChat 状态桥接指南

LiquidHome 的首页支持展示你的 VRChat 在线状态、所在世界、今日在线时长、**近 30 天在线热力图**与 **常去公开世界排行**，并支持后台精细化开关控制（临时隐身、私密房自动脱敏、新好友同步入队与异常邮件告警）。

为了不将你的 VRChat 账号密码或 Cookie 暴露给 PHP Web 服务，系统采用 **「独立端采集 + HMAC-SHA256 验签推送」** 架构，推荐优先使用云端 Docker 容器部署。

---

## 方式一：1Panel / Docker 云端容器监控（推荐 · 本地电脑零软件）

源码位于仓库根目录 [`vrc-cloud-bridge/`](../vrc-cloud-bridge/README.md)：

1. 登录 LiquidHome 后台 **「音乐与状态联动 → VRChat 状态 Bridge」**，生成并保存 64 位共享密钥，按需勾选展示与隐私开关。
2. 将 `vrc-cloud-bridge/` 上传至服务器，复制 `.env.example` 为 `.env` 填入 `LH_ENDPOINT` 与 `LH_SECRET`，使用 `docker compose up -d --build`（或 1Panel「容器 → 编排」）启动。
3. 在容器终端执行一次交互登录（仅存 `0600` 权限 Cookie，不落盘密码）：
   ```bash
   python bridge.py login
   ```
   主进程自动热加载新 Cookie 并以低频合规方式推送状态（默认 120 秒轮询、离线保持心跳防 `stale`）。
4. 在站点后台显式打开「VRChat 公开展示」，并选择要公开的资料。临时隐身期间公开接口隐藏最近更新时间、在线时长、热力图和世界排行。

升级现有站点时，请在同一次部署中升级服务端、桥接容器和本地导入脚本。服务端仅接受下文的新签名格式。旧的世界排行没有每次访问的隐私来源，升级后会自动停止展示，之后从新的公开访问开始统计。每日时长历史仍保留。可以使用新版 VRCX 脚本重新导入明确公开的世界排行。若从曾复制密钥到 D1 的旧 Worker 部署移除 `VRC_INGEST_SECRET`，也需要在后台轮换桥接密钥，以撤销 D1 中可能保留的旧值。

---

## 方式二：自行接入 / 本地桥接器推送规范

### 1. 实时状态推送

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php`
- 直接请求最终 HTTPS 网址。若项目部署在子目录，签名应使用带该前缀的实际 URL 路径。
- **请求头**
  - `Content-Type: application/json`
  - `X-VRC-Timestamp`: 当前 Unix 秒级时间戳（允许 ±300 秒偏差）
  - `X-VRC-Nonce` 为每次请求生成的随机 16 字节，以 32 位小写十六进制表示
  - `X-VRC-Signature` 为 HMAC-SHA256，使用共享密钥和以下签名输入，输出 64 位小写十六进制

签名输入为一行版本号 `LH-VRC-2`、一行方法 `POST`、一行请求路径（不含查询字符串）、一行 `action`（缺省时为 `status`）、一行时间戳和一行 nonce。各行末尾均为 LF（`\n`）。最后直接追加原始请求体字节。

- **请求体示例**：

```json
{
  "display_name": "YourName",
  "status": "join me",
  "instance_privacy": "public",
  "status_description": "Chilling",
  "world_label": "Example World",
  "avatar_url": "https://example.com/avatar.png",
  "session_seconds": 1800,
  "today_seconds": 7200,
  "ttl_seconds": 240
}
```

> 公开状态和世界排行仅使用 `public` 或 `group_public` 的世界名称。好友 Plus、好友、邀请、私密和未知类型会显示脱敏占位文案或留空。

### 2. 新好友待整理推送（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=sync_friends`
- **请求体**：`{"friends": [{"id": "usr_xxx", "display_name": "FriendName"}]}`
- 桥接端默认不开启好友拉取和上传。明确同意同步好友 ID 和名称后，同时设置桥接端 `FRIEND_SYNC_INTERVAL_SECONDS` 和站点后台「云端发现新好友自动加入待整理队列」。站点会跳过已有记录和已忽略的好友。

### 3. 异常 / Cookie 失效告警（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=alert`
- **请求体**：`{"type": "auth_expired", "message": "Cookie 已失效，请重新登录"}`（`type` 支持 `auth_expired`、`sync_error`、`recovered`）。开启后台 SMTP 邮件提醒开关后，同一类型每 12 小时最多自动发信一次。

### 4. 从 VRCX 补导历史热力图与世界足迹（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=import_history`
- **请求体**：`{"mode": "merge", "daily_history": {"2026-12-01": 7200}, "world_stats": {"Example World": {"visits": 3, "seconds": 5400}}}`
- 仓库自带零依赖本地只读脚本 [`vrc-cloud-bridge/import_vrcx.py`](../vrc-cloud-bridge/import_vrcx.py)。先用 `python import_vrcx.py --dry-run` 预览近 60 天每日总在线时长和公开世界 Top 5。自定义导入器只应在 `world_stats` 中提交能确认公开的世界。

> 安全提醒：切勿将共享密钥提交到公开代码仓库；`avatar_url`、`cover_url` 等链接仅接受合法的 `http://` 或 `https://` 地址。

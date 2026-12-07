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

---

## 方式二：自行接入 / 本地桥接器推送规范

### 1. 实时状态推送

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php`
- **请求头**：
  - `Content-Type: application/json`
  - `X-VRC-Timestamp`: 当前 Unix 秒级时间戳（允许 ±300 秒偏差）
  - `X-VRC-Signature`: `HMAC-SHA256(key=共享密钥, message="{X-VRC-Timestamp}.{原始请求体}")` 的小写十六进制字符串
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

> - `instance_privacy` 支持：`public`、`group_public`、`friends_plus`、`friends`、`invite_plus`、`invite`、`private`、`offline`。仅公开房会进入首页热力图下的公开世界排行，私密房可在后台一键脱敏显示。

### 2. 新好友待整理推送（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=sync_friends`
- **请求体**：`{"friends": [{"id": "usr_xxx", "display_name": "FriendName"}]}`
- 仅当后台开启「云端发现新好友自动加入待整理队列」时接收，已存在好感度名单或已忽略的好友自动跳过，绝不自动公开。

### 3. 异常 / Cookie 失效告警（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=alert`
- **请求体**：`{"type": "auth_expired", "message": "Cookie 已失效，请重新登录"}`（`type` 支持 `auth_expired`、`sync_error`、`recovered`）。开启后台 SMTP 邮件提醒开关后，同一类型每 12 小时最多自动发信一次。

### 4. 从 VRCX 补导历史热力图与世界足迹（可选）

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php?action=import_history`
- **请求体**：`{"mode": "merge", "daily_history": {"2026-12-01": 7200}, "world_stats": {"Example World": {"visits": 3, "seconds": 5400}}}`
- 仓库自带零依赖本地只读脚本 [`vrc-cloud-bridge/import_vrcx.py`](../vrc-cloud-bridge/import_vrcx.py)，支持先执行 `python import_vrcx.py --dry-run` 预览本机 VRCX 近 60 天在线时长与公开世界 Top 5（默认自动跳过私密/邀请房），再一键签名导入网站。

> 安全提醒：切勿将共享密钥提交到公开代码仓库；`avatar_url`、`cover_url` 等链接仅接受合法的 `http://` 或 `https://` 地址。

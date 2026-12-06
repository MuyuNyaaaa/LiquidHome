# VRChat 状态桥接指南

LiquidHome 的首页支持展示你的 VRChat 在线状态、所在世界与今日在线时长。为了不将你的 VRChat 账号 Cookie 暴露在公网服务器上，系统采用 **「本地推送 + 服务端 HMAC 验签」** 架构。

## 1. 在后台设置共享密钥

1. 登录 LiquidHome 管理后台，进入 **「音乐与状态联动」 → 「VRChat 状态 Bridge」**。
2. 点击 **「随机生成」** 产生 64 位共享密钥并保存。
   - 也可以在 `.env` 中通过环境变量 `VRC_INGEST_SECRET` 注入，或设置 `VRC_INGEST_CONFIG` 指向外部 PHP 配置文件。

## 2. 推送接口规范

- **接口地址**：`POST https://你的域名/admin/vrc-ingest.php`
- **请求头**：
  - `Content-Type: application/json`
  - `X-VRC-Timestamp`: 当前 Unix 秒级时间戳（允许 ±300 秒偏差）
  - `X-VRC-Signature`: `HMAC-SHA256(key=共享密钥, message="{X-VRC-Timestamp}.{原始请求体}")` 的小写十六进制字符串
- **请求体示例**：

```json
{
  "display_name": "YourName",
  "status": "active",
  "status_description": "Chilling",
  "world_label": "Example World",
  "avatar_url": "https://example.com/avatar.png",
  "session_seconds": 1800,
  "today_seconds": 7200,
  "ttl_seconds": 30
}
```

> 安全提醒：切勿将共享密钥提交到公开代码仓库；`avatar_url`、`cover_url` 等链接仅接受合法的 `http://` 或 `https://` 地址。

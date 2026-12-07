# 网易云音乐接口联动指南

如果你希望在主页音乐播放器中直接展示自己的网易云音乐歌单，可以配合开源的 `NeteaseCloudMusicApi` 服务使用。

## 1. 部署音乐接口服务

若使用 `docker-compose.yml` 部署 LiquidHome，只需取消 `docker-compose.yml` 中 `netease-api` 服务的注释并重新执行：

```bash
docker compose up -d
```

## 2. 在后台完成绑定

1. 登录 LiquidHome 管理后台，进入 **「音乐与状态联动」 → 「网易云音乐联动」**。
2. 填写接口地址（使用同编排容器时填写 `http://netease-api:3000`），点击 **「连接测试」**。
3. 点击 **「生成扫码二维码」**，使用网易云音乐 App 扫码确认登录。
4. 点击 **「刷新歌单」**，勾选要公开展示的歌单并开启公开展示即可。

## 安全边界说明

- 网易云登录 Cookie 仅存储在 Web 根外的 `storage/netease.json`，不会暴露给任何前台访问者。
- 后端默认始终阻止接口请求指向云元数据网段（`169.254.0.0/16`、`fe80::/10`）。
- 如果你的站点运行在多租户共享环境且不连接内网容器，建议在 `.env` 中设置 `ALLOW_PRIVATE_NETEASE_ENDPOINT=false`，以禁止连接内网地址并仅允许公网 HTTPS 服务。
- Cloudflare Workers 版要求扫码和携带账号凭据的请求使用 HTTPS，并拒绝上游重定向。Worker 使用 Cloudflare 的网络解析，无法固定 DNS 解析结果。请使用你控制的上游域名，并保持私网访问开关关闭，除非部署环境确实需要连接可信的私网服务。

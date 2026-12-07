# LiquidHome VRChat 云端监控容器（适用 1Panel / Docker Compose）

彻底告别在本地电脑挂后台 `.exe`，把轻量化 Python 监控服务直接部署在你的 **1Panel / Docker 服务器**上：

- **本机零进程**：支持 Quest 一体机、换电脑玩或不开主机时同样不掉线、不 `stale`。
- **不存明文密码**：仅通过一次性交互登录保存 `auth` / `twoFactorAuth` Cookie（`0600` 权限存在 `./data/session.json`）。
- **低频合规防风控**：默认每 **120 秒**（强制最低 60 秒）轮询一次，世界与群组信息自动内存缓存。
- **隐私分级推送**：自动识别 `public` / `friends+` / `invite` / `private` 房间类型，配合网站后台一键对私密房脱敏隐藏。
- **效率联动**：可选低频同步新加的 VRChat 好友到网站后台「待整理好感度队列」；Cookie 失效时自动触发网站 SMTP 邮件提醒。

---

## 1Panel 保姆级部署步骤

1. 在 LiquidHome 网站后台 **「音乐与状态联动 → VRChat 状态 Bridge」** 点击 **「随机生成」** 并 **「保存密钥」**。
2. 将 `vrc-cloud-bridge/` 目录上传到服务器（例如 `/opt/1panel/apps/vrc-cloud-bridge/`），在同级目录复制配置并确认 `data/` 目录权限（容器以非 root 用户 `UID 10001` 运行）：
   ```bash
   cp .env.example .env
   mkdir -p data && chown -R 10001:10001 data && chmod 700 data
   ```
   编辑 `.env`，填写你的网站接收地址 `LH_ENDPOINT`（如 `https://你的域名/admin/vrc-ingest.php`）和刚才保存的 `LH_SECRET`。（如果在 1Panel 文件管理中不便执行 `chown`，可将 `data` 文件夹权限设为 `0777`。）
3. 打开 **1Panel → 容器 → 编排 → 创建编排**：
   - 将 `docker-compose.yml` 粘贴进去（或选择目录中的 `docker-compose.yml`），点击确认自动构建并启动容器。
4. 进入该容器的 **终端**，执行一次交互登录（按提示输入 VRChat 账号、密码与 2FA 邮件/动态验证码）：
   ```bash
   python bridge.py login
   ```
   登录成功后无需重启容器，守护进程会自动热加载 Cookie 并开始向首页实时推送状态！

> **补充指令**：
> - 单次手动测试推送：`python bridge.py once`
> - 脱敏诊断原始状态与解析结果：`python bridge.py debug`
> - 若服务器已有代理出口：在 `.env` 中取消 `HTTPS_PROXY` 注释并填入代理地址后重建容器。

---

## 从本地 VRCX 一键补导近 60 天历史热力图（可选）

如果电脑上平时开着 **VRCX**，可以直接运行同目录的零依赖脚本 `import_vrcx.py`（仅使用 Python 标准库），只读扫描本地 `VRCX.sqlite3`，将近 60 天每日在线时长与公开世界排行聚合后签名推送到网站（默认自动剔除私密/邀请房）：

```bash
# 1. 先本地只读预览统计结果（不上传）
python import_vrcx.py --dry-run

# 2. 确认无误后推送到网站（也可以把 LH_ENDPOINT / LH_SECRET 写入 .env 省略参数）
python import_vrcx.py --endpoint https://你的域名/admin/vrc-ingest.php --secret 你的64位密钥
```

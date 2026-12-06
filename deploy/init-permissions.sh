#!/bin/sh
# 1Panel / 宝塔 / 传统 Linux 主机目录权限初始化脚本
# 用法：sudo sh deploy/init-permissions.sh www-data
set -eu

WEB_USER="${1:-www-data}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "正在初始化 LiquidHome 目录权限（Web 用户: $WEB_USER）..."

mkdir -p "$PROJECT_DIR/storage" "$PROJECT_DIR/public/uploads"

# 代码与公开静态文件收紧为 755/644，绝不使用 0777
find "$PROJECT_DIR/app" "$PROJECT_DIR/public" -type d -exec chmod 755 {} +
find "$PROJECT_DIR/app" "$PROJECT_DIR/public" -type f -exec chmod 644 {} +

chown -R "$WEB_USER:$WEB_USER" "$PROJECT_DIR/storage" "$PROJECT_DIR/public/uploads"
chmod 750 "$PROJECT_DIR/storage"
chmod 755 "$PROJECT_DIR/public/uploads"

echo "权限初始化完成！请确保 Web 站点的运行目录指向：$PROJECT_DIR/public"
echo "随后打开浏览器访问 https://你的域名/admin/install.php 完成安装。"

<?php
declare(strict_types=1);

/**
 * 项目根目录安全引导页
 * 如果部署时误将项目根目录（而非 public/）设为了网站运行目录，
 * 本文件会阻止暴露目录结构，并提示正确的安全配置方法。
 */

http_response_code(403);
header('Content-Type: text/html; charset=utf-8');
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>请将网站运行目录指向 public/ - LiquidHome</title>
    <style>
        body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: system-ui, -apple-system, "Microsoft YaHei", sans-serif; background: linear-gradient(135deg, #cfc8f5, #e6e3f2, #b9c1e2); color: #141428; }
        .card { max-width: 560px; padding: 30px; border-radius: 24px; background: rgba(255, 255, 255, .72); backdrop-filter: blur(20px); border: 1px solid rgba(255, 255, 255, .9); box-shadow: 0 20px 50px rgba(40, 40, 100, .14); }
        h1 { margin: 0 0 12px; font-size: 22px; }
        p { margin: 0 0 12px; line-height: 1.65; color: #34345a; }
        code { padding: 2px 7px; border-radius: 6px; background: rgba(20, 20, 40, .08); font-family: ui-monospace, monospace; }
        a { display: inline-block; margin-top: 8px; padding: 10px 18px; border-radius: 999px; background: #e0325b; color: #fff; text-decoration: none; font-weight: 600; }
    </style>
</head>
<body>
    <main class="card">
        <h1>请将网站运行目录指向 <code>public/</code></h1>
        <p>为了保证数据库凭据、应用密钥与上传目录的隔离安全，LiquidHome 要求将 Web 服务器的根目录（DocumentRoot / 运行目录）设置为本项目下的 <code>public</code> 子目录。</p>
        <p>调整完成后，再通过 <code>https://你的域名/admin/install.php</code> 启动网页一键安装向导。</p>
        <a href="public/admin/install.php">若为本地测试，点击前往安装向导 →</a>
    </main>
</body>
</html>

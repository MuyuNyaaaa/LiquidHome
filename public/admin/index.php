<?php
declare(strict_types=1);

/**
 * Liquid Glass 管理后台登录页
 */

require_once __DIR__ . '/../../app/bootstrap.php';

if (!lh_is_installed()) {
    header('Location: install.php');
    exit;
}

if (lh_is_logged_in()) {
    header('Location: dashboard.php');
    exit;
}

lh_session_start();
$csrf = lh_csrf_token();
$content = lh_public_content();
$siteName = (string) ($content['site_name'] ?? 'LiquidHome');
$avatar = (string) ($content['avatar'] ?? 'assets/avatar-default.svg');
$avatarSrc = strpos($avatar, 'http') === 0 ? $avatar : '../' . ltrim($avatar, '/');
$errorMsg = '';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $isAjax = stripos((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false;
    try {
        lh_origin_check();
        $token = (string) ($_POST['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        if (!lh_verify_csrf($token)) {
            throw new InvalidArgumentException('安全令牌已失效，请刷新页面后重试。');
        }
        $username = trim((string) ($_POST['username'] ?? ''));
        $password = (string) ($_POST['password'] ?? '');
        $res = lh_login($username, $password);
        if ($res['success']) {
            if ($isAjax) {
                lh_json_response(['success' => true, 'redirect' => 'dashboard.php']);
            }
            header('Location: dashboard.php');
            exit;
        }
        $errorMsg = $res['message'];
    } catch (Throwable $e) {
        $errorMsg = $e->getMessage();
    }
    if ($isAjax) {
        lh_json_response(['success' => false, 'message' => $errorMsg], 401);
    }
}
$pageNonce = lh_admin_page_nonce();
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>登录后台 - <?= lh_escape($siteName) ?></title>
    <link rel="icon" href="../assets/app-icon.svg" type="image/svg+xml">
    <script nonce="<?= lh_escape($pageNonce) ?>">(function(r){try{var d=localStorage.getItem('gScheme')==='dark';r.setAttribute('data-g-scheme',d?'dark':'light');}catch(e){r.setAttribute('data-g-scheme','light');}})(document.documentElement);</script>
    <link rel="stylesheet" href="../style/glass-tokens.css?v=1.0.0">
    <link rel="stylesheet" href="../style/admin-glass.css?v=1.0.0">
</head>
<body>
    <div class="lh-bg" aria-hidden="true"></div>
    <main class="lh-auth-shell">
        <section class="lh-glass lh-auth-card">
            <div class="lh-auth-top">
                <a class="lh-brand-pill" href="../index.html">
                    <img src="<?= lh_escape($avatarSrc) ?>" alt="<?= lh_escape($siteName) ?>">
                    <span><?= lh_escape($siteName) ?></span>
                </a>
                <button type="button" class="lh-btn lh-btn-sm" id="schemeToggle">切换明暗</button>
            </div>
            <h1 class="lh-auth-title">管理控制台</h1>
            <p class="lh-auth-sub">同步前台 Liquid Glass 主题体验</p>

            <?php if ($errorMsg !== ''): ?>
                <div class="lh-alert lh-alert-err" role="alert"><?= lh_escape($errorMsg) ?></div>
            <?php endif; ?>

            <form method="post" action="index.php">
                <input type="hidden" name="csrf_token" value="<?= lh_escape($csrf) ?>">
                <div class="lh-field">
                    <label for="loginUser">管理员账号</label>
                    <input class="lh-input" id="loginUser" name="username" type="text" autocomplete="username" required autofocus>
                </div>
                <div class="lh-field">
                    <label for="loginPass">登录密码</label>
                    <input class="lh-input" id="loginPass" name="password" type="password" autocomplete="current-password" required>
                </div>
                <div class="lh-row" style="margin-top: 20px; justify-content: space-between;">
                    <a class="lh-btn" href="../index.html">返回前台</a>
                    <button type="submit" class="lh-btn lh-btn-primary">立即登录</button>
                </div>
            </form>
        </section>
    </main>
    <script nonce="<?= lh_escape($pageNonce) ?>">
    document.getElementById('schemeToggle').addEventListener('click', function () {
        var root = document.documentElement;
        var next = root.getAttribute('data-g-scheme') === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-g-scheme', next);
        try { localStorage.setItem('gScheme', next); } catch (e) {}
    });
    </script>
</body>
</html>

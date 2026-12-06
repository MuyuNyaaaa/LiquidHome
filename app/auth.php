<?php
declare(strict_types=1);

/**
 * 管理员认证、Session 安全、CSRF 校验与登录限流模块
 */

function lh_session_start(): void
{
    if (PHP_SAPI === 'cli' || session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https'
        || (int) ($_SERVER['SERVER_PORT'] ?? 80) === 443;

    session_name('LH_ADMIN_SID');
    session_set_cookie_params([
        'lifetime' => 86400 * 7,
        'path'     => '/',
        'domain'   => '',
        'secure'   => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    @session_start();
}

function lh_is_logged_in(): bool
{
    lh_session_start();
    return !empty($_SESSION['lh_admin_logged_in']) && $_SESSION['lh_admin_logged_in'] === true && !empty($_SESSION['lh_admin_user']);
}

function lh_csrf_token(): string
{
    lh_session_start();
    if (empty($_SESSION['lh_csrf_token']) || !is_string($_SESSION['lh_csrf_token'])) {
        $_SESSION['lh_csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['lh_csrf_token'];
}

function lh_verify_csrf(string $token): bool
{
    lh_session_start();
    $expected = (string) ($_SESSION['lh_csrf_token'] ?? '');
    return $expected !== '' && $token !== '' && hash_equals($expected, $token);
}

function lh_origin_check(): void
{
    $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin === '') {
        return;
    }
    $host = strtolower((string) parse_url($origin, PHP_URL_HOST));
    $port = parse_url($origin, PHP_URL_PORT);
    $authority = $host . ($port ? ':' . $port : '');
    $serverHost = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
    if ($serverHost === '' || $authority !== $serverHost) {
        throw new InvalidArgumentException('跨域请求已被拒绝，请在本站页面中操作。');
    }
}

function lh_require_login_page(): void
{
    if (!lh_is_installed()) {
        header('Location: install.php');
        exit;
    }
    if (!lh_is_logged_in()) {
        header('Location: index.php');
        exit;
    }
}

function lh_require_admin(): void
{
    if (!lh_is_installed()) {
        lh_json_response(['success' => false, 'message' => '系统尚未完成初始化安装。'], 503);
    }
    if (!lh_is_logged_in()) {
        lh_json_response(['success' => false, 'message' => '登录已失效，请重新登录后台。'], 401);
    }
}

function lh_require_admin_write(array $body = []): void
{
    lh_require_admin();
    lh_origin_check();
    $token = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? $body['csrf_token'] ?? $_POST['csrf_token'] ?? '');
    if (!lh_verify_csrf($token)) {
        lh_json_response(['success' => false, 'message' => '安全令牌无效或已过期，请刷新后台页面。'], 403);
    }
}

function lh_login(string $username, string $password): array
{
    if (!lh_is_installed()) {
        return ['success' => false, 'message' => '尚未完成初始化安装，请先访问 install.php。'];
    }
    $rate = lh_rate_check('admin_login', 10, 900);
    if (!$rate['allowed']) {
        lh_append_log('login', '触发登录失败次数保护，已临时锁定', 'failed', $username);
        return ['success' => false, 'message' => '登录尝试过于频繁，请 15 分钟后再试。'];
    }

    $admin = lh_read('admin');
    $storedUser = (string) ($admin['username'] ?? '');
    $storedHash = (string) ($admin['password_hash'] ?? '');
    if ($storedUser === '' || $storedHash === '') {
        return ['success' => false, 'message' => '管理员配置不完整。'];
    }

    $userOk = hash_equals($storedUser, $username);
    $passOk = password_verify($password, $storedHash);
    if (!$userOk || !$passOk) {
        lh_append_log('login', '后台登录失败：用户名或密码错误', 'failed', $username);
        return ['success' => false, 'message' => '用户名或密码错误。'];
    }

    lh_session_start();
    session_regenerate_id(true);
    $_SESSION['lh_admin_logged_in'] = true;
    $_SESSION['lh_admin_user'] = $storedUser;
    $_SESSION['lh_csrf_token'] = bin2hex(random_bytes(32));

    lh_append_log('login', '后台登录成功', 'success', $storedUser);
    return ['success' => true, 'message' => '登录成功。'];
}

function lh_logout(): void
{
    lh_session_start();
    $user = (string) ($_SESSION['lh_admin_user'] ?? 'admin');
    lh_append_log('logout', '退出后台登录', 'success', $user);
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    @session_destroy();
}

function lh_change_password(string $oldPassword, string $newPassword): array
{
    if (strlen($newPassword) < 8) {
        return ['success' => false, 'message' => '新密码长度不能少于 8 位。'];
    }
    $admin = lh_read('admin');
    if (empty($admin['password_hash']) || !password_verify($oldPassword, (string) $admin['password_hash'])) {
        lh_append_log('change_password', '修改密码失败：原密码验证未通过', 'failed');
        return ['success' => false, 'message' => '原密码不正确。'];
    }
    lh_update('admin', static function (array $current) use ($newPassword): array {
        $current['password_hash'] = password_hash($newPassword, PASSWORD_DEFAULT);
        return $current;
    });
    lh_session_start();
    session_regenerate_id(true);
    lh_append_log('change_password', '已更新管理员登录密码', 'success');
    return ['success' => true, 'message' => '密码已修改。'];
}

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
    $isHttps = lh_is_https();

    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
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

function lh_admin_page_nonce(): string
{
    $nonce = base64_encode(random_bytes(24));
    header("Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-{$nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    header('Cache-Control: no-store, max-age=0');
    return $nonce;
}

function lh_is_logged_in(): bool
{
    lh_session_start();
    if (empty($_SESSION['lh_admin_logged_in']) || $_SESSION['lh_admin_logged_in'] !== true || empty($_SESSION['lh_admin_user'])) {
        return false;
    }
    try {
        $admin = lh_read('admin');
        $serverVer = (string) ($admin['session_version'] ?? '');
        $sessVer = (string) ($_SESSION['lh_session_ver'] ?? '');
        if ($serverVer === '' || $sessVer === '' || !hash_equals($serverVer, $sessVer)) {
            $_SESSION = [];
            return false;
        }
        return true;
    } catch (Throwable $e) {
        return false;
    }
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
    $secFetch = strtolower(trim((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')));
    if ($secFetch === 'cross-site') {
        throw new InvalidArgumentException('跨域请求已被拒绝，请在本站页面中操作。');
    }
    $serverHost = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
    $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    $checkUrl = $origin !== '' ? $origin : trim((string) ($_SERVER['HTTP_REFERER'] ?? ''));
    if ($checkUrl === '') {
        throw new InvalidArgumentException('请求缺少同源来源标识，请在本站页面中刷新后重试。');
    }
    $host = strtolower((string) parse_url($checkUrl, PHP_URL_HOST));
    $port = parse_url($checkUrl, PHP_URL_PORT);
    $authority = $host . ($port ? ':' . $port : '');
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

    if ($username === '' || strlen($username) > 120 || $password === '' || strlen($password) > 1024) {
        return ['success' => false, 'message' => '用户名或密码格式不正确。'];
    }

    $normUser = strtolower(trim($username));
    $userScope = 'admin_login_u|' . $normUser;
    $globalUserSub = 'global|' . $normUser;
    if (
        lh_rate_is_blocked('admin_login_ip', 10) ||
        lh_rate_is_blocked($userScope, 8) ||
        lh_rate_is_blocked('admin_login_acct', 20, $globalUserSub)
    ) {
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
        // 仅在登录失败时累加 IP、IP+用户名及全局账号维度计数，并自动续期锁定窗口
        lh_rate_check('admin_login_ip', 10, 900, null, true);
        lh_rate_check($userScope, 8, 900, null, true);
        lh_rate_check('admin_login_acct', 20, 900, $globalUserSub, true);
        lh_append_log('login', '后台登录失败：用户名或密码错误', 'failed', $username);
        return ['success' => false, 'message' => '用户名或密码错误。'];
    }

    lh_rate_clear('admin_login_ip');
    lh_rate_clear($userScope);
    lh_rate_clear('admin_login_acct', $globalUserSub);

    $sessionVer = (string) ($admin['session_version'] ?? '');
    if ($sessionVer === '') {
        $sessionVer = bin2hex(random_bytes(16));
        lh_update('admin', static function (array $cur) use ($sessionVer): array {
            $cur['session_version'] = $sessionVer;
            return $cur;
        });
    }

    lh_session_start();
    session_regenerate_id(true);
    $_SESSION['lh_admin_logged_in'] = true;
    $_SESSION['lh_admin_user'] = $storedUser;
    $_SESSION['lh_session_ver'] = $sessionVer;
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
    if (strlen($oldPassword) > 1024 || strlen($newPassword) > 1024) {
        return ['success' => false, 'message' => '密码长度不能超过 1024 个字符。'];
    }
    $admin = lh_read('admin');
    if (empty($admin['password_hash']) || !password_verify($oldPassword, (string) $admin['password_hash'])) {
        lh_append_log('change_password', '修改密码失败：原密码验证未通过', 'failed');
        return ['success' => false, 'message' => '原密码不正确。'];
    }
    $newSessionVer = bin2hex(random_bytes(16));
    lh_update('admin', static function (array $current) use ($newPassword, $newSessionVer): array {
        $current['password_hash'] = password_hash($newPassword, PASSWORD_DEFAULT);
        $current['session_version'] = $newSessionVer;
        return $current;
    });
    lh_session_start();
    session_regenerate_id(true);
    $_SESSION['lh_session_ver'] = $newSessionVer;
    lh_append_log('change_password', '已更新管理员登录密码并注销其他设备会话', 'success');
    return ['success' => true, 'message' => '密码已修改。'];
}

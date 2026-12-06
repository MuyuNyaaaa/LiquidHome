<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Location: index.php');
    exit;
}

$token = (string) ($_POST['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (lh_is_logged_in() && lh_verify_csrf($token)) {
    lh_logout();
}

if (stripos((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false) {
    lh_json_response(['success' => true, 'message' => '已退出登录。']);
}

header('Location: index.php');
exit;

<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/vrc.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
}

$adminContent = lh_public_content();
if (empty($adminContent['vrc_public'])) {
    lh_json_response(['success' => true, 'data' => lh_vrc_public_status([])]);
}

$cache = lh_read('vrc_status', []);
if (lh_vrc_secret() !== '' && empty($cache)) {
    $cache = ['configured' => true];
}

// 读取完整服务端 vrc_settings 以应用 stealth_mode / hide_private_world 规则
$fullVrcSettings = lh_admin_content()['vrc_settings'] ?? lh_default_vrc_settings();
lh_json_response(['success' => true, 'data' => lh_vrc_public_status($cache, null, $fullVrcSettings)]);

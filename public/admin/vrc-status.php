<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/vrc.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
}

lh_rate_limit('vrc_status_get', 120, 60);
if (empty(lh_public_content()['vrc_public'])) {
    lh_json_response(['success' => true, 'data' => lh_vrc_public_status([])]);
}

$cache = lh_read('vrc_status', []);
if (lh_vrc_secret() !== '' && empty($cache)) {
    $cache = ['configured' => true];
}

lh_json_response(['success' => true, 'data' => lh_vrc_public_status($cache)]);

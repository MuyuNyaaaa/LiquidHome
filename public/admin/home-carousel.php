<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/carousel.php';

try {
    lh_require_admin();
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET') {
        lh_json_response(['success' => true, 'data' => ['settings' => lh_carousel_settings(), 'catalog' => lh_carousel_catalog()]]);
    }
    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }
    $body = lh_read_json_body(1024 * 1024);
    lh_require_admin_write($body);
    $next = lh_carousel_validate($body, lh_carousel_catalog());
    lh_update('carousel', static fn(): array => $next, true, '更新首页照片轮播设置');
    lh_append_log('save_carousel', '保存首页照片轮播设置');
    lh_json_response(['success' => true, 'message' => '首页轮播已保存。', 'data' => $next]);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '轮播设置保存失败，请检查存储权限。'], 503);
}

<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/ai.php';

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        lh_json_response(['success' => false, 'message' => '不支持的请求方式。'], 405);
    }
    // 未接入 AI 时直接返回空映射，前端保持原有词典翻译
    if (!lh_ai_available()) {
        lh_json_response(['success' => true, 'enabled' => false, 'data' => []]);
    }

    lh_rate_limit('ai_translate', 40, 60);
    $body = lh_read_json_body(64 * 1024);
    $lang = (string) ($body['lang'] ?? 'en');
    $texts = $body['texts'] ?? [];
    if (!is_array($texts)) {
        $texts = [];
    }
    $map = lh_ai_translate(array_slice($texts, 0, 60), $lang);
    lh_json_response(['success' => true, 'enabled' => true, 'data' => $map]);
} catch (Throwable $e) {
    lh_json_response(['success' => true, 'enabled' => false, 'data' => []]);
}

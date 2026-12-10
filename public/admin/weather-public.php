<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/weather.php';

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        lh_json_response(['success' => false, 'message' => '不支持的请求方式。'], 405);
    }
    lh_json_response(['success' => true, 'data' => lh_weather_public()]);
} catch (Throwable $e) {
    lh_json_response(['success' => true, 'data' => ['enabled' => false]]);
}

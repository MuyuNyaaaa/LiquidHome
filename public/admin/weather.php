<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/weather.php';

try {
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

    if ($method === 'GET') {
        lh_require_admin();
        $action = (string) ($_GET['action'] ?? 'state');
        if ($action === 'refresh') {
            lh_require_admin();
            lh_update('weather_cache', static fn(): array => [], false, '手动刷新天气');
        }
        $cfg = lh_weather_config();
        $weather = $cfg['enabled'] || $cfg['lat'] !== null ? lh_weather_current() : ['ok' => false, 'reason' => 'unset'];
        lh_json_response([
            'success' => true,
            'data'    => [
                'config'  => $cfg,
                'weather' => $weather,
            ],
        ]);
    }

    $body = lh_read_json_body(32 * 1024);
    lh_require_admin_write($body);
    $action = (string) ($body['action'] ?? '');

    if ($action === 'search') {
        lh_json_response(['success' => true, 'data' => lh_weather_search((string) ($body['query'] ?? ''))]);
    }
    if ($action === 'locate') {
        $lat = (float) ($body['lat'] ?? 0);
        $lon = (float) ($body['lon'] ?? 0);
        if ($lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) {
            throw new InvalidArgumentException('定位坐标无效。');
        }
        lh_json_response(['success' => true, 'data' => lh_weather_reverse($lat, $lon)]);
    }
    if ($action === 'save') {
        $saved = lh_weather_save($body);
        lh_json_response(['success' => true, 'message' => '天气设置已保存。', 'data' => ['config' => lh_weather_config()]]);
    }
    if ($action === 'test') {
        $res = lh_weather_current(true);
        lh_json_response(['success' => !empty($res['ok']), 'data' => $res]);
    }
    throw new InvalidArgumentException('不支持的请求。');
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '天气服务暂不可用，请稍后重试。'], 503);
}

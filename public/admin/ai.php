<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/ai.php';

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
        lh_require_admin();
        $c = lh_ai_config();
        lh_json_response([
            'success' => true,
            'data'    => [
                'enabled'  => $c['enabled'],
                'base_url' => $c['base_url'],
                'model'    => $c['model'],
                'has_key'  => $c['api_key'] !== '',
                'available' => lh_ai_available(),
            ],
        ]);
    }

    $body = lh_read_json_body(32 * 1024);
    lh_require_admin_write($body);
    $action = (string) ($body['action'] ?? '');

    if ($action === 'save') {
        $saved = lh_ai_save($body);
        lh_json_response([
            'success' => true,
            'message' => $saved['enabled'] ? 'AI 翻译已开启' : 'AI 翻译已关闭',
            'data'    => ['enabled' => $saved['enabled'], 'has_key' => $saved['api_key'] !== ''],
        ]);
    }

    if ($action === 'test') {
        $res = lh_ai_translate(['确认查看', '今日在线'], 'en');
        lh_json_response([
            'success' => !empty($res),
            'message' => !empty($res) ? '接口可用，试译：' . json_encode($res, JSON_UNESCAPED_UNICODE) : '接口调用失败，请检查地址 / 模型 / Key',
            'data'    => $res,
        ]);
    }

    throw new InvalidArgumentException('不支持的请求。');
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => 'AI 服务暂时不可用。'], 503);
}

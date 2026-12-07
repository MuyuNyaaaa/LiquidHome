<?php
declare(strict_types=1);

/**
 * 右下角访客快速留言接口
 * 已修复原版 CSRF 漏洞：read / delete 强制要求 POST + CSRF Token + Origin 校验
 */

require_once __DIR__ . '/../../app/bootstrap.php';

try {
    $action = trim((string) ($_GET['action'] ?? 'list'));
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

    if ($action === 'save') {
        if ($method !== 'POST') {
            lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
        }
        if (empty(lh_public_content()['module_switches']['quick_note'])) {
            lh_json_response(['success' => false, 'message' => '快捷留言暂未开启。'], 404);
        }
        lh_origin_check();
        lh_rate_limit('guest_message', 5, 60);
        $body = lh_read_json_body(16384);
        if (isset($body['website']) && (!is_string($body['website']) || trim($body['website']) !== '')) {
            lh_json_response(['success' => false, 'message' => '提交未通过验证。'], 422);
        }
        $message = trim((string) ($body['message'] ?? ''));
        if ($message === '') {
            lh_json_response(['success' => false, 'message' => '请输入留言内容。'], 400);
        }
        if (lh_strlen($message) > 1000) {
            lh_json_response(['success' => false, 'message' => '留言不能超过 1000 字。'], 400);
        }

        lh_update('guest_messages', static function (array $messages) use ($message): array {
            array_unshift($messages, [
                'id'      => 'guest_' . bin2hex(random_bytes(8)),
                'message' => $message,
                'time'    => date('Y-m-d H:i:s'),
                'read'    => false,
            ]);
            return array_slice($messages, 0, 500);
        });
        lh_json_response(['success' => true, 'message' => '留言已发送。']);
    }

    if ($action === 'list') {
        if ($method !== 'GET') {
            lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
        }
        lh_require_admin();
        $messages = array_values(array_filter(lh_read('guest_messages'), 'is_array'));
        usort($messages, static fn(array $a, array $b): int => strcmp((string) ($b['time'] ?? ''), (string) ($a['time'] ?? '')));
        lh_json_response(['success' => true, 'data' => $messages]);
    }

    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => '写操作仅允许通过 POST 请求提交。'], 405);
    }

    $body = lh_read_json_body(16384);
    lh_require_admin_write($body);

    $id = trim((string) ($body['id'] ?? ''));
    if ($id === '') {
        lh_json_response(['success' => false, 'message' => '留言编号无效。'], 400);
    }
    if (!in_array($action, ['read', 'delete'], true)) {
        lh_json_response(['success' => false, 'message' => '不支持的操作。'], 400);
    }

    $found = false;
    lh_update('guest_messages', static function (array $messages) use ($id, $action, &$found): array {
        foreach ($messages as $idx => &$item) {
            if (!is_array($item) || (string) ($item['id'] ?? '') !== $id) {
                continue;
            }
            $found = true;
            if ($action === 'read') {
                $item['read'] = true;
            } else {
                unset($messages[$idx]);
            }
            break;
        }
        unset($item);
        return array_values($messages);
    });

    if (!$found) {
        lh_json_response(['success' => false, 'message' => '留言不存在。'], 404);
    }
    if ($action === 'delete') {
        lh_append_log('delete_guest_msg', '删除访客留言：' . $id);
    }
    lh_json_response(['success' => true, 'message' => $action === 'delete' ? '留言已删除。' : '已标记为已读。']);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '操作失败，请稍后重试。'], 500);
}

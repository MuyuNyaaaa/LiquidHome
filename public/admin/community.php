<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';

function lh_wall_visitor(): string
{
    $cookie = (string) ($_COOKIE['site_wall_visitor'] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $cookie)) {
        $cookie = bin2hex(random_bytes(32));
        $base = str_replace('\\', '/', dirname(dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/admin/community.php'))));
        $isHttps = lh_is_https();
        setcookie('site_wall_visitor', $cookie, [
            'expires'  => time() + 31536000,
            'path'     => rtrim($base, '/') . '/',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }
    return $cookie;
}

function lh_wall_token(string $visitor): string
{
    return hash_hmac('sha256', 'wall|' . $visitor, lh_secret());
}

function lh_wall_public_item(array $item, string $visitor): array
{
    $key = hash_hmac('sha256', $visitor, lh_secret());
    $counts = ['heart' => 0, 'hug' => 0, 'sparkles' => 0];
    foreach (($item['votes'] ?? []) as $votes) {
        foreach ((array) $votes as $emoji) {
            if (isset($counts[$emoji])) {
                $counts[$emoji]++;
            }
        }
    }
    return [
        'id'           => (string) ($item['id'] ?? ''),
        'name'         => (string) ($item['name'] ?? '匿名访客'),
        'message'      => (string) ($item['message'] ?? ''),
        'time'         => (string) ($item['time'] ?? ''),
        'reply'        => (string) ($item['reply'] ?? ''),
        'pinned'       => !empty($item['pinned']),
        'reactions'    => $counts,
        'my_reactions' => $item['votes'][$key] ?? [],
    ];
}

try {
    $action = (string) ($_GET['action'] ?? 'list');
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ((($method === 'GET' && $action === 'list') || ($method === 'POST' && in_array($action, ['submit', 'react'], true)))
        && empty(lh_public_content()['module_switches']['community'])) {
        lh_json_response(['success' => false, 'message' => '留言墙暂未开启。'], 404);
    }

    if ($method === 'GET' && $action === 'list') {
        $visitor = lh_wall_visitor();
        $items = array_filter(lh_read('wall'), static function ($item): bool {
            return is_array($item)
                && ($item['visibility'] ?? 'private') === 'public'
                && ($item['status'] ?? 'pending') === 'approved'
                && empty($item['deleted']);
        });
        usort($items, static function (array $a, array $b): int {
            return ((int) !empty($b['pinned']) <=> (int) !empty($a['pinned']))
                ?: strcmp((string) ($b['time'] ?? ''), (string) ($a['time'] ?? ''));
        });
        lh_json_response([
            'success' => true,
            'token'   => lh_wall_token($visitor),
            'data'    => array_map(static fn(array $item): array => lh_wall_public_item($item, $visitor), array_slice($items, 0, 100)),
        ]);
    }

    if ($method === 'GET' && $action === 'admin') {
        lh_require_admin();
        $items = array_values(array_filter(lh_read('wall'), static fn($item): bool => is_array($item) && empty($item['deleted'])));
        foreach ($items as &$item) {
            unset($item['votes']);
        }
        unset($item);
        lh_json_response(['success' => true, 'data' => array_reverse($items)]);
    }

    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }

    $body = lh_read_json_body(16384);
    if ($action === 'submit' || $action === 'react') {
        lh_origin_check();
        $visitor = (string) ($_COOKIE['site_wall_visitor'] ?? '');
        if (!preg_match('/^[a-f0-9]{64}$/', $visitor) || !hash_equals(lh_wall_token($visitor), (string) ($_SERVER['HTTP_X_WALL_TOKEN'] ?? ''))) {
            lh_json_response(['success' => false, 'message' => '请刷新留言墙后再试。'], 403);
        }

        if ($action === 'submit') {
            lh_rate_limit('wall_submit', 5, 120);
            if (!empty($body['website'])) {
                lh_json_response(['success' => false, 'message' => '提交未通过验证。'], 422);
            }
            $message = trim((string) ($body['message'] ?? ''));
            $name = trim((string) ($body['name'] ?? ''));
            if ($message === '' || lh_strlen($message) > 1000 || lh_strlen($name) > 50) {
                lh_json_response(['success' => false, 'message' => '请输入 1–1000 字留言，称呼不超过 50 字。'], 422);
            }
            $public = ($body['public'] ?? false) === true;
            $item = [
                'id'         => 'wall_' . bin2hex(random_bytes(12)),
                'name'       => $name !== '' ? $name : '匿名访客',
                'message'    => $message,
                'time'       => gmdate('c'),
                'visibility' => $public ? 'public' : 'private',
                'status'     => 'pending',
                'reply'      => '',
                'pinned'     => false,
                'votes'      => [],
            ];
            lh_update('wall', static function (array $items) use ($item): array {
                if (count($items) >= 5000) {
                    $items = array_values(array_filter($items, static fn($it): bool => is_array($it) && empty($it['deleted'])));
                }
                if (count($items) >= 5000) {
                    throw new RuntimeException('留言墙已达到容量上限。');
                }
                $items[] = $item;
                return $items;
            });
            lh_json_response(['success' => true, 'message' => $public ? '留言已提交，审核通过后会显示在墙上。' : '私密留言已提交，仅站长可见。']);
        }

        lh_rate_limit('wall_react', 60, 60);
        $id = (string) ($body['id'] ?? '');
        $emoji = (string) ($body['emoji'] ?? '');
        if (!in_array($emoji, ['heart', 'hug', 'sparkles'], true)) {
            lh_json_response(['success' => false, 'message' => '不支持的互动表情。'], 422);
        }
        $result = null;
        $full = false;
        lh_update('wall', static function (array $items) use ($id, $emoji, $visitor, &$result, &$full): array {
            foreach ($items as &$item) {
                if (!is_array($item) || ($item['id'] ?? '') !== $id || ($item['visibility'] ?? '') !== 'public' || ($item['status'] ?? '') !== 'approved' || !empty($item['deleted'])) {
                    continue;
                }
                $key = hash_hmac('sha256', $visitor, lh_secret());
                $votes = is_array($item['votes'][$key] ?? null) ? $item['votes'][$key] : [];
                if (in_array($emoji, $votes, true)) {
                    $votes = array_values(array_diff($votes, [$emoji]));
                } else {
                    if (!$votes && count((array) ($item['votes'] ?? [])) >= 1000) {
                        $full = true;
                        return $items;
                    }
                    $votes[] = $emoji;
                }
                if ($votes) {
                    $item['votes'][$key] = $votes;
                } else {
                    unset($item['votes'][$key]);
                }
                $result = lh_wall_public_item($item, $visitor);
                break;
            }
            unset($item);
            if ($result === null) {
                throw new InvalidArgumentException('留言暂不可见。');
            }
            return $items;
        });
        if ($full) {
            lh_json_response(['success' => false, 'message' => '留言互动存储暂满。'], 429);
        }
        lh_json_response(['success' => true, 'data' => $result]);
    }

    lh_require_admin_write($body);
    if ($action !== 'moderate') {
        lh_json_response(['success' => false, 'message' => '不支持的操作。'], 400);
    }
    $found = false;
    lh_update('wall', static function (array $items) use ($body, &$found): array {
        $targetId = (string) ($body['id'] ?? '');
        $remove = ($body['deleted'] ?? null) === true;
        if ($remove) {
            $next = [];
            foreach ($items as $item) {
                if (is_array($item) && ($item['id'] ?? '') === $targetId) {
                    $found = true;
                    continue;
                }
                $next[] = $item;
            }
            if (!$found) {
                throw new InvalidArgumentException('目标留言不存在。');
            }
            return $next;
        }
        foreach ($items as &$item) {
            if (!is_array($item) || ($item['id'] ?? '') !== $targetId) {
                continue;
            }
            $found = true;
            if (isset($body['status'])) {
                if (!in_array($body['status'], ['pending', 'approved', 'rejected'], true)) {
                    throw new InvalidArgumentException('审核状态无效。');
                }
                if ($body['status'] === 'approved' && ($item['visibility'] ?? '') !== 'public') {
                    throw new InvalidArgumentException('私密留言不能改为公开展示。');
                }
                $item['status'] = $body['status'];
            }
            if (isset($body['reply'])) {
                if (lh_strlen((string) $body['reply']) > 1000) {
                    throw new InvalidArgumentException('回复内容不能超过 1000 字。');
                }
                $item['reply'] = trim((string) $body['reply']);
            }
            if (isset($body['pinned'])) {
                $item['pinned'] = $body['pinned'] === true;
            }
            if (isset($body['deleted'])) {
                $item['deleted'] = $body['deleted'] === true;
            }
            break;
        }
        unset($item);
        if (!$found) {
            throw new InvalidArgumentException('目标留言不存在。');
        }
        return $items;
    }, true, '审核留言墙');

    lh_append_log('moderate_wall', '审核留言墙记录：' . (string) ($body['id'] ?? ''));
    lh_json_response(['success' => true, 'message' => '留言审核已保存。']);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '操作失败，请检查存储目录权限。'], 503);
}

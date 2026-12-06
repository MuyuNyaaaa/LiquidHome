<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';

function lh_fav_clean_records(array $records): array
{
    $clean = [];
    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $username = lh_limit_str(trim((string) ($record['username'] ?? '')), 100);
        if ($username === '') {
            continue;
        }
        $score = (int) ($record['score'] ?? -1);
        if ($score < -1 || $score > 100) {
            continue;
        }
        $date = lh_limit_str(trim((string) ($record['update_date'] ?? '')), 30);
        $key = function_exists('mb_strtolower') ? mb_strtolower($username, 'UTF-8') : strtolower($username);
        $clean[$key] = [
            'username'    => $username,
            'score'       => $score,
            'update_date' => $date,
        ];
    }
    return array_values($clean);
}

function lh_fav_find(array $records, string $username): int
{
    $needle = function_exists('mb_strtolower') ? mb_strtolower($username, 'UTF-8') : strtolower($username);
    foreach ($records as $idx => $rec) {
        $current = (string) ($rec['username'] ?? '');
        $currentKey = function_exists('mb_strtolower') ? mb_strtolower($current, 'UTF-8') : strtolower($current);
        if ($currentKey === $needle) {
            return $idx;
        }
    }
    return -1;
}

try {
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET') {
        $action = (string) ($_GET['action'] ?? 'query');
        if ($action === 'list') {
            lh_require_admin();
            lh_json_response(['success' => true, 'data' => lh_fav_clean_records(lh_read('favorability'))]);
        }
        // 公开查询开关校验与限流，防止批量枚举
        lh_rate_limit('favorability_query', 30, 60);
        if (empty(lh_public_content()['favorability_enabled'])) {
            lh_json_response(['success' => false, 'message' => '好感度公开查询暂未开启。'], 403);
        }
        $records = lh_fav_clean_records(lh_read('favorability'));
        $username = lh_limit_str(trim((string) ($_GET['username'] ?? '')), 100);
        $index = $username === '' ? -1 : lh_fav_find($records, $username);
        if ($index < 0) {
            lh_json_response(['success' => true, 'found' => false]);
        }
        lh_json_response(['success' => true, 'found' => true, 'data' => $records[$index]]);
    }

    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }

    $body = lh_read_json_body(65536);
    lh_require_admin_write($body);
    $action = (string) ($_GET['action'] ?? $body['action'] ?? 'save');

    $updated = lh_update('favorability', static function (array $current) use ($action, $body): array {
        $records = lh_fav_clean_records($current);
        if ($action === 'save') {
            $username = lh_limit_str(trim((string) ($body['username'] ?? '')), 100);
            if ($username === '') {
                throw new InvalidArgumentException('请输入用户名。');
            }
            $rawScore = $body['score'] ?? -1;
            if (is_int($rawScore)) {
                $score = $rawScore;
            } elseif (is_string($rawScore) && preg_match('/^-?\d+$/', trim($rawScore))) {
                $score = (int) trim($rawScore);
            } else {
                throw new InvalidArgumentException('好感度分数必须是整数。');
            }
            if ($score < -1 || $score > 100) {
                throw new InvalidArgumentException('好感度须在 0–100 之间，或设为 -1（未知）。');
            }
            $date = lh_limit_str(trim((string) ($body['update_date'] ?? date('Y-m-d'))), 30);
            $originalUsername = lh_limit_str(trim((string) ($body['original_username'] ?? '')), 100);
            $index = $originalUsername === '' ? lh_fav_find($records, $username) : lh_fav_find($records, $originalUsername);
            $sameIndex = lh_fav_find($records, $username);
            if ($sameIndex >= 0 && $sameIndex !== $index) {
                throw new InvalidArgumentException('该用户名记录已存在。');
            }
            $rec = ['username' => $username, 'score' => $score, 'update_date' => $date];
            if ($index >= 0) {
                $records[$index] = $rec;
            } else {
                $records[] = $rec;
            }
            return $records;
        }
        if ($action === 'delete') {
            $username = lh_limit_str(trim((string) ($body['username'] ?? '')), 100);
            $index = lh_fav_find($records, $username);
            if ($index < 0) {
                throw new InvalidArgumentException('未找到对应记录。');
            }
            array_splice($records, $index, 1);
            return $records;
        }
        throw new InvalidArgumentException('不支持的操作类型。');
    }, true, '修改好感度记录');

    lh_append_log('favorability_' . $action, '更新好感度记录：' . (string) ($body['username'] ?? ''));
    lh_json_response(['success' => true, 'data' => $updated]);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '好感度操作失败，请检查存储权限。'], 503);
}

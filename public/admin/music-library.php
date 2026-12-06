<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';

try {
    lh_require_admin();
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET') {
        lh_json_response(['success' => true, 'data' => lh_music_tracks(true)]);
    }
    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }
    $body = lh_read_json_body(131072);
    lh_require_admin_write($body);

    $url = (string) ($body['url'] ?? '');
    $lyrics = (string) ($body['lyrics'] ?? '');
    $valid = false;
    foreach (lh_music_tracks(true) as $song) {
        if ($song['url'] === $url) {
            $valid = true;
            break;
        }
    }
    if (!$valid) {
        lh_json_response(['success' => false, 'message' => '歌曲不存在，请先在歌单中添加。'], 422);
    }
    if (lh_strlen($lyrics) > 30000) {
        lh_json_response(['success' => false, 'message' => '歌词长度不能超过 30000 字。'], 422);
    }
    lh_update('music', static function (array $notes) use ($url, $lyrics): array {
        $notes[$url] = ['lyrics' => $lyrics, 'updated_at' => gmdate('c')];
        return $notes;
    }, true, '更新歌曲歌词');
    lh_append_log('save_lyrics', '保存歌曲歌词：' . $url);
    lh_json_response(['success' => true, 'message' => '歌词已保存。']);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '歌词保存失败，请检查存储目录权限。'], 503);
}

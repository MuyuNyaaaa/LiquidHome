<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/carousel.php';

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }
    $action = (string) ($_GET['action'] ?? 'index');
    if ($action === 'carousel') {
        lh_json_response(['success' => true, 'data' => lh_carousel_public()]);
    }
    if ($action === 'music') {
        lh_json_response(['success' => true, 'data' => lh_music_tracks()]);
    }
    $posts = lh_public_posts();
    if ($action === 'post') {
        $targetId = (string) ($_GET['id'] ?? '');
        foreach ($posts as $post) {
            if (($post['id'] ?? '') === $targetId) {
                lh_json_response(['success' => true, 'data' => $post]);
            }
        }
        lh_json_response(['success' => false, 'message' => '帖子不存在或尚未公开。'], 404);
    }
    if ($action === 'posts') {
        lh_json_response(['success' => true, 'data' => $posts]);
    }
    if ($action !== 'index') {
        lh_json_response(['success' => false, 'message' => 'Unknown action.'], 400);
    }
    $albums = array_map(static function (array $album): array {
        return array_intersect_key($album, array_flip(['id', 'title', 'description', 'date', 'photos', 'timeline']));
    }, array_filter(lh_read('photos'), 'is_array'));

    lh_json_response(['success' => true, 'data' => ['posts' => $posts, 'albums' => array_values($albums)]]);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '公开内容暂时无法读取，请稍后重试。'], 503);
}

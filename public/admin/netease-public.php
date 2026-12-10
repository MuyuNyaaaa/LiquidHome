<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/netease.php';

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        lh_json_response(['success' => false, 'message' => '不支持的请求方式。'], 405);
    }
    $action = (string) ($_GET['action'] ?? 'catalog');
    if ($action === 'catalog') {
        lh_json_response(['success' => true, 'data' => lh_nc_public_catalog()]);
    }
    $id = lh_nc_id($_GET['id'] ?? '');
    if ($action === 'playlist') {
        lh_json_response(['success' => true, 'data' => lh_nc_public_playlist($id)]);
    }
    if ($action === 'track') {
        lh_json_response(['success' => true, 'data' => lh_nc_public_song($id)]);
    }
    throw new InvalidArgumentException('不支持的音乐请求。');
} catch (DomainException $e) {
    lh_json_response(['success' => false, 'code' => 'TRACK_UNAVAILABLE', 'message' => $e->getMessage()], 422);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 404);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '网易云音乐暂不可用，可稍后重试或切回本地歌单。'], 503);
}

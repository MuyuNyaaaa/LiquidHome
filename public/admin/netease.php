<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/netease.php';

try {
    lh_require_admin();
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET') {
        lh_json_response(['success' => true, 'data' => lh_nc_admin_view(lh_nc_state())]);
    }
    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => '不支持的请求方式。'], 405);
    }
    $body = lh_read_json_body(16384);
    lh_require_admin_write($body);

    $action = (string) ($body['action'] ?? '');
    $state = lh_nc_state();

    if ($action === 'service') {
        $endpoint = lh_nc_endpoint($body['endpoint'] ?? '');
        lh_nc_api(['endpoint' => $endpoint], 'login/status', [], false);
        $state = lh_nc_update(static function (array $latest) use ($endpoint): array {
            if (($latest['endpoint'] ?? '') === $endpoint) {
                return $latest;
            }
            return [
                'endpoint'              => $endpoint,
                'revision'              => bin2hex(random_bytes(12)),
                'enabled'               => false,
                'use_cookie_for_tracks' => false,
                'selected'              => [],
                'catalog'               => [],
                'tracks'                => [],
            ];
        });
        unset($_SESSION['netease_qr']);
        $message = '接口连接成功，可以扫码绑定账号。';
    } elseif ($action === 'qr_start') {
        $keyResult = lh_nc_api($state, 'login/qr/key', [], false);
        $key = (string) ($keyResult['data']['unikey'] ?? '');
        if (!preg_match('/^[a-zA-Z0-9_-]{8,160}$/D', $key)) {
            throw new RuntimeException('二维码生成失败，请稍后重试。');
        }
        $result = lh_nc_api($state, 'login/qr/create', ['key' => $key, 'qrimg' => 'true'], false);
        $image = (string) ($result['data']['qrimg'] ?? '');
        if (strlen($image) > 150000 || !preg_match('~^data:image/png;base64,[a-zA-Z0-9+/=]+$~D', $image)) {
            throw new RuntimeException('二维码图片格式无效。');
        }
        $_SESSION['netease_qr'] = ['key' => $key, 'expires' => time() + 180, 'revision' => $state['revision'] ?? ''];
        lh_json_response(['success' => true, 'data' => ['image' => $image, 'expires_in' => 180], 'message' => '请使用网易云音乐 App 扫码并确认登录。']);
    } elseif ($action === 'qr_check') {
        $challenge = $_SESSION['netease_qr'] ?? [];
        if (empty($challenge['key']) || ($challenge['expires'] ?? 0) < time()) {
            unset($_SESSION['netease_qr']);
            lh_json_response(['success' => true, 'data' => ['status' => 'expired'], 'message' => '二维码已过期，请重新生成。']);
        }
        if (($challenge['revision'] ?? '') !== ($state['revision'] ?? '')) {
            throw new InvalidArgumentException('关联设置已变更，请重新生成二维码。');
        }
        $result = lh_nc_api($state, 'login/qr/check', ['key' => $challenge['key'], 'noCookie' => 'true'], false);
        $code = (int) ($result['code'] ?? 0);
        if ($code === 800) {
            unset($_SESSION['netease_qr']);
            lh_json_response(['success' => true, 'data' => ['status' => 'expired'], 'message' => '二维码已过期，请重新生成。']);
        }
        if ($code === 801 || $code === 802) {
            lh_json_response(['success' => true, 'data' => ['status' => $code === 802 ? 'confirm' : 'waiting'], 'message' => $code === 802 ? '已扫码，请在手机上确认登录。' : '等待手机扫码…']);
        }
        if ($code !== 803 || empty($result['cookie']) || !is_string($result['cookie']) || strlen($result['cookie']) > 12000) {
            throw new RuntimeException('扫码登录未完成，请重新生成二维码。');
        }
        $bound = $state;
        $bound['cookie'] = $result['cookie'];
        $profile = lh_nc_profile(lh_nc_api($bound, 'login/status'));
        $state = lh_nc_update(static function (array $latest) use ($state, $bound, $profile): array {
            if (($latest['revision'] ?? '') !== ($state['revision'] ?? '')) {
                throw new RuntimeException('关联设置已变更，请重新扫码。');
            }
            return [
                'endpoint'              => $latest['endpoint'],
                'revision'              => bin2hex(random_bytes(12)),
                'cookie'                => $bound['cookie'],
                'profile'               => $profile,
                'enabled'               => false,
                'use_cookie_for_tracks' => false,
                'selected'              => [],
                'catalog'               => [],
                'tracks'                => [],
            ];
        });
        unset($_SESSION['netease_qr']);
        lh_append_log('netease_bind', '绑定网易云账号：' . ($profile['name'] ?? ''));
        lh_json_response(['success' => true, 'data' => ['status' => 'connected', 'settings' => lh_nc_admin_view($state)], 'message' => '账号已绑定，请刷新歌单列表。']);
    } elseif ($action === 'refresh') {
        $profile = lh_nc_profile(lh_nc_api($state, 'login/status'));
        $state['profile'] = $profile;
        $catalog = lh_nc_catalog($state);
        $state = lh_nc_update(static function (array $latest) use ($state, $profile, $catalog): array {
            if (($latest['revision'] ?? '') !== ($state['revision'] ?? '')) {
                throw new RuntimeException('关联设置已变更，请刷新重试。');
            }
            $latest['profile'] = $profile;
            $latest['catalog'] = $catalog;
            $ids = array_column($catalog, 'id');
            $latest['selected'] = array_values(array_intersect($latest['selected'] ?? [], $ids));
            $latest['tracks'] = [];
            $latest['synced_at'] = gmdate('c');
            $latest['revision'] = bin2hex(random_bytes(12));
            return $latest;
        });
        $message = '歌单列表已刷新。';
    } elseif ($action === 'publish') {
        if (!is_bool($body['enabled'] ?? null) || !is_array($body['selected'] ?? null) || count($body['selected']) > 50) {
            throw new InvalidArgumentException('请选择要公开展示的歌单（最多 50 个）。');
        }
        $selected = array_values(array_unique(array_map('lh_nc_id', $body['selected'])));
        $enabled = $body['enabled'];
        $hasUseCookieFlag = array_key_exists('use_cookie_for_tracks', $body) && is_bool($body['use_cookie_for_tracks']);
        $useCookieForTracks = $hasUseCookieFlag ? $body['use_cookie_for_tracks'] : null;
        if ($enabled && empty(lh_public_content()['music_player']['enabled'])) {
            throw new InvalidArgumentException('请先在音乐设置中开启“启用音乐播放器”。');
        }
        $state = lh_nc_update(static function (array $latest) use ($selected, $enabled, $useCookieForTracks): array {
            if ($enabled && (empty($latest['cookie']) || !$selected)) {
                throw new InvalidArgumentException('请先绑定账号并勾选至少一个歌单。');
            }
            foreach ($selected as $id) {
                if (!in_array($id, array_column($latest['catalog'] ?? [], 'id'), true)) {
                    throw new InvalidArgumentException('歌单列表已变化，请先刷新歌单。');
                }
            }
            $latest['selected'] = $selected;
            $latest['enabled'] = $enabled;
            if ($useCookieForTracks !== null) {
                $latest['use_cookie_for_tracks'] = $useCookieForTracks;
            }
            $latest['tracks'] = [];
            $latest['media'] = [];
            $latest['revision'] = bin2hex(random_bytes(12));
            return $latest;
        });
        $message = $enabled ? '已启用网易云歌单播放。' : '已切回本地歌单模式。';
    } elseif ($action === 'disconnect') {
        $state = lh_nc_update(static function (array $latest): array {
            return [
                'endpoint'              => $latest['endpoint'] ?? '',
                'revision'              => bin2hex(random_bytes(12)),
                'enabled'               => false,
                'use_cookie_for_tracks' => false,
                'selected'              => [],
                'catalog'               => [],
                'tracks'                => [],
            ];
        });
        unset($_SESSION['netease_qr']);
        lh_append_log('netease_unbind', '解除网易云音乐账号关联');
        $message = '已解除账号关联并清除保存的凭据。';
    } else {
        throw new InvalidArgumentException('不支持的操作类型。');
    }

    lh_json_response(['success' => true, 'data' => lh_nc_admin_view($state), 'message' => $message]);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => $e instanceof RuntimeException ? $e->getMessage() : '网易云接口操作失败，请稍后重试。'], 503);
}

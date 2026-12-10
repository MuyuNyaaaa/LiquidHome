<?php
declare(strict_types=1);

/**
 * 网易云音乐接口集成存储（凭据存放在 storage/netease.json，隔离于 Web 根目录）
 */

function lh_nc_state(): array
{
    return lh_read('netease', [
        'endpoint'              => '',
        'revision'              => '',
        'enabled'               => false,
        'use_cookie_for_tracks' => false,
        'selected'              => [],
        'catalog'               => [],
        'tracks'                => [],
    ]);
}

function lh_nc_update(callable $mutator): array
{
    return lh_update('netease', static function (array $current) use ($mutator): array {
        $base = array_replace([
            'endpoint'              => '',
            'revision'              => '',
            'enabled'               => false,
            'use_cookie_for_tracks' => false,
            'selected'              => [],
            'catalog'               => [],
            'tracks'                => [],
        ], $current);
        return $mutator($base);
    });
}

function lh_nc_id($value): string
{
    if (!is_scalar($value) || !preg_match('/^[1-9][0-9]{0,18}$/D', (string) $value)) {
        throw new InvalidArgumentException('音乐或歌单 ID 无效。');
    }
    return (string) $value;
}

function lh_nc_endpoint($value): string
{
    if (!is_string($value) || strlen($value) > 400) {
        throw new InvalidArgumentException('请输入音乐接口服务地址。');
    }
    return lh_assert_safe_remote_endpoint($value);
}

function lh_nc_api(array $state, string $route, array $params = [], bool $account = true): array
{
    $allowedRoutes = ['login/status', 'login/qr/key', 'login/qr/create', 'login/qr/check', 'user/playlist', 'playlist/track/all', 'song/url/v1', 'song/url', 'lyric'];
    if (!in_array($route, $allowedRoutes, true)) {
        throw new InvalidArgumentException('不支持的音乐接口路由。');
    }
    $rawEndpoint = $state['endpoint'] ?? '';
    if (!is_string($rawEndpoint) || strlen($rawEndpoint) > 400) {
        throw new InvalidArgumentException('请输入音乐接口服务地址。');
    }
    $resolved = lh_resolve_safe_remote_endpoint($rawEndpoint);
    if (!ini_get('allow_url_fopen')) {
        throw new RuntimeException('PHP 未开启 allow_url_fopen，无法请求外部音乐接口。');
    }
    if ($resolved['scheme'] === 'https' && !extension_loaded('openssl')) {
        throw new RuntimeException('PHP 未启用 OpenSSL 扩展，无法连接 HTTPS 接口。');
    }

    $params['cookie'] = $account ? (string) ($state['cookie'] ?? 'os=pc;') : 'os=pc; MUSIC_U=; MUSIC_A=;';
    $params['timestamp'] = (string) round(microtime(true) * 1000);
    $params['noCookie'] = 'true';
    $body = http_build_query($params);

    // 直接向已验证的首个安全 IP 建立连接，同时绑定 HTTP Host 头与 TLS SNI/peer_name，阻断 DNS Rebinding
    $context = stream_context_create([
        'http' => [
            'method'          => 'POST',
            'timeout'         => 9,
            'ignore_errors'   => true,
            'follow_location' => 0,
            'max_redirects'   => 0,
            'header'          => "Host: {$resolved['host_header']}\r\nContent-Type: application/x-www-form-urlencoded\r\nConnection: close\r\n",
            'content'         => $body,
        ],
        'ssl'  => [
            'verify_peer'      => true,
            'verify_peer_name' => true,
            'peer_name'        => $resolved['host'],
            'SNI_enabled'      => true,
        ],
    ]);

    $query = http_build_query(['timestamp' => $params['timestamp'], 'nc_nonce' => bin2hex(random_bytes(6))]);
    $stream = @fopen($resolved['connect_url'] . '/' . $route . '?' . $query, 'rb', false, $context);
    if (!$stream) {
        throw new RuntimeException('无法连接音乐接口服务，请核对服务地址与网络连通性。');
    }
    try {
        $raw = stream_get_contents($stream, 6 * 1024 * 1024 + 1);
        $meta = stream_get_meta_data($stream);
    } finally {
        fclose($stream);
    }
    if ($raw === false || strlen($raw) > 6 * 1024 * 1024 || !empty($meta['timed_out'])) {
        throw new RuntimeException('音乐接口响应超时或返回体过大。');
    }
    $result = json_decode($raw, true);
    if (!is_array($result)) {
        throw new RuntimeException('音乐接口返回内容不是有效 JSON。');
    }
    $httpCode = 0;
    foreach (($meta['wrapper_data'] ?? []) as $header) {
        if (preg_match('~^HTTP/\S+\s+(\d{3})~', (string) $header, $m)) {
            $httpCode = (int) $m[1];
        }
    }
    if ($httpCode < 200 || $httpCode >= 300) {
        throw new RuntimeException('音乐接口暂时不可用（HTTP ' . $httpCode . '）。');
    }
    if ($route !== 'login/qr/check' && (int) ($result['code'] ?? $result['data']['code'] ?? 0) !== 200) {
        throw new RuntimeException('上游音乐服务返回错误，请稍后重试或重新扫码。');
    }
    return $result;
}

function lh_nc_media($value): string
{
    if (!is_string($value)) {
        return '';
    }
    $url = @parse_url($value);
    $host = strtolower((string) ($url['host'] ?? ''));
    if (
        !$url ||
        !in_array(strtolower((string) ($url['scheme'] ?? '')), ['http', 'https'], true) ||
        isset($url['user']) || isset($url['pass']) ||
        !preg_match('~(?:^|\.)music\.(?:126\.net|163\.com)$~D', $host)
    ) {
        return '';
    }
    return preg_replace('~^http://~i', 'https://', $value) ?? '';
}

function lh_nc_profile(array $response): array
{
    $data = $response['data'] ?? $response;
    $profile = $data['profile'] ?? null;
    if (!is_array($profile) || empty($profile['userId'])) {
        throw new RuntimeException('网易云登录已失效，请重新扫码绑定。');
    }
    return [
        'id'     => lh_nc_id($profile['userId']),
        'name'   => lh_limit_str((string) ($profile['nickname'] ?? '网易云用户'), 80),
        'avatar' => lh_nc_media($profile['avatarUrl'] ?? ''),
    ];
}

function lh_nc_catalog(array $state): array
{
    if (empty($state['cookie']) || empty($state['profile']['id'])) {
        throw new RuntimeException('请先扫码绑定网易云账号。');
    }
    $items = [];
    for ($offset = 0; $offset < 1000; $offset += 100) {
        $result = lh_nc_api($state, 'user/playlist', ['uid' => $state['profile']['id'], 'limit' => 100, 'offset' => $offset]);
        if (!isset($result['playlist']) || !is_array($result['playlist'])) {
            throw new RuntimeException('无法读取网易云歌单列表。');
        }
        foreach ($result['playlist'] as $item) {
            if (!is_array($item) || empty($item['id'])) {
                continue;
            }
            $id = lh_nc_id($item['id']);
            $items[$id] = [
                'id'       => $id,
                'name'     => lh_limit_str((string) ($item['name'] ?? '未命名歌单'), 150),
                'cover'    => lh_nc_media($item['coverImgUrl'] ?? ''),
                'count'    => max(0, (int) ($item['trackCount'] ?? 0)),
                'private'  => (int) ($item['privacy'] ?? 0) === 10,
                'favorite' => !empty($item['specialType']) && (int) $item['specialType'] === 5,
            ];
        }
        if (empty($result['more']) || count($result['playlist']) < 100) {
            break;
        }
    }
    return array_values($items);
}

function lh_nc_admin_view(array $state): array
{
    return [
        'endpoint'              => (string) ($state['endpoint'] ?? ''),
        'connected'             => !empty($state['cookie']) && !empty($state['profile']),
        'profile'               => $state['profile'] ?? null,
        'enabled'               => !empty($state['enabled']),
        'use_cookie_for_tracks' => !empty($state['use_cookie_for_tracks']),
        'selected'              => $state['selected'] ?? [],
        'catalog'               => $state['catalog'] ?? [],
        'synced_at'             => (string) ($state['synced_at'] ?? ''),
    ];
}

function lh_nc_selected(array $state): array
{
    $allowPrivate = !empty($state['allow_private']);
    return array_values(array_filter($state['catalog'] ?? [], static function ($item) use ($state, $allowPrivate): bool {
        if (!is_array($item) || !in_array((string) ($item['id'] ?? ''), $state['selected'] ?? [], true)) {
            return false;
        }
        if (!empty($item['private']) && !$allowPrivate) {
            return false;
        }
        return true;
    }));
}

function lh_nc_enabled(array $state): bool
{
    $content = lh_public_content();
    return !empty($content['music_player']['enabled']) && !empty($state['enabled']) && !empty($state['cookie']) && count(lh_nc_selected($state)) > 0;
}

function lh_nc_public_catalog(): array
{
    $state = lh_nc_state();
    if (!lh_nc_enabled($state)) {
        return ['enabled' => false, 'playlists' => []];
    }
    return [
        'enabled'   => true,
        'playlists' => array_map(static function (array $item): array {
            return [
                'id'    => $item['id'],
                'name'  => !empty($item['favorite']) ? '我喜欢的音乐' : $item['name'],
                'count' => $item['count'],
            ];
        }, lh_nc_selected($state)),
    ];
}

function lh_nc_public_playlist(string $id): array
{
    $state = lh_nc_state();
    if (!lh_nc_enabled($state) || !in_array($id, $state['selected'] ?? [], true)) {
        throw new InvalidArgumentException('该歌单未对公开播放启用。');
    }
    $item = null;
    foreach (lh_nc_selected($state) as $candidate) {
        if ($candidate['id'] === $id) {
            $item = $candidate;
            break;
        }
    }
    if (!$item) {
        throw new InvalidArgumentException('该歌单未对公开播放启用。');
    }

    $cache = $state['tracks'][$id] ?? null;
    $previousCache = $cache;
    if (is_array($cache) && (int) ($cache['expires'] ?? 0) > time()) {
        return ['playlist' => $item['name'], 'tracks' => $cache['items'], 'truncated' => $cache['truncated'] ?? false];
    }

    lh_rate_limit('netease_upstream', 45, 60);
    try {
        $result = lh_nc_api($state, 'playlist/track/all', ['id' => $id, 'limit' => 2000, 'offset' => 0]);
        if (!isset($result['songs']) || !is_array($result['songs'])) {
            throw new RuntimeException('歌单歌曲暂时不可用。');
        }
        $songs = [];
        foreach ($result['songs'] as $song) {
            if (!is_array($song) || empty($song['id'])) {
                continue;
            }
            $songId = lh_nc_id($song['id']);
            $artists = [];
            foreach (($song['ar'] ?? $song['artists'] ?? []) as $artist) {
                if (is_array($artist)) {
                    $artists[] = (string) ($artist['name'] ?? '');
                }
            }
            $songs[$songId] = [
                'id'       => $songId,
                'provider' => 'netease',
                'name'     => lh_limit_str((string) ($song['name'] ?? '未知歌曲'), 200),
                'artist'   => lh_limit_str(implode(' / ', $artists), 200),
                'cover'    => lh_nc_media($song['al']['picUrl'] ?? $song['album']['picUrl'] ?? ''),
                'url'      => 'admin/netease-public.php?action=track&id=' . $songId,
                'link'     => 'https://music.163.com/#/song?id=' . $songId,
            ];
        }
        $cache = ['items' => array_values($songs), 'expires' => time() + 900, 'truncated' => $item['count'] > 2000];
        lh_nc_update(static function (array $latest) use ($state, $id, $cache): array {
            if (($latest['revision'] ?? '') !== ($state['revision'] ?? '')) {
                throw new RuntimeException('关联设置已变更，请刷新重试。');
            }
            $latest['tracks'][$id] = $cache;
            return $latest;
        });
    } catch (Throwable $e) {
        $latest = lh_nc_state();
        if (is_array($previousCache) && ($latest['revision'] ?? '') === ($state['revision'] ?? '')) {
            return ['playlist' => $item['name'], 'tracks' => $previousCache['items'], 'truncated' => $previousCache['truncated'] ?? false, 'stale' => true];
        }
        throw $e;
    }

    return ['playlist' => $item['name'], 'tracks' => $cache['items'], 'truncated' => $cache['truncated']];
}

function lh_nc_public_song(string $id): array
{
    $state = lh_nc_state();
    $known = false;
    if (lh_nc_enabled($state)) {
        foreach (($state['tracks'] ?? []) as $playlistId => $cache) {
            if (!in_array((string) $playlistId, $state['selected'] ?? [], true)) {
                continue;
            }
            foreach (($cache['items'] ?? []) as $song) {
                if (($song['id'] ?? '') === $id) {
                    $known = true;
                    break 2;
                }
            }
        }
    }
    if (!$known) {
        throw new InvalidArgumentException('该曲目未在公开歌单中。');
    }

    $cached = $state['media'][$id] ?? [];
    if (($cached['expires'] ?? 0) > time() && isset($cached['data'])) {
        return $cached['data'];
    }

    lh_rate_limit('netease_upstream', 60, 60);
    // 优先用 v1；部分云服务器 IP 会被网易云风控（-460 网络环境风险），自动退回 v0 接口
    $account = !empty($state['use_cookie_for_tracks']);
    $url = '';
    foreach ([['song/url/v1', $account], ['song/url', false], ['song/url', true]] as $attempt) {
        try {
            $result = lh_nc_api($state, $attempt[0], ['id' => $id, 'level' => 'standard', 'unblock' => 'false'], $attempt[1]);
            $track = $result['data'][0] ?? [];
            $url = lh_nc_media($track['url'] ?? '');
        } catch (Throwable $e) {
            $url = '';
        }
        if ($url !== '') {
            break;
        }
    }
    if ($url === '') {
        throw new DomainException('该曲目暂不提供可播直链（可能需 VIP 或无版权）。');
    }
    $lyrics = '';
    try {
        $lrc = lh_nc_api($state, 'lyric', ['id' => $id], false);
        $lyrics = lh_limit_str((string) ($lrc['lrc']['lyric'] ?? ''), 30000);
    } catch (Throwable $e) {
    }

    $latest = lh_nc_state();
    if (($latest['revision'] ?? '') !== ($state['revision'] ?? '')) {
        throw new RuntimeException('关联设置已变更，请刷新重试。');
    }
    $data = ['url' => $url, 'lyrics' => $lyrics, 'trial' => !empty($track['freeTrialInfo']) && $track['freeTrialInfo'] !== 'null'];

    lh_nc_update(static function (array $current) use ($state, $id, $data): array {
        if (($current['revision'] ?? '') !== ($state['revision'] ?? '')) {
            throw new RuntimeException('关联设置已变更，请刷新重试。');
        }
        foreach (($current['media'] ?? []) as $key => $entry) {
            if (($entry['expires'] ?? 0) <= time()) {
                unset($current['media'][$key]);
            }
        }
        $current['media'][$id] = ['expires' => time() + 60, 'data' => $data];
        return $current;
    });

    return $data;
}

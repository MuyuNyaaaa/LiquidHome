<?php
declare(strict_types=1);

/**
 * 站点内容、帖子、访客统计、操作日志与安全备份模块
 */

function lh_default_content(): array
{
    return [
        'site_name'         => 'LiquidHome',
        'title_prefix'      => '欢迎来到',
        'title'             => '我的个人主页',
        'subtitle_prefix'   => 'Welcome to',
        'subtitle_name'     => 'LiquidHome',
        'pixel_text'        => 'Hello World',
        'pixel_mode'        => 'marquee',
        'intro'             => "你好，这里是我的个人主页。\n可以在这里记录日常、分享摄影作品、播放喜欢的音乐，或与访客留言互动。",
        'avatar'            => 'assets/avatar-default.svg',
        'accent_color'      => '#d92b55',
        'icp_text'          => 'Powered by LiquidHome',
        'icp_url'           => '',
        'projects'          => [],
        'contact'           => [
            'qq'     => '',
            'wechat' => '',
            'email'  => '',
            'github' => '',
        ],
        'music_player'      => [
            'enabled'  => true,
            'mode'     => 'list',
            'playlist' => [],
        ],
        'bg_mode'           => 'default',
        'bg_image'          => '',
        'bg_blur'           => 8,
        'bg_opacity'        => 72,
        'bg_updated_at'     => 0,
        'announcement'      => [
            'enabled' => false,
            'text'    => '',
            'link'    => '',
        ],
        'gradient_colors'   => ['#aa9ef2', '#b3dbf3', '#a9b3df'],
        'gradient_animate'  => true,
        'posts_enabled'        => true,
        'project_link_confirm' => true,
        'vrc_public'           => false,
        'favorability_enabled' => false,
    ];
}

function lh_admin_content(): array
{
    $stored = lh_read('content');
    $content = array_replace_recursive(lh_default_content(), $stored);
    // 确保数组字段结构稳定
    $content['projects'] = array_values(array_filter((array) ($content['projects'] ?? []), 'is_array'));
    $content['music_player']['playlist'] = array_values(array_filter((array) ($content['music_player']['playlist'] ?? []), 'is_array'));
    return $content;
}

function lh_public_content(): array
{
    $content = lh_admin_content();
    if (empty($content['announcement']['enabled'])) {
        $content['announcement'] = [
            'enabled' => false,
            'text'    => '',
            'link'    => '',
        ];
    }
    if (empty($content['music_player']['enabled'])) {
        $content['music_player']['playlist'] = [];
    }
    return $content;
}

function lh_public_posts(): array
{
    $posts = array_values(array_filter(lh_read('posts'), static function ($post): bool {
        if (!is_array($post) || empty($post['published'])) {
            return false;
        }
        $schedule = trim((string) ($post['scheduled_at'] ?? ''));
        if ($schedule === '') {
            return true;
        }
        try {
            $tz = new DateTimeZone(date_default_timezone_get() ?: 'Asia/Shanghai');
            $ts = (new DateTimeImmutable($schedule, $tz))->getTimestamp();
            return $ts <= time();
        } catch (Throwable $e) {
            return false;
        }
    }));

    usort($posts, static function (array $a, array $b): int {
        return ((int) !empty($b['pinned']) <=> (int) !empty($a['pinned']))
            ?: strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? ''));
    });

    $fields = ['id', 'title', 'subtitle', 'content', 'cover', 'created_at', 'pinned', 'tags', 'novel_mode', 'chars_per_page'];
    return array_map(static function (array $post) use ($fields): array {
        $out = [];
        foreach ($fields as $field) {
            if (isset($post[$field])) {
                $out[$field] = $post[$field];
            }
        }
        return $out;
    }, $posts);
}

function lh_music_tracks(bool $includeDisabled = false): array
{
    $content = $includeDisabled ? lh_admin_content() : lh_public_content();
    if (!$includeDisabled && empty($content['music_player']['enabled'])) {
        return [];
    }
    $notes = lh_read('music');
    $tracks = [];
    foreach (($content['music_player']['playlist'] ?? []) as $song) {
        if (!is_array($song) || empty($song['url'])) {
            continue;
        }
        $url = (string) $song['url'];
        $tracks[] = [
            'url'    => $url,
            'name'   => (string) ($song['name'] ?? '未知歌曲'),
            'artist' => (string) ($song['artist'] ?? '未知歌手'),
            'cover'  => (string) ($song['cover'] ?? ''),
            'lyrics' => (string) ($notes[$url]['lyrics'] ?? $song['lyrics_text'] ?? ''),
        ];
    }
    return $tracks;
}

function lh_track_visit(): array
{
    $today = date('Y-m-d');
    // 使用每日带密钥 HMAC 指纹去重 UV，不记录明文访客 IP
    $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    $visitorHash = hash_hmac('sha256', $today . '|' . lh_client_ip() . '|' . substr($ua, 0, 120), lh_secret());

    return lh_update('stats', static function (array $stats) use ($today, $visitorHash): array {
        if (!isset($stats[$today]) || !is_array($stats[$today])) {
            $stats[$today] = ['pv' => 0, 'uv' => []];
        }
        $stats[$today]['pv'] = (int) ($stats[$today]['pv'] ?? 0) + 1;
        $uv = is_array($stats[$today]['uv'] ?? null) ? $stats[$today]['uv'] : [];
        if (!in_array($visitorHash, $uv, true) && count($uv) < 50000) {
            $uv[] = $visitorHash;
        }
        $stats[$today]['uv'] = $uv;

        // 仅保留最近 90 天统计，避免文件无限膨胀
        if (count($stats) > 90) {
            ksort($stats);
            $stats = array_slice($stats, -90, 90, true);
        }
        return $stats;
    });
}

function lh_append_log(string $action, string $detail, string $result = 'success', ?string $user = null): void
{
    try {
        $actor = $user ?? (string) ($_SESSION['lh_admin_user'] ?? 'system');
        $ip = lh_client_ip();
        $entry = [
            'id'     => 'log_' . bin2hex(random_bytes(6)),
            'time'   => date('Y-m-d H:i:s'),
            'ip'     => $ip,
            'user'   => lh_limit_str($actor, 50),
            'action' => lh_limit_str($action, 50),
            'detail' => lh_limit_str($detail, 240),
            'result' => $result === 'failed' ? 'failed' : 'success',
        ];
        lh_update('operation_logs', static function (array $logs) use ($entry): array {
            array_unshift($logs, $entry);
            return array_slice($logs, 0, 500);
        });
    } catch (Throwable $e) {
        // 日志写入失败不应阻塞主流程
    }
}

function lh_backups_dir(): string
{
    $dir = LH_STORAGE_DIR . '/backups';
    lh_ensure_dir($dir, 0750);
    return $dir;
}

function lh_backup_kinds(): array
{
    return ['content', 'posts', 'photos', 'wall', 'guest_messages', 'messages', 'favorability', 'music', 'carousel', 'stats'];
}

function lh_export_backup(string $note = '手动全量备份'): array
{
    $bundle = [
        'format'     => 'liquidhome-backup-v1',
        'version'    => LH_APP_VERSION,
        'created_at' => gmdate('c'),
        'note'       => lh_limit_str($note, 100),
        'data'       => [],
    ];
    foreach (lh_backup_kinds() as $kind) {
        $bundle['data'][$kind] = lh_read($kind);
    }
    $bundle['checksum'] = hash('sha256', lh_encode_json($bundle['data']));

    $filename = 'backup_' . gmdate('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.json';
    $path = lh_backups_dir() . '/' . $filename;
    lh_atomic_write($path, $bundle, 0600);

    // 最多保留最近 20 份备份文件，自动淘汰更早的历史备份
    $allBackups = glob(lh_backups_dir() . '/backup_*.json') ?: [];
    if (count($allBackups) > 20) {
        rsort($allBackups, SORT_STRING);
        foreach (array_slice($allBackups, 20) as $oldBk) {
            @unlink($oldBk);
        }
    }

    return [
        'filename'   => $filename,
        'created_at' => $bundle['created_at'],
        'size'       => (int) @filesize($path),
    ];
}

function lh_list_backups(): array
{
    $items = [];
    foreach (glob(lh_backups_dir() . '/backup_*.json') ?: [] as $file) {
        $name = basename($file);
        if (!preg_match('/^backup_\d{8}_\d{6}_[a-f0-9]{8}\.json$/', $name)) {
            continue;
        }
        $items[] = [
            'filename'   => $name,
            'size'       => (int) @filesize($file),
            'created_at' => gmdate('c', (int) @filemtime($file)),
        ];
    }
    usort($items, static fn(array $a, array $b): int => strcmp($b['filename'], $a['filename']));
    return $items;
}

function lh_sanitize_restored_kind(string $kind, array $payload): array
{
    if ($kind === 'posts') {
        $cleanPosts = [];
        foreach ($payload as $post) {
            if (!is_array($post)) {
                continue;
            }
            $post['title'] = lh_limit_str(trim((string) ($post['title'] ?? '')), 150);
            $post['subtitle'] = lh_limit_str(trim((string) ($post['subtitle'] ?? '')), 250);
            $post['content'] = lh_sanitize_html((string) ($post['content'] ?? ''));
            $cov = trim((string) ($post['cover'] ?? ''));
            $post['cover'] = $cov === '' ? '' : lh_safe_url($cov, true);
            $cleanPosts[] = $post;
        }
        return $cleanPosts;
    }

    if ($kind === 'content') {
        foreach (['avatar', 'bg_image'] as $imgKey) {
            if (!empty($payload[$imgKey]) && is_string($payload[$imgKey])) {
                $payload[$imgKey] = lh_safe_url($payload[$imgKey], true);
            }
        }
        if (!empty($payload['icp_url']) && is_string($payload['icp_url'])) {
            $payload['icp_url'] = lh_safe_url($payload['icp_url'], false);
        }
        if (isset($payload['announcement']['link']) && is_string($payload['announcement']['link'])) {
            $payload['announcement']['link'] = lh_safe_url($payload['announcement']['link'], false, true);
        }
        if (isset($payload['projects']) && is_array($payload['projects'])) {
            $cleanProj = [];
            foreach ($payload['projects'] as $p) {
                if (!is_array($p)) {
                    continue;
                }
                $lnk = lh_safe_url((string) ($p['link'] ?? ''), false, true);
                if ($lnk === '') {
                    continue;
                }
                $p['link'] = $lnk;
                $cleanProj[] = $p;
            }
            $payload['projects'] = $cleanProj;
        }
        if (isset($payload['music_player']['playlist']) && is_array($payload['music_player']['playlist'])) {
            $cleanPl = [];
            foreach ($payload['music_player']['playlist'] as $song) {
                if (!is_array($song)) {
                    continue;
                }
                $sUrl = lh_safe_url((string) ($song['url'] ?? ''), true);
                if ($sUrl === '') {
                    continue;
                }
                $song['url'] = $sUrl;
                $sCov = trim((string) ($song['cover'] ?? ''));
                $song['cover'] = $sCov === '' ? '' : lh_safe_url($sCov, true);
                $cleanPl[] = $song;
            }
            $payload['music_player']['playlist'] = $cleanPl;
        }
        return $payload;
    }

    if ($kind === 'photos') {
        $cleanPhotoItem = static function ($ph): ?array {
            if (!is_array($ph)) {
                return null;
            }
            $u = lh_safe_url((string) ($ph['url'] ?? ''), true);
            if ($u === '') {
                return null;
            }
            $out = [
                'url'     => $u,
                'caption' => lh_limit_str(trim((string) ($ph['caption'] ?? '')), 200),
            ];
            foreach (['thumbnail', 'preview_url'] as $f) {
                $fu = trim((string) ($ph[$f] ?? ''));
                if ($fu !== '') {
                    $safeFu = lh_safe_url($fu, true);
                    if ($safeFu !== '') {
                        $out[$f] = $safeFu;
                    }
                }
            }
            return $out;
        };
        $cleanAlbums = [];
        foreach ($payload as $album) {
            if (!is_array($album)) {
                continue;
            }
            $album['photos'] = array_values(array_filter(array_map($cleanPhotoItem, (array) ($album['photos'] ?? []))));
            $cleanTimeline = [];
            foreach ((array) ($album['timeline'] ?? []) as $node) {
                if (!is_array($node)) {
                    continue;
                }
                $node['photos'] = array_values(array_filter(array_map($cleanPhotoItem, (array) ($node['photos'] ?? []))));
                $cleanTimeline[] = $node;
            }
            $album['timeline'] = $cleanTimeline;
            $cleanAlbums[] = $album;
        }
        return $cleanAlbums;
    }

    if ($kind === 'music') {
        $cleanNotes = [];
        foreach ($payload as $songUrl => $note) {
            if (!is_string($songUrl) || !is_array($note)) {
                continue;
            }
            $safeSongUrl = lh_safe_url($songUrl, true);
            if ($safeSongUrl === '') {
                continue;
            }
            $cleanNotes[$safeSongUrl] = [
                'lyrics'     => lh_limit_str((string) ($note['lyrics'] ?? ''), 30000),
                'updated_at' => (string) ($note['updated_at'] ?? gmdate('c')),
            ];
        }
        return $cleanNotes;
    }

    if ($kind === 'carousel') {
        if (isset($payload['photo_keys']) && is_array($payload['photo_keys'])) {
            $payload['photo_keys'] = array_values(array_filter(array_map(
                static fn($k): string => is_string($k) ? lh_safe_url($k, true) : '',
                $payload['photo_keys']
            )));
        }
        return $payload;
    }

    return $payload;
}

function lh_restore_backup_array(array $bundle): void
{
    if (($bundle['format'] ?? '') !== 'liquidhome-backup-v1' || !is_array($bundle['data'] ?? null)) {
        throw new InvalidArgumentException('备份文件格式不兼容，仅支持 liquidhome-backup-v1。');
    }
    $expectedChecksum = (string) ($bundle['checksum'] ?? '');
    $actualChecksum = hash('sha256', lh_encode_json($bundle['data']));
    if ($expectedChecksum === '' || !hash_equals($expectedChecksum, $actualChecksum)) {
        throw new InvalidArgumentException('备份校验和验证失败，文件可能已损坏或被修改。');
    }

    // 先在内存中完成全量数据校验与净化，全部通过后再统一落盘，防止半途异常导致状态撕裂
    $staged = [];
    foreach (lh_backup_kinds() as $kind) {
        if (!isset($bundle['data'][$kind]) || !is_array($bundle['data'][$kind])) {
            continue;
        }
        $staged[$kind] = lh_sanitize_restored_kind($kind, $bundle['data'][$kind]);
    }

    foreach ($staged as $kind => $payload) {
        $snap = !in_array($kind, ['limits', 'admin', 'stats', 'operation_logs'], true);
        lh_update($kind, static fn(): array => $payload, $snap, '恢复内容备份前自动快照');
    }
}

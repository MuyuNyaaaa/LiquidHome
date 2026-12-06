<?php
declare(strict_types=1);

/**
 * VRChat 状态投影与签名验证辅助函数
 */

function lh_vrc_secret(): string
{
    $path = trim((string) (getenv('VRC_INGEST_CONFIG') ?: ''));
    if ($path !== '' && is_file($path)) {
        $config = require $path;
        if (is_array($config) && !empty($config['secret']) && is_string($config['secret'])) {
            return $config['secret'];
        }
    }
    $envSecret = trim((string) (getenv('VRC_INGEST_SECRET') ?: ''));
    if ($envSecret !== '') {
        return $envSecret;
    }
    // 也允许管理员在后台配置写入 storage/admin.json
    try {
        $admin = lh_read('admin');
        $stored = trim((string) ($admin['vrc_ingest_secret'] ?? ''));
        if ($stored !== '') {
            return $stored;
        }
    } catch (Throwable $e) {
    }
    return '';
}

function lh_vrc_text($value, int $limit): string
{
    if (!is_string($value)) {
        return '';
    }
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value) ?? '';
    return lh_limit_str(trim($clean), $limit);
}

function lh_vrc_image($value): string
{
    if (!is_string($value)) {
        return '';
    }
    return lh_safe_url($value, true);
}

function lh_vrc_seconds($value, int $limit): ?int
{
    if (!is_int($value) && !is_float($value)) {
        return null;
    }
    if (!is_finite((float) $value)) {
        return null;
    }
    return max(0, min($limit, (int) $value));
}

function lh_vrc_public_status(array $cache, ?int $now = null): array
{
    $now = $now ?? time();
    $configured = ($cache['configured'] ?? false) === true;
    $source = $configured && is_array($cache['profile'] ?? null) ? $cache['profile'] : null;
    $ttl = lh_vrc_seconds($cache['ttl_seconds'] ?? 20, 86400) ?? 20;
    if ($ttl < 10) {
        $ttl = 20;
    }
    $staleAfter = min(86400, max(60, $ttl * 3));
    $poll = max(10, min(30, (int) floor($ttl / 2)));

    $updatedAt = lh_vrc_text($cache['updated_at'] ?? '', 50);
    $updated = preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/', $updatedAt) ? strtotime($updatedAt) : false;
    $age = $updated !== false && $updated > 0 && $updated <= $now + 5 ? max(0, $now - $updated) : null;
    $syncState = ($age === null || $age > $staleAfter) ? 'stale' : ($age > $ttl ? 'delayed' : 'fresh');
    if ($source === null) {
        $syncState = $configured ? 'unavailable' : 'unconfigured';
    }

    $profile = null;
    if ($source !== null) {
        $status = is_string($source['status'] ?? null) ? strtolower(trim($source['status'])) : 'unknown';
        if (!in_array($status, ['active', 'join me', 'ask me', 'busy', 'offline'], true)) {
            $status = 'unknown';
        }
        $profile = ['status' => $status];
        foreach (['display_name' => 80, 'status_description' => 180, 'bio' => 1200, 'pronouns' => 60, 'joined_date' => 30] as $field => $limit) {
            $profile[$field] = lh_vrc_text($source[$field] ?? '', $limit);
        }
        foreach (['avatar_url', 'cover_url'] as $field) {
            $profile[$field] = lh_vrc_image($source[$field] ?? '');
        }
        foreach (['badges' => ['image', 6], 'groups' => ['icon', 4]] as $field => $options) {
            $profile[$field] = [];
            $items = is_array($source[$field] ?? null) ? $source[$field] : [];
            foreach ($items as $item) {
                if (count($profile[$field]) >= $options[1]) {
                    break;
                }
                if (!is_array($item)) {
                    continue;
                }
                $name = lh_vrc_text($item['name'] ?? '', 60);
                $image = lh_vrc_image($item[$options[0]] ?? '');
                if ($name !== '' && $image !== '') {
                    $profile[$field][] = ['name' => $name, $options[0] => $image];
                }
            }
        }
        $live = $status !== 'offline' && $status !== 'unknown' && $syncState !== 'stale';
        $profile['world_label'] = $live ? lh_vrc_text($source['world_label'] ?? '', 120) : '';
        $profile['session_seconds'] = $live ? lh_vrc_seconds($source['session_seconds'] ?? null, 864000) : null;
        $profile['today_seconds'] = lh_vrc_seconds($source['today_seconds'] ?? null, 86400);
        if (!$live) {
            $profile['status_description'] = '';
        }
    }

    $messages = [
        'fresh'        => '',
        'delayed'      => '状态同步稍有延迟',
        'stale'        => '同步已中断，当前状态待确认',
        'unavailable'  => '暂时没有可用状态',
        'unconfigured' => 'VRChat 状态尚未配置',
    ];

    return [
        'configured'            => $configured,
        'available'             => $profile !== null,
        'updated_at'            => $updated !== false ? $updatedAt : '',
        'server_time'           => gmdate(DATE_ATOM, $now),
        'age_seconds'           => $age,
        'ttl_seconds'           => $ttl,
        'stale_after_seconds'   => $staleAfter,
        'refresh_after_seconds' => $poll,
        'next_refresh_at'       => gmdate(DATE_ATOM, $now + $poll),
        'sync_state'            => $syncState,
        'stale'                 => $syncState === 'stale',
        'profile'               => $profile,
        'message'               => $messages[$syncState],
    ];
}

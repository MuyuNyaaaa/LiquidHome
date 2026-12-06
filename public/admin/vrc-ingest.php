<?php
declare(strict_types=1);

/**
 * VRChat 本地桥接推送接收端（HMAC-SHA256 签名验证 + HTTP(S) URL 强制校验）
 */

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/vrc.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
}

lh_rate_limit('vrc_ingest', 60, 60);

$secret = lh_vrc_secret();
if (strlen($secret) < 32) {
    lh_json_response(['success' => false, 'message' => 'VRChat bridge is not configured.'], 503);
}

$contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($contentLength <= 0 || $contentLength > 16384) {
    lh_json_response(['success' => false, 'message' => 'Invalid request size.'], 413);
}

$body = (string) @file_get_contents('php://input', false, null, 0, 16385);
if (strlen($body) > 16384) {
    lh_json_response(['success' => false, 'message' => 'Invalid request size.'], 413);
}

$timestamp = (string) ($_SERVER['HTTP_X_VRC_TIMESTAMP'] ?? '');
$signature = (string) ($_SERVER['HTTP_X_VRC_SIGNATURE'] ?? '');
if (!ctype_digit($timestamp) || abs(time() - (int) $timestamp) > 300 || $signature === '') {
    lh_json_response(['success' => false, 'message' => 'Invalid request signature.'], 401);
}

$expected = hash_hmac('sha256', $timestamp . '.' . $body, $secret);
if (!hash_equals($expected, $signature)) {
    lh_json_response(['success' => false, 'message' => 'Invalid request signature.'], 401);
}

$input = json_decode($body, true);
if (!is_array($input)) {
    lh_json_response(['success' => false, 'message' => 'Invalid JSON payload.'], 400);
}

$status = strtolower(trim((string) ($input['status'] ?? 'offline')));
if (!in_array($status, ['active', 'join me', 'ask me', 'busy', 'offline'], true)) {
    $status = 'offline';
}

$displayName = lh_vrc_text($input['display_name'] ?? 'VRChat User', 80);
$description = lh_vrc_text($input['status_description'] ?? '', 180);
$worldLabel  = lh_vrc_text($input['world_label'] ?? '', 120);
$bio         = lh_vrc_text($input['bio'] ?? '', 1200);
$pronouns    = lh_vrc_text($input['pronouns'] ?? '', 60);
$joinedDate  = lh_vrc_text($input['joined_date'] ?? '', 30);

$avatarRaw = trim((string) ($input['avatar_url'] ?? ''));
$coverRaw  = trim((string) ($input['cover_url'] ?? ''));
$avatarUrl = $avatarRaw === '' ? '' : lh_safe_url($avatarRaw, false);
$coverUrl  = $coverRaw === '' ? '' : lh_safe_url($coverRaw, false);
if (($avatarRaw !== '' && $avatarUrl === '') || ($coverRaw !== '' && $coverUrl === '')) {
    lh_json_response(['success' => false, 'message' => 'Invalid avatar or cover URL.'], 422);
}

$badges = [];
foreach ((array) ($input['badges'] ?? []) as $badge) {
    if (!is_array($badge) || count($badges) >= 6) {
        break;
    }
    $name = lh_vrc_text($badge['name'] ?? '', 60);
    $image = lh_safe_url((string) ($badge['image'] ?? ''), false);
    if ($name !== '' && $image !== '') {
        $badges[] = ['name' => $name, 'image' => $image];
    }
}

$groups = [];
foreach ((array) ($input['groups'] ?? []) as $group) {
    if (!is_array($group) || count($groups) >= 4) {
        break;
    }
    $name = lh_vrc_text($group['name'] ?? '', 60);
    $icon = lh_safe_url((string) ($group['icon'] ?? ''), false);
    if ($name !== '' && $icon !== '') {
        $groups[] = ['name' => $name, 'icon' => $icon];
    }
}

$ttl = (int) ($input['ttl_seconds'] ?? 20);
if ($ttl < 10 || $ttl > 86400) {
    $ttl = 20;
}

$cache = [
    'configured'      => true,
    'available'       => true,
    'updated_at'      => gmdate(DATE_ATOM),
    'next_refresh_at' => '',
    'ttl_seconds'     => $ttl,
    'profile'         => [
        'display_name'       => $displayName !== '' ? $displayName : 'VRChat User',
        'status'             => $status,
        'status_description' => $description,
        'avatar_url'         => $avatarUrl,
        'bio'                => $bio,
        'pronouns'           => $pronouns,
        'cover_url'          => $coverUrl,
        'joined_date'        => $joinedDate,
        'badges'             => $badges,
        'groups'             => $groups,
        'world_label'        => $worldLabel,
        'session_seconds'    => max(0, min(864000, (int) ($input['session_seconds'] ?? 0))),
        'today_seconds'      => max(0, min(86400, (int) ($input['today_seconds'] ?? 0))),
    ],
    'message' => '',
];

$replayKey = hash('sha256', $timestamp . '.' . $signature);

try {
    $duplicate = false;
    lh_update('vrc_status', static function (array $prev) use ($cache, $replayKey, &$duplicate): array {
        $now = time();
        $recent = is_array($prev['_recent_sigs'] ?? null) ? $prev['_recent_sigs'] : [];
        foreach ($recent as $k => $exp) {
            if (!is_int($exp) || $exp < $now) {
                unset($recent[$k]);
            }
        }
        if (isset($recent[$replayKey])) {
            $duplicate = true;
            return $prev;
        }
        $recent[$replayKey] = $now + 360;
        if (count($recent) > 120) {
            $recent = array_slice($recent, -100, null, true);
        }
        $next = $cache;
        $next['_recent_sigs'] = $recent;
        return $next;
    });
    if ($duplicate) {
        lh_json_response(['success' => false, 'message' => 'Replay request rejected.'], 409);
    }
    lh_json_response(['success' => true]);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => 'VRChat status cache is not writable.'], 500);
}

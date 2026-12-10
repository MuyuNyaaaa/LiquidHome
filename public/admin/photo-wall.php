<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/media.php';

function lh_pw_clean_photo($photo): ?array
{
    if (!is_array($photo)) {
        return null;
    }
    $url = lh_safe_url((string) ($photo['url'] ?? ''), true);
    if ($url === '') {
        return null;
    }
    $clean = [
        'url'     => $url,
        'caption' => lh_limit_str(trim((string) ($photo['caption'] ?? '')), 200),
    ];
    foreach (['thumbnail' => 'thumbs', 'preview_url' => 'previews'] as $field => $folder) {
        $path = trim((string) ($photo[$field] ?? ''));
        if ($path !== '' && strpos($path, '..') === false && preg_match('~^uploads/photo_wall/' . $folder . '/[a-zA-Z0-9_-]+\.(webp|jpg|png|gif)$~', $path)) {
            $clean[$field] = $path;
        }
    }
    return $clean;
}

function lh_pw_collect_local_paths(array $albums): array
{
    $paths = [];
    foreach ($albums as $album) {
        if (!is_array($album)) {
            continue;
        }
        foreach ((array) ($album['photos'] ?? []) as $ph) {
            if (is_array($ph)) {
                foreach (['url', 'thumbnail', 'preview_url'] as $k) {
                    if (!empty($ph[$k]) && is_string($ph[$k]) && strpos($ph[$k], 'uploads/photo_wall/') === 0) {
                        $paths[$ph[$k]] = true;
                    }
                }
            }
        }
        foreach ((array) ($album['timeline'] ?? []) as $node) {
            if (!is_array($node)) {
                continue;
            }
            foreach ((array) ($node['photos'] ?? []) as $ph) {
                if (is_array($ph)) {
                    foreach (['url', 'thumbnail', 'preview_url'] as $k) {
                        if (!empty($ph[$k]) && is_string($ph[$k]) && strpos($ph[$k], 'uploads/photo_wall/') === 0) {
                            $paths[$ph[$k]] = true;
                        }
                    }
                }
            }
        }
    }
    return $paths;
}

function lh_pw_collect_snapshot_paths(): array
{
    $paths = [];
    foreach (lh_versions('photos', null) as $meta) {
        try {
            $ver = lh_version((string) ($meta['id'] ?? ''));
            $paths += lh_pw_collect_local_paths((array) ($ver['data'] ?? []));
        } catch (Throwable $e) {
            // 忽略单个损坏快照，确保正常保存不被阻断
        }
    }
    return $paths;
}

try {
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET') {
        if (empty(lh_public_content()['module_switches']['photowall']) && !lh_is_logged_in()) {
            lh_json_response(['success' => false, 'message' => '照片墙暂未开启。'], 404);
        }
        lh_json_response(['success' => true, 'data' => array_values(array_filter(lh_read('photos'), 'is_array'))]);
    }
    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }

    $action = (string) ($_POST['action'] ?? 'save');
    if ($action === 'upload') {
        lh_require_admin_write();
        $files = $_FILES['images'] ?? null;
        if (!is_array($files) || !isset($files['name']) || !is_array($files['name'])) {
            lh_json_response(['success' => false, 'message' => '请选择要上传的图片。'], 422);
        }
        $processed = lh_upload_photo_wall_batch($files, $_FILES['previews'] ?? null, $_FILES['thumbs'] ?? null);
        if (empty($processed['photos'])) {
            $firstWarn = (string) ($processed['warnings'][0] ?? '');
            $errMsg = $firstWarn !== '' ? $firstWarn : '没有成功上传的图片，请确认格式为 JPG/PNG/GIF/WebP 且大小未超过服务器限制。';
            lh_json_response(['success' => false, 'message' => $errMsg, 'warnings' => $processed['warnings']], 422);
        }
        lh_append_log('upload_photos', '上传了 ' . count($processed['photos']) . ' 张照片墙图片');
        lh_json_response(['success' => true, 'data' => $processed['photos'], 'warnings' => $processed['warnings']]);
    }

    $body = lh_read_json_body(2 * 1024 * 1024);
    lh_require_admin_write($body);

    if (!isset($body['albums']) || !is_array($body['albums'])) {
        lh_json_response(['success' => false, 'message' => '相册数据格式有误。'], 422);
    }
    $albums = $body['albums'];
    if (count($albums) > 5000) {
        lh_json_response(['success' => false, 'message' => '相册数量最多支持 5000 组。'], 422);
    }

    $clean = [];
    foreach ($albums as $album) {
        if (!is_array($album)) {
            lh_json_response(['success' => false, 'message' => '相册格式无效。'], 422);
        }
        $title = trim((string) ($album['title'] ?? ''));
        if ($title === '') {
            lh_json_response(['success' => false, 'message' => '相册标题不能为空。'], 422);
        }
        if (!is_array($album['photos'] ?? []) || count($album['photos'] ?? []) > 50000 || !is_array($album['timeline'] ?? []) || count($album['timeline'] ?? []) > 5000) {
            lh_json_response(['success' => false, 'message' => '照片或时间线数量超出限制。'], 422);
        }

        $photos = [];
        foreach ((array) ($album['photos'] ?? []) as $photo) {
            $cp = lh_pw_clean_photo($photo);
            if ($cp === null) {
                lh_json_response(['success' => false, 'message' => '包含无效的照片地址。'], 422);
            }
            $photos[] = $cp;
        }

        $timeline = [];
        foreach ((array) ($album['timeline'] ?? []) as $node) {
            if (!is_array($node)) {
                lh_json_response(['success' => false, 'message' => '时间线节点格式无效。'], 422);
            }
            $nodeTitle = trim((string) ($node['title'] ?? ''));
            if ($nodeTitle === '') {
                lh_json_response(['success' => false, 'message' => '时间线节点标题不能为空。'], 422);
            }
            if (!is_array($node['photos'] ?? []) || count($node['photos'] ?? []) > 50000) {
                lh_json_response(['success' => false, 'message' => '单个时间线节点照片数量不能超过 50000 张。'], 422);
            }
            $nodePhotos = [];
            foreach ((array) ($node['photos'] ?? []) as $photo) {
                $cp = lh_pw_clean_photo($photo);
                if ($cp === null) {
                    lh_json_response(['success' => false, 'message' => '时间线包含无效的照片地址。'], 422);
                }
                $nodePhotos[] = $cp;
            }
            $timeline[] = [
                'id'          => preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($node['id'] ?? '')) ?: ('node_' . bin2hex(random_bytes(6))),
                'date'        => lh_limit_str(trim((string) ($node['date'] ?? '')), 30),
                'title'       => lh_limit_str($nodeTitle, 100),
                'description' => lh_limit_str(trim((string) ($node['description'] ?? '')), 500),
                'photos'      => $nodePhotos,
            ];
        }

        $clean[] = [
            'id'          => preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($album['id'] ?? '')) ?: ('album_' . bin2hex(random_bytes(6))),
            'title'       => lh_limit_str($title, 100),
            'description' => lh_limit_str(trim((string) ($album['description'] ?? '')), 300),
            'date'        => lh_limit_str(trim((string) ($album['date'] ?? '')), 30),
            'confirm_view' => !empty($album['confirm_view']),
            'photos'      => $photos,
            'timeline'    => $timeline,
        ];
    }

    $newPaths = lh_pw_collect_local_paths($clean);

    lh_update('photos', static fn(): array => $clean, true, '保存照片墙');

    // 仅清理既不被当前相册引用、也不被任意有效历史快照引用的过期文件（2 小时内的临时未保存文件保留）
    $keepPaths = $newPaths + lh_pw_collect_snapshot_paths();
    $cutoff = time() - 7200;
    foreach (['', '/thumbs', '/previews'] as $sub) {
        foreach (glob(LH_UPLOADS_DIR . '/photo_wall' . $sub . '/photo_*.*') ?: [] as $diskFile) {
            $rel = 'uploads/photo_wall' . $sub . '/' . basename($diskFile);
            if (!isset($keepPaths[$rel]) && (int) @filemtime($diskFile) < $cutoff) {
                @unlink($diskFile);
            }
        }
    }

    lh_append_log('save_photo_wall', '更新照片墙（共 ' . count($clean) . ' 本相册）');
    lh_json_response(['success' => true, 'message' => '照片墙已保存。', 'data' => $clean]);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '照片墙操作失败，请检查目录权限。'], 503);
}

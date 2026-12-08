<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/bootstrap.php';

function lh_history_summary(string $kind, array $data): string
{
    if ($kind === 'carousel') {
        return empty($data['enabled']) ? '首页轮播关闭' : '首页轮播开启';
    }
    if ($kind === 'photos') {
        $photos = 0;
        foreach ($data as $album) {
            if (is_array($album)) {
                $photos += count((array) ($album['photos'] ?? []));
                foreach ((array) ($album['timeline'] ?? []) as $node) {
                    if (is_array($node)) {
                        $photos += count((array) ($node['photos'] ?? []));
                    }
                }
            }
        }
        return count($data) . ' 本相册 · ' . $photos . ' 张照片';
    }
    $units = [
        'posts'          => ' 篇帖子',
        'content'        => ' 项站点配置',
        'wall'           => ' 条留言',
        'music'          => ' 首歌曲歌词',
        'favorability'   => ' 条好感度记录',
        'messages'       => ' 条联系私信',
        'guest_messages' => ' 条快速留言',
    ];
    return count($data) . ($units[$kind] ?? ' 项');
}

try {
    lh_require_admin();
    $action = (string) ($_GET['action'] ?? 'list');
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

    if ($method === 'GET') {
        if ($action === 'list') {
            lh_json_response([
                'success' => true,
                'data'    => array_slice(lh_versions(), 0, 100),
                'storage' => ['temporary' => false, 'message' => ''],
            ]);
        }
        if ($action === 'preview') {
            $version = lh_version((string) ($_GET['id'] ?? ''));
            $current = lh_read($version['kind']);
            $titles = [];
            foreach ($version['data'] as $entry) {
                if (is_array($entry)) {
                    $name = $entry['title'] ?? $entry['name'] ?? $entry['username'] ?? $entry['message'] ?? $entry['id'] ?? null;
                    if ($name) {
                        $titles[] = lh_limit_str((string) $name, 100);
                    }
                }
            }
            lh_json_response([
                'success' => true,
                'data'    => [
                    'id'              => $version['id'],
                    'kind'            => $version['kind'],
                    'created_at'      => $version['created_at'],
                    'label'           => $version['label'],
                    'entries'         => count($version['data']),
                    'current_entries' => count($current),
                    'summary'         => lh_history_summary($version['kind'], $version['data']),
                    'current_summary' => lh_history_summary($version['kind'], $current),
                    'titles'          => array_slice($titles, 0, 20),
                ],
            ]);
        }
        if ($action === 'download') {
            $version = lh_version((string) ($_GET['id'] ?? ''));
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            header('Content-Disposition: attachment; filename="' . $version['id'] . '.json"');
            echo lh_encode_json($version);
            exit;
        }
        lh_json_response(['success' => false, 'message' => '不支持的操作。'], 400);
    }

    if ($method !== 'POST') {
        lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
    }

    $body = lh_read_json_body(16384);
    lh_require_admin_write($body);

    if ($action === 'checkpoint') {
        $latest = lh_versions();
        $created = [];
        foreach (['posts', 'photos', 'content', 'carousel', 'favorability'] as $kind) {
            $current = lh_read($kind);
            $checksum = hash('sha256', lh_encode_json($current));
            $existing = null;
            foreach ($latest as $v) {
                if ($v['kind'] === $kind) {
                    $existing = $v;
                    break;
                }
            }
            if (!$existing || $existing['checksum'] !== $checksum) {
                $created[] = lh_snapshot($kind, $current, '手动记录版本');
            }
        }
        lh_append_log('checkpoint', '手动创建内容版本快照（' . count($created) . ' 项变更）');
        lh_json_response([
            'success' => true,
            'data'    => $created,
            'message' => $created ? '当前内容已记录为新版本。' : '所有内容均与最新快照一致，无需重复创建。',
        ]);
    }

    if ($action === 'restore') {
        $version = lh_version((string) ($body['id'] ?? ''));
        $cleanData = lh_sanitize_restored_kind($version['kind'], $version['data']);
        lh_update($version['kind'], static fn(): array => $cleanData, true, '恢复历史版本前自动备份');
        lh_append_log('restore_version', '恢复历史版本：' . $version['id']);
        lh_json_response(['success' => true, 'message' => '版本已恢复，恢复前的内容已自动保留为快照。']);
    }

    lh_json_response(['success' => false, 'message' => '不支持的操作。'], 400);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '版本操作失败，请检查存储目录权限。'], 503);
}

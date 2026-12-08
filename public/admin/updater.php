<?php
declare(strict_types=1);

/**
 * 在线更新管理端接口（PHP 运行时）
 * GET  ?action=status | check
 * POST ?action=apply_release | apply_zip | rollback
 */

require_once __DIR__ . '/../../app/bootstrap.php';
require_once LH_APP_DIR . '/updater.php';

$action = trim((string) ($_GET['action'] ?? $_POST['action'] ?? ''));
$method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    if ($action === 'status') {
        if ($method !== 'GET') {
            lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
        }
        lh_require_admin();
        $writable = lh_updater_check_writable();
        $backups = lh_updater_list_backups();
        lh_json_response([
            'success' => true,
            'data' => [
                'runtime' => 'php',
                'current_version' => LH_APP_VERSION,
                'upstream_repo' => LH_UPSTREAM_REPO,
                'flat_layout' => lh_updater_is_flat_layout(),
                'web_updater_enabled' => lh_updater_enabled(),
                'writable_ok' => $writable['ok'],
                'writable_detail' => $writable,
                'zip_extension_ok' => class_exists('ZipArchive'),
                'can_rollback' => count($backups) > 0,
                'backups' => $backups,
            ],
        ]);
    }

    if ($action === 'check') {
        if ($method !== 'GET') {
            lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
        }
        lh_require_admin();
        $remote = lh_updater_check_remote();
        lh_json_response(['success' => true, 'data' => $remote]);
    }

    if (in_array($action, ['apply_release', 'apply_zip', 'rollback'], true)) {
        if ($method !== 'POST') {
            lh_json_response(['success' => false, 'message' => 'Method not allowed.'], 405);
        }

        $body = $action === 'apply_zip' ? [] : lh_read_json_body(16384);
        lh_require_admin_write($body);

        if (!lh_updater_enabled()) {
            lh_json_response([
                'success' => false,
                'message' => 'Web 在线覆盖更新当前已锁定（默认安全关闭）。请在服务器环境变量或 .env 中添加 ENABLE_WEB_UPDATER=true 后再执行覆盖或回滚操作。',
            ], 403);
        }

        lh_rate_limit('php_updater', 5, 300);

        $currentPassword = (string) ($action === 'apply_zip' ? ($_POST['current_password'] ?? '') : ($body['current_password'] ?? ''));
        $admin = lh_read('admin');
        $hash = (string) ($admin['password_hash'] ?? '');
        if ($currentPassword === '' || $hash === '' || !password_verify($currentPassword, $hash)) {
            lh_append_log('updater', 'Web 在线更新身份确认失败：当前管理员密码错误', 'failed');
            lh_json_response(['success' => false, 'message' => '当前管理员密码错误。'], 401);
        }

        $writable = lh_updater_check_writable();
        if (!$writable['ok']) {
            lh_json_response(['success' => false, 'message' => '站点程序目录或存储目录不可写，无法应用更新。'], 422);
        }

        if ($action === 'apply_release') {
            $res = lh_updater_apply_release();
            lh_append_log('updater', '已在线升级至 ' . ($res['tag_name'] ?: '最新 Release') . '（备份 ' . $res['backup_id'] . '）', 'ok');
            lh_json_response([
                'success' => true,
                'message' => '在线更新完成，已更新 ' . $res['updated_files'] . ' 个程序文件并生成回滚备份 ' . $res['backup_id'] . '。',
                'data' => $res,
            ]);
        }

        if ($action === 'apply_zip') {
            $file = $_FILES['package'] ?? null;
            if (!is_array($file) || (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                lh_json_response(['success' => false, 'message' => '请先选择有效的 ZIP 更新包文件。'], 422);
            }
            if ((int) ($file['size'] ?? 0) > LH_UPDATER_MAX_ZIP_BYTES) {
                lh_json_response(['success' => false, 'message' => 'ZIP 更新包不能超过 30 MiB。'], 422);
            }
            $tmpPath = (string) ($file['tmp_name'] ?? '');
            if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
                lh_json_response(['success' => false, 'message' => '非法上传文件。'], 422);
            }
            $origName = lh_limit_str(basename((string) ($file['name'] ?? 'package.zip')), 80);
            $res = lh_updater_apply_zip($tmpPath, '手动上传包 (' . $origName . ') 更新前备份');
            lh_append_log('updater', '通过上传包 ' . $origName . ' 更新成功（' . $res['updated_files'] . ' 个文件）', 'ok');
            lh_json_response([
                'success' => true,
                'message' => '手动包更新完成，已更新 ' . $res['updated_files'] . ' 个程序文件（备份：' . $res['backup_id'] . '）。',
                'data' => $res,
            ]);
        }

        if ($action === 'rollback') {
            $backupId = trim((string) ($body['backup_id'] ?? ''));
            $res = lh_updater_rollback($backupId);
            lh_append_log('updater', '已回滚程序文件至备份 ' . $res['backup_id'], 'ok');
            lh_json_response([
                'success' => true,
                'message' => '回滚成功，已恢复 ' . $res['restored_files'] . ' 个文件（版本 ' . $res['restored_version'] . '）。',
                'data' => $res,
            ]);
        }
    }

    lh_json_response(['success' => false, 'message' => '不支持的更新器操作。'], 400);
} catch (InvalidArgumentException $e) {
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (RuntimeException $e) {
    lh_append_log('updater', $e->getMessage(), 'failed');
    lh_json_response(['success' => false, 'message' => $e->getMessage()], 422);
} catch (Throwable $e) {
    lh_json_response(['success' => false, 'message' => '更新器发生内部错误：' . $e->getMessage()], 500);
}

<?php
declare(strict_types=1);

/**
 * 联系页私信附件私有读取接口（必须管理员登录态，文件保存在 Web 根外 storage/private_uploads/）
 */

require_once __DIR__ . '/../../app/bootstrap.php';

lh_require_admin();

$file = basename(trim((string) ($_GET['file'] ?? '')));
if (!preg_match('/^msg_[a-f0-9]+\.(?:jpe?g|png|gif|webp)$/i', $file)) {
    http_response_code(404);
    exit('Not Found');
}

$dir = lh_private_uploads_dir('msg_images');
$path = $dir . '/' . $file;
$realDir = @realpath($dir);
$realFile = @realpath($path);
if (!$realDir || !$realFile || strpos($realFile, $realDir . DIRECTORY_SEPARATOR) !== 0 || !is_file($realFile)) {
    http_response_code(404);
    exit('Not Found');
}

$ext = strtolower(pathinfo($realFile, PATHINFO_EXTENSION));
$mimeMap = [
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png'  => 'image/png',
    'gif'  => 'image/gif',
    'webp' => 'image/webp',
];
$mime = $mimeMap[$ext] ?? 'application/octet-stream';

header('Content-Type: ' . $mime);
header('Cache-Control: private, no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Content-Length: ' . filesize($realFile));
readfile($realFile);
exit;

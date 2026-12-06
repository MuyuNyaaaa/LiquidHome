<?php
declare(strict_types=1);

/**
 * 签名图片只读输出代理（替代原混淆版 img.php，无任何隐藏后门）
 */

require_once __DIR__ . '/../../app/bootstrap.php';

function lh_b64url_decode(string $str): ?string
{
    $str = strtr($str, '-_', '+/');
    $pad = strlen($str) % 4;
    if ($pad !== 0) {
        $str .= str_repeat('=', 4 - $pad);
    }
    $decoded = base64_decode($str, true);
    return $decoded === false ? null : $decoded;
}

lh_rate_limit('img_proxy', 240, 60);

$token = (string) ($_GET['t'] ?? '');
$parts = explode('.', $token);
if (count($parts) !== 2) {
    http_response_code(404);
    exit('Not Found');
}

[$p64, $s64] = $parts;
$payloadJson = lh_b64url_decode($p64);
$sig = lh_b64url_decode($s64);
if ($payloadJson === null || $sig === null) {
    http_response_code(404);
    exit('Not Found');
}

$expected = hash_hmac('sha256', $p64, lh_secret(), true);
if (!hash_equals($expected, $sig)) {
    http_response_code(404);
    exit('Not Found');
}

$payload = json_decode($payloadJson, true);
if (!is_array($payload) || (int) ($payload['exp'] ?? 0) <= time()) {
    http_response_code(404);
    exit('Not Found');
}

$relPath = (string) ($payload['path'] ?? '');
if (!preg_match('#^(?:uploads|assets)/[a-zA-Z0-9._/-]+\.(?:jpe?g|png|gif|webp)$#i', $relPath) || strpos($relPath, '..') !== false) {
    http_response_code(404);
    exit('Not Found');
}

$filePath = LH_PUBLIC_DIR . '/' . $relPath;
$realBase = @realpath(LH_PUBLIC_DIR);
$realFile = @realpath($filePath);
if (!$realBase || !$realFile || strpos($realFile, $realBase . DIRECTORY_SEPARATOR) !== 0 || !is_file($realFile)) {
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

$size = (int) filesize($realFile);
$mtime = (int) filemtime($realFile);
$etag = '"' . md5($realFile . ':' . $mtime . ':' . $size) . '"';
if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
    http_response_code(304);
    exit;
}

$maxAge = min(86400, max(0, (int) $payload['exp'] - time()));
header('Content-Type: ' . $mime);
header('Cache-Control: public, max-age=' . $maxAge . ', immutable');
header('ETag: ' . $etag);
if ($mtime > 0) {
    header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
}
header('Content-Length: ' . $size);
readfile($realFile);
exit;

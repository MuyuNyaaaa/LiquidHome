<?php
declare(strict_types=1);

/**
 * 媒体处理模块（照片墙缩放、头像/背景/封面上传、自动清理孤儿旧图）
 */

function lh_resize_image(string $source, string $targetBase, int $maxSide): ?string
{
    if (!function_exists('imagecreatetruecolor')) {
        return null;
    }
    $info = @getimagesize($source);
    if (!$info || ($info[0] * $info[1]) > 16000000) {
        return null;
    }
    $readers = [
        'image/jpeg' => 'imagecreatefromjpeg',
        'image/png'  => 'imagecreatefrompng',
        'image/gif'  => 'imagecreatefromgif',
        'image/webp' => 'imagecreatefromwebp',
    ];
    $reader = $readers[$info['mime'] ?? ''] ?? '';
    if ($reader === '' || !function_exists($reader)) {
        return null;
    }
    $image = @$reader($source);
    if (!$image) {
        return null;
    }

    try {
        if (($info['mime'] ?? '') === 'image/jpeg' && function_exists('exif_read_data')) {
            $exif = @exif_read_data($source);
            $orientation = (int) ($exif['Orientation'] ?? 1);
            if (in_array($orientation, [2, 4, 5, 7], true)) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            $rotation = [3 => 180, 4 => 180, 5 => -90, 6 => -90, 7 => 90, 8 => 90][$orientation] ?? 0;
            if ($rotation !== 0) {
                $rotated = imagerotate($image, $rotation, 0);
                if ($rotated) {
                    imagedestroy($image);
                    $image = $rotated;
                }
            }
        }
        $width = imagesx($image);
        $height = imagesy($image);
        $ratio = min(1, $maxSide / max($width, $height));
        $dstW = max(1, (int) round($width * $ratio));
        $dstH = max(1, (int) round($height * $ratio));
        $target = imagecreatetruecolor($dstW, $dstH);
        if (!$target) {
            return null;
        }
        try {
            imagealphablending($target, false);
            imagesavealpha($target, true);
            $transparent = imagecolorallocatealpha($target, 0, 0, 0, 127);
            imagefill($target, 0, 0, $transparent);
            imagecopyresampled($target, $image, 0, 0, 0, 0, $dstW, $dstH, $width, $height);
            $outPath = $targetBase . (function_exists('imagewebp') ? '.webp' : '.png');
            $ok = function_exists('imagewebp') ? @imagewebp($target, $outPath, 82) : @imagepng($target, $outPath, 6);
            if (!$ok || !is_file($outPath) || filesize($outPath) < 1) {
                return null;
            }
            return $outPath;
        } finally {
            imagedestroy($target);
        }
    } finally {
        imagedestroy($image);
    }
}

/**
 * 安全删除属于指定 uploads 子目录的旧图片，防止堆积孤儿文件
 */
function lh_delete_local_upload(string $relPath, string $subDir): void
{
    $relPath = str_replace('\\', '/', trim($relPath));
    $prefix = 'uploads/' . trim($subDir, '/') . '/';
    if ($relPath === '' || strpos($relPath, $prefix) !== 0 || strpos($relPath, '..') !== false) {
        return;
    }
    $fullPath = LH_PUBLIC_DIR . '/' . $relPath;
    $realDir = @realpath(LH_UPLOADS_DIR . '/' . trim($subDir, '/'));
    $realFile = @realpath($fullPath);
    if ($realDir && $realFile && strpos($realFile, $realDir . DIRECTORY_SEPARATOR) === 0 && is_file($realFile)) {
        @unlink($realFile);
    }
}

/**
 * 通过 GD 重绘去除图片中的 EXIF/GPS/拍摄设备等敏感元数据，并自动修正旋转方向
 */
function lh_reencode_strip_exif(string $path, string $mime): void
{
    if ($mime === 'image/gif' || !function_exists('imagecreatetruecolor')) {
        return;
    }
    $info = @getimagesize($path);
    if (!$info || ($info[0] * $info[1]) > 25000000) {
        return;
    }
    $readers = [
        'image/jpeg' => 'imagecreatefromjpeg',
        'image/png'  => 'imagecreatefrompng',
        'image/webp' => 'imagecreatefromwebp',
    ];
    $reader = $readers[$mime] ?? '';
    if ($reader === '' || !function_exists($reader)) {
        return;
    }
    $src = @$reader($path);
    if (!$src) {
        return;
    }
    try {
        if ($mime === 'image/jpeg' && function_exists('exif_read_data')) {
            $exif = @exif_read_data($path);
            $orientation = (int) ($exif['Orientation'] ?? 1);
            if (in_array($orientation, [2, 4, 5, 7], true)) {
                imageflip($src, IMG_FLIP_HORIZONTAL);
            }
            $rotation = [3 => 180, 4 => 180, 5 => -90, 6 => -90, 7 => 90, 8 => 90][$orientation] ?? 0;
            if ($rotation !== 0) {
                $rotated = imagerotate($src, $rotation, 0);
                if ($rotated) {
                    imagedestroy($src);
                    $src = $rotated;
                }
            }
        }
        $w = imagesx($src);
        $h = imagesy($src);
        $dst = imagecreatetruecolor($w, $h);
        if (!$dst) {
            return;
        }
        try {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            $transparent = imagecolorallocatealpha($dst, 0, 0, 0, 127);
            imagefill($dst, 0, 0, $transparent);
            imagecopy($dst, $src, 0, 0, 0, 0, $w, $h);
            $tmp = $path . '.clean.tmp';
            $ok = false;
            if ($mime === 'image/jpeg') {
                $ok = @imagejpeg($dst, $tmp, 90);
            } elseif ($mime === 'image/png') {
                $ok = @imagepng($dst, $tmp, 6);
            } elseif ($mime === 'image/webp' && function_exists('imagewebp')) {
                $ok = @imagewebp($dst, $tmp, 88);
            }
            if ($ok && is_file($tmp) && filesize($tmp) > 0) {
                @rename($tmp, $path);
                @chmod($path, 0644);
            } elseif (is_file($tmp)) {
                @unlink($tmp);
            }
        } finally {
            imagedestroy($dst);
        }
    } finally {
        imagedestroy($src);
    }
}

/**
 * 保存单张图片到 public/uploads/<subdir>/
 */
function lh_save_single_upload(array $file, string $subDir, string $prefix, int $maxBytes = 10485760): string
{
    $validated = lh_validate_image_upload($file, $maxBytes);
    $dir = LH_UPLOADS_DIR . '/' . trim($subDir, '/');
    lh_ensure_dir($dir, 0755);

    $filename = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $validated['extension'];
    $dest = $dir . '/' . $filename;
    if (!@move_uploaded_file($validated['tmp_name'], $dest)) {
        throw new RuntimeException('无法保存上传的图片，请检查 public/uploads 目录写入权限。');
    }
    lh_reencode_strip_exif($dest, $validated['mime']);
    @chmod($dest, 0644);
    return 'uploads/' . trim($subDir, '/') . '/' . $filename;
}

/**
 * 批量上传照片墙图片并生成缩略图/预览图
 */
function lh_upload_photo_wall_batch(array $files, ?array $previews = null, ?array $thumbs = null): array
{
    $baseDir = LH_UPLOADS_DIR . '/photo_wall';
    foreach ([$baseDir, $baseDir . '/thumbs', $baseDir . '/previews'] as $dir) {
        lh_ensure_dir($dir, 0755);
    }

    $photos = [];
    $warnings = [];
    $names = array_slice((array) ($files['name'] ?? []), 0, 8, true);

    foreach ($names as $idx => $origName) {
        $single = [
            'name'     => $origName,
            'type'     => $files['type'][$idx] ?? '',
            'tmp_name' => $files['tmp_name'][$idx] ?? '',
            'error'    => $files['error'][$idx] ?? UPLOAD_ERR_NO_FILE,
            'size'     => $files['size'][$idx] ?? 0,
        ];
        try {
            $validated = lh_validate_image_upload($single, 12582912);
        } catch (InvalidArgumentException $e) {
            $warnings[] = lh_limit_str((string) $origName, 60) . '：' . $e->getMessage();
            continue;
        }

        $stem = 'photo_' . bin2hex(random_bytes(10));
        $filename = $stem . '.' . $validated['extension'];
        $dest = $baseDir . '/' . $filename;
        if (!@move_uploaded_file($validated['tmp_name'], $dest)) {
            $warnings[] = lh_limit_str((string) $origName, 60) . '：文件保存失败';
            continue;
        }
        lh_reencode_strip_exif($dest, $validated['mime']);
        @chmod($dest, 0644);

        // 剥离元数据后默认图注留空，避免泄露原文件名
        $photo = [
            'url'     => 'uploads/photo_wall/' . $filename,
            'caption' => '',
        ];

        // 缩略图
        $thumbSaved = null;
        if (is_array($thumbs) && isset($thumbs['tmp_name'][$idx])) {
            try {
                $tSingle = [
                    'name'     => $thumbs['name'][$idx] ?? 'thumb',
                    'tmp_name' => $thumbs['tmp_name'][$idx] ?? '',
                    'error'    => $thumbs['error'][$idx] ?? UPLOAD_ERR_NO_FILE,
                    'size'     => $thumbs['size'][$idx] ?? 0,
                ];
                $tVal = lh_validate_image_upload($tSingle, 2097152, 1200);
                $tDest = $baseDir . '/thumbs/' . $stem . '.' . $tVal['extension'];
                if (@move_uploaded_file($tVal['tmp_name'], $tDest)) {
                    @chmod($tDest, 0644);
                    $thumbSaved = $tDest;
                }
            } catch (Throwable $e) {
            }
        }
        if (!$thumbSaved) {
            $thumbSaved = lh_resize_image($dest, $baseDir . '/thumbs/' . $stem, 800);
        }
        if ($thumbSaved) {
            $photo['thumbnail'] = 'uploads/photo_wall/thumbs/' . basename($thumbSaved);
        } else {
            $warnings[] = lh_limit_str((string) $origName, 60) . '：已保留原图，未能生成缩略图（服务器可能未开启 GD 扩展）';
        }

        // 预览图（保留 GIF 动图原始文件）
        if ($validated['mime'] !== 'image/gif') {
            $prevSaved = null;
            if (is_array($previews) && isset($previews['tmp_name'][$idx])) {
                try {
                    $pSingle = [
                        'name'     => $previews['name'][$idx] ?? 'preview',
                        'tmp_name' => $previews['tmp_name'][$idx] ?? '',
                        'error'    => $previews['error'][$idx] ?? UPLOAD_ERR_NO_FILE,
                        'size'     => $previews['size'][$idx] ?? 0,
                    ];
                    $pVal = lh_validate_image_upload($pSingle, 5242880, 2600);
                    $pDest = $baseDir . '/previews/' . $stem . '.' . $pVal['extension'];
                    if (@move_uploaded_file($pVal['tmp_name'], $pDest)) {
                        @chmod($pDest, 0644);
                        $prevSaved = $pDest;
                    }
                } catch (Throwable $e) {
                }
            }
            if (!$prevSaved) {
                $prevSaved = lh_resize_image($dest, $baseDir . '/previews/' . $stem, 2400);
            }
            if ($prevSaved && filesize($prevSaved) < filesize($dest)) {
                $photo['preview_url'] = 'uploads/photo_wall/previews/' . basename($prevSaved);
            } elseif ($prevSaved && is_file($prevSaved)) {
                @unlink($prevSaved);
            }
        }

        $photos[] = $photo;
    }

    return ['photos' => $photos, 'warnings' => $warnings];
}

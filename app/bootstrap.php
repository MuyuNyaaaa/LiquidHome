<?php
declare(strict_types=1);

/**
 * LiquidHome 核心引导文件（位于 Web 根目录之外）
 * 负责加载环境变量、定义路径常量、统一安全响应头与错误抑制
 */

if (defined('LH_BOOTSTRAPPED')) {
    return;
}
define('LH_BOOTSTRAPPED', true);
define('LH_APP_VERSION', '1.0.0');
define('LH_ROOT', dirname(__DIR__));
define('LH_PUBLIC_DIR', LH_ROOT . '/public');
define('LH_APP_DIR', __DIR__);

/**
 * 读取根目录 .env 文件（仅填充未在进程环境中定义的变量）
 */
(function (): void {
    $envFile = LH_ROOT . '/.env';
    if (!is_file($envFile) || !is_readable($envFile)) {
        return;
    }
    $lines = @file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || $trimmed[0] === '#') {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        if ($key === '' || !preg_match('/^[A-Z0-9_]+$/', $key)) {
            continue;
        }
        if (getenv($key) !== false) {
            continue;
        }
        $value = trim(substr($trimmed, $pos + 1));
        if (strlen($value) >= 2) {
            $first = $value[0];
            $last = $value[strlen($value) - 1];
            if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                $value = substr($value, 1, -1);
            }
        }
        putenv($key . '=' . $value);
        $_ENV[$key] = $value;
    }
})();

$storageEnv = trim((string) (getenv('STORAGE_DIR') ?: ''));
if ($storageEnv !== '') {
    $resolvedStorage = $storageEnv;
    if ($resolvedStorage[0] !== '/' && !(DIRECTORY_SEPARATOR === '\\' && preg_match('~^[a-zA-Z]:[/\\\\]~', $resolvedStorage))) {
        $resolvedStorage = LH_ROOT . '/' . ltrim($resolvedStorage, '/\\');
    }
    define('LH_STORAGE_DIR', rtrim(str_replace('\\', '/', $resolvedStorage), '/'));
} else {
    define('LH_STORAGE_DIR', str_replace('\\', '/', LH_ROOT) . '/storage');
}

define('LH_UPLOADS_DIR', str_replace('\\', '/', LH_PUBLIC_DIR) . '/uploads');

/**
 * 强制校验私有存储目录 LH_STORAGE_DIR 绝不位于公开 Web 根目录 LH_PUBLIC_DIR 之内
 */
(static function (): void {
    $norm = static function (string $path): string {
        $real = @realpath($path);
        $target = $real !== false ? $real : $path;
        $target = str_replace('\\', '/', $target);
        $parts = [];
        foreach (explode('/', $target) as $seg) {
            if ($seg === '' || $seg === '.') {
                continue;
            }
            if ($seg === '..') {
                array_pop($parts);
            } else {
                $parts[] = $seg;
            }
        }
        $prefix = (strpos($target, '/') === 0) ? '/' : '';
        $joined = $prefix . implode('/', $parts);
        return DIRECTORY_SEPARATOR === '\\' ? strtolower($joined) : $joined;
    };
    $pubNorm = rtrim($norm(LH_PUBLIC_DIR), '/');
    $stoNorm = rtrim($norm(LH_STORAGE_DIR), '/');
    $rootNorm = rtrim($norm(LH_ROOT), '/');
    if ($stoNorm === '' || $stoNorm === $pubNorm || $stoNorm === $rootNorm || strpos($stoNorm . '/', $pubNorm . '/') === 0) {
        if (PHP_SAPI === 'cli') {
            fwrite(STDERR, "Security Error: STORAGE_DIR must be outside the public web root.\n");
            exit(1);
        }
        http_response_code(500);
        header('Content-Type: text/plain; charset=utf-8');
        exit('Security Error: STORAGE_DIR must be located outside the public web root.');
    }
})();
define('LH_EXAMPLE_STORAGE_DIR', str_replace('\\', '/', LH_ROOT) . '/storage.example');

// 生产环境关闭页面堆栈输出，防止暴露服务器路径与配置
@ini_set('display_errors', '0');
@ini_set('log_errors', '1');
date_default_timezone_set((string) (getenv('APP_TIMEZONE') ?: 'Asia/Shanghai'));

// 发送通用安全响应头（仅在 HTTP SAPI 且尚未输出响应头时生效）
if (PHP_SAPI !== 'cli' && !headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
}

require_once LH_APP_DIR . '/database.php';
require_once LH_APP_DIR . '/storage.php';
require_once LH_APP_DIR . '/security.php';
require_once LH_APP_DIR . '/auth.php';
require_once LH_APP_DIR . '/content.php';
require_once LH_APP_DIR . '/public_meta.php';

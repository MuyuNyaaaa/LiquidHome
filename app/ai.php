<?php
declare(strict_types=1);

/**
 * AI 翻译接入（站点自定义功能）
 * - 后端可配置任意 OpenAI 兼容接口（base_url + api_key + model）
 * - 未配置时前端保持原有词典翻译，完全不受影响
 * - 翻译结果按「语言 + 原文」缓存，避免重复计费
 */

function lh_ai_config(): array
{
    $c = lh_read('ai', []);
    return [
        'enabled'  => !empty($c['enabled']),
        'base_url' => rtrim((string) ($c['base_url'] ?? ''), '/'),
        'model'    => (string) ($c['model'] ?? ''),
        'api_key'  => (string) ($c['api_key'] ?? ''),
    ];
}

function lh_ai_available(): bool
{
    $c = lh_ai_config();
    return $c['enabled'] && $c['base_url'] !== '' && $c['model'] !== '' && $c['api_key'] !== '';
}

function lh_ai_save(array $input): array
{
    $base = trim((string) ($input['base_url'] ?? ''));
    if ($base !== '' && !preg_match('~^https?://~i', $base)) {
        throw new InvalidArgumentException('接口地址必须以 http:// 或 https:// 开头。');
    }
    if (strlen($base) > 300) {
        throw new InvalidArgumentException('接口地址过长。');
    }
    $model = trim((string) ($input['model'] ?? ''));
    if (strlen($model) > 120) {
        throw new InvalidArgumentException('模型名称过长。');
    }
    $key = trim((string) ($input['api_key'] ?? ''));
    $old = lh_ai_config();
    if ($key === '' && !empty($input['keep_key'])) {
        $key = $old['api_key'];
    }
    if (strlen($key) > 300) {
        throw new InvalidArgumentException('API Key 过长。');
    }
    $enabled = !empty($input['enabled']);
    if ($enabled && ($base === '' || $model === '' || $key === '')) {
        throw new InvalidArgumentException('开启前请先填写接口地址、模型和 API Key。');
    }
    $next = ['enabled' => $enabled, 'base_url' => $base, 'model' => $model, 'api_key' => $key, 'updated_at' => time()];
    lh_update('ai', static fn(): array => $next, true, '保存 AI 翻译设置');
    return $next;
}

function lh_ai_http_post(string $url, string $body, array $headers, int $timeout = 25): ?array
{
    if (!ini_get('allow_url_fopen')) {
        return null;
    }
    $ctx = stream_context_create([
        'http' => [
            'method'        => 'POST',
            'timeout'       => $timeout,
            'ignore_errors' => true,
            'header'        => implode("\r\n", $headers),
            'content'       => $body,
        ],
    ]);
    $raw = @file_get_contents($url, false, $ctx);
    if ($raw === false) {
        return null;
    }
    $json = json_decode($raw, true);
    return is_array($json) ? $json : null;
}

function lh_ai_endpoint_ok(string $base): bool
{
    $host = strtolower((string) parse_url($base, PHP_URL_HOST));
    if ($host === '') {
        return false;
    }
    $private = in_array($host, ['localhost', '127.0.0.1', '::1'], true)
        || preg_match('~^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)~', $host);
    if ($private && getenv('ALLOW_PRIVATE_AI_ENDPOINT') !== 'true') {
        return false;
    }
    return true;
}

function lh_ai_cache_get(string $lang, string $text): ?string
{
    $cache = lh_read('ai_cache', []);
    $key = sha1($lang . '|' . $text);
    $row = $cache[$key] ?? null;
    return is_string($row) && $row !== '' ? $row : null;
}

function lh_ai_cache_put(array $map, string $lang): void
{
    if (!$map) {
        return;
    }
    lh_update('ai_cache', static function (array $cache) use ($map, $lang): array {
        foreach ($map as $src => $dst) {
            $cache[sha1($lang . '|' . $src)] = (string) $dst;
        }
        if (count($cache) > 4000) {
            $cache = array_slice($cache, -3500, null, true);
        }
        return $cache;
    }, false, '写入 AI 翻译缓存');
}

/**
 * 批量翻译：返回 [原文 => 译文]，失败返回 []
 */
function lh_ai_translate(array $texts, string $lang): array
{
    $langs = ['en' => 'English', 'ja' => 'Japanese', 'zh-CN' => 'Simplified Chinese'];
    if (!isset($langs[$lang]) || !lh_ai_available()) {
        return [];
    }

    $clean = [];
    foreach ($texts as $t) {
        $t = trim((string) $t);
        if ($t === '' || mb_strlen($t, 'UTF-8') > 300) {
            continue;
        }
        $clean[$t] = true;
    }
    $clean = array_keys($clean);
    if (!$clean || count($clean) > 60) {
        $clean = array_slice($clean, 0, 60);
    }

    $out = [];
    $pending = [];
    foreach ($clean as $t) {
        $hit = lh_ai_cache_get($lang, $t);
        if ($hit !== null) {
            $out[$t] = $hit;
        } else {
            $pending[] = $t;
        }
    }
    if (!$pending) {
        return $out;
    }

    $cfg = lh_ai_config();
    if (!lh_ai_endpoint_ok($cfg['base_url'])) {
        return $out;
    }

    $payload = [
        'model'       => $cfg['model'],
        'temperature' => 0,
        'messages'    => [
            [
                'role'    => 'system',
                'content' => 'You are a translation engine for a personal website UI. Translate each string in the JSON array into '
                    . $langs[$lang] . '. Keep numbers, URLs, emoji, and identifiers such as usr_xxx or @handle unchanged. '
                    . 'Do not add explanations. Output ONLY a JSON object mapping every original string to its translation.',
            ],
            ['role' => 'user', 'content' => json_encode(array_values($pending), JSON_UNESCAPED_UNICODE)],
        ],
    ];
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $headers = [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $cfg['api_key'],
    ];
    $res = lh_ai_http_post($cfg['base_url'] . '/chat/completions', $body, $headers);
    if (!is_array($res)) {
        return $out;
    }
    $content = (string) ($res['choices'][0]['message']['content'] ?? '');
    $content = trim(preg_replace('~^```(?:json)?|```$~m', '', $content) ?? '');
    $decoded = json_decode($content, true);
    if (!is_array($decoded)) {
        return $out;
    }
    $fresh = [];
    foreach ($pending as $src) {
        if (isset($decoded[$src]) && is_string($decoded[$src]) && $decoded[$src] !== '') {
            $out[$src] = $decoded[$src];
            $fresh[$src] = $decoded[$src];
        }
    }
    if ($fresh) {
        lh_ai_cache_put($fresh, $lang);
    }
    return $out;
}

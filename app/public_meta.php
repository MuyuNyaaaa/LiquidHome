<?php
declare(strict_types=1);

/**
 * 公开页面社交分享 Meta 动态注入模块（PHP 端）
 * 保证 QQ / 微信 / Discord 等无 JS 爬虫抓取首页或文章页时能准确获取站点名、简介与绝对地址头像/封面
 */

function lh_request_origin(): string
{
    $forwardedProto = strtolower(trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443)
        || $forwardedProto === 'https';
    $scheme = $https ? 'https' : 'http';

    $rawHost = trim((string) ($_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''));
    if ($rawHost === '') {
        return '';
    }
    // 严格校验 Host 格式，防止 Host 头注入破坏 HTML 属性
    if (preg_match('/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i', $rawHost) !== 1) {
        return '';
    }
    return $scheme . '://' . $rawHost;
}

function lh_is_shareable_image(string $rawPath): bool
{
    $raw = trim($rawPath);
    if ($raw === '') {
        return false;
    }
    $clean = strtolower((string) preg_replace('/[?#].*$/', '', $raw));
    if (preg_match('/\.(?:jpe?g|png|gif|webp)$/', $clean) === 1) {
        return true;
    }
    if (preg_match('/^admin\/post-media\.php$/i', ltrim($clean, '/')) === 1) {
        return preg_match('/[?&]file=(?:cover|pimg)_[a-f0-9]+\.(?:jpe?g|png|gif|webp)(?:&|$)/i', $raw) === 1;
    }
    return preg_match('/^https?:\/\//i', $raw) === 1 && preg_match('/\.svg(?:$|[?#])/i', $raw) !== 1;
}

function lh_abs_media_url(string $rawPath, string $origin): string
{
    $clean = trim($rawPath);
    if (preg_match('/^https?:\/\//i', $clean) === 1) {
        return $clean;
    }
    $rel = ltrim($clean, '/');
    if ($rel === '') {
        $rel = 'assets/app-icon.svg';
    }
    return $origin !== '' ? ($origin . '/' . $rel) : $rel;
}

function lh_extract_site_description(array $content, string $fallback): string
{
    $intro = trim((string) preg_replace('/\s+/u', ' ', (string) ($content['intro'] ?? '')));
    if ($intro !== '') {
        return lh_limit_str($intro, 140);
    }
    if (!empty($content['intro_blocks']) && is_array($content['intro_blocks'])) {
        foreach ($content['intro_blocks'] as $blk) {
            if (!is_array($blk)) {
                continue;
            }
            if (array_key_exists('enabled', $blk) && !$blk['enabled']) {
                continue;
            }
            $txt = trim((string) preg_replace('/\s+/u', ' ', (string) ($blk['content'] ?? '')));
            if ($txt !== '') {
                return lh_limit_str($txt, 140);
            }
        }
    }
    return lh_limit_str($fallback, 140);
}

function lh_render_public_html_with_meta(string $htmlFile, string $pageKind = 'home'): string
{
    $rawHtml = @file_get_contents($htmlFile);
    if (!is_string($rawHtml) || $rawHtml === '') {
        return '';
    }
    if (!lh_is_installed()) {
        return $rawHtml;
    }

    try {
        $content = lh_public_content();
    } catch (Throwable $e) {
        return $rawHtml;
    }

    $siteName = trim((string) ($content['site_name'] ?? ''));
    if ($siteName === '') {
        $siteName = 'LiquidHome';
    }

    $tabTitle = trim((string) ($content['meta_title'] ?? ''));
    if ($tabTitle === '') {
        $tabTitle = $siteName;
    }
    $shareTitle = trim((string) ($content['share_title'] ?? ''));
    if ($shareTitle === '') {
        $shareTitle = $tabTitle;
    }
    $description = lh_extract_site_description($content, '个人主页 · 动态、照片与日常记录');
    $isHome = $pageKind === 'home';

    $origin = lh_request_origin();
    $avatarRaw = trim((string) ($content['avatar'] ?? ''));
    $shareRaw = lh_is_shareable_image($avatarRaw) ? $avatarRaw : 'assets/app-icon.svg';
    $shareImage = lh_abs_media_url($shareRaw, $origin);
    $faviconUrl = lh_is_shareable_image($avatarRaw) ? lh_abs_media_url($avatarRaw, $origin) : '';

    $reqPath = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
    if ($reqPath === '' || $reqPath === '/index.php' || $reqPath === '/index.html') {
        $reqPath = '/';
    }
    $canonicalUrl = $origin !== '' ? ($origin . $reqPath) : $reqPath;

    $safeTabTitle = lh_escape($tabTitle);
    $safeShareTitle = lh_escape($shareTitle);
    $safeDesc = lh_escape($description);
    $safeSite = lh_escape($siteName);
    $safeImg = lh_escape($shareImage);
    $safeUrl = lh_escape($canonicalUrl);
    $safeFav = $faviconUrl !== '' ? lh_escape($faviconUrl) : '';

    $html = $rawHtml;
    $introOff = (($content['module_switches']['intro_animation'] ?? true) === false);
    if ($introOff) {
        $html = (string) preg_replace_callback('/<html\b([^>]*)>/i', static function (array $m): string {
            if (stripos($m[1], 'data-intro-off=') !== false) {
                return '<html' . $m[1] . '>';
            }
            return '<html' . $m[1] . ' data-intro-off="1">';
        }, $html, 1);
    }

    $html = (string) preg_replace('/^\s*<meta\b[^>]*(?:property="og:[^"]+"|itemprop="[^"]+"|name="twitter:[^"]+")[^>]*>\r?\n?/im', '', $html);
    $html = (string) preg_replace('/<meta\b[^>]*(?:property="og:[^"]+"|itemprop="[^"]+"|name="twitter:[^"]+")[^>]*>/i', '', $html);

    $html = (string) preg_replace_callback('/<meta\b[^>]*name="description"[^>]*>/i', static fn(): string => '<meta name="description" content="' . $safeDesc . '">', $html, 1);

    $shareBlock = implode("\n", [
        '<title>' . $safeTabTitle . '</title>',
        '    <meta itemprop="name" content="' . $safeShareTitle . '">',
        '    <meta itemprop="description" content="' . $safeDesc . '">',
        '    <meta itemprop="image" content="' . $safeImg . '">',
        '    <meta property="og:title" content="' . $safeShareTitle . '">',
        '    <meta property="og:description" content="' . $safeDesc . '">',
        '    <meta property="og:type" content="website">',
        '    <meta property="og:url" content="' . $safeUrl . '">',
        '    <meta property="og:image" content="' . $safeImg . '">',
        '    <meta name="twitter:card" content="summary">',
        '    <meta name="twitter:title" content="' . $safeShareTitle . '">',
        '    <meta name="twitter:description" content="' . $safeDesc . '">',
        '    <meta name="twitter:image" content="' . $safeImg . '">',
    ]);

    $html = (string) preg_replace_callback('/<title>[\s\S]*?<\/title>/i', static fn(): string => $shareBlock, $html, 1);

    if ($safeFav !== '') {
        $html = (string) preg_replace_callback('/<link\b[^>]*rel="icon"[^>]*>/i', static fn(): string => '<link rel="icon" href="' . $safeFav . '">', $html, 1);
        $html = (string) preg_replace_callback('/<link\b[^>]*rel="apple-touch-icon"[^>]*>/i', static fn(): string => '<link rel="apple-touch-icon" href="' . $safeFav . '">', $html, 1);
    }

    $html = (string) preg_replace_callback('/<span class="xh-nav-brand-text">[\s\S]*?<\/span>/i', static fn(): string => '<span class="xh-nav-brand-text">' . $safeSite . '</span>', $html);

    if ($isHome) {
        $html = (string) preg_replace_callback('/<h1 class="g-title" id="gTitle" data-text="[^"]*">[\s\S]*?<\/h1>/i', static fn(): string => '<h1 class="g-title" id="gTitle" data-text="' . $safeSite . '">' . $safeSite . '</h1>', $html, 1);
        $html = (string) preg_replace_callback('/<span class="lh-footer-copy">[\s\S]*?<\/span>/i', static fn(): string => '<span class="lh-footer-copy">© 2026 ' . $safeSite . '</span>', $html, 1);
    }

    return $html;
}

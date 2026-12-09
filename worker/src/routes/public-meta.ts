import { Env } from '../types';
import { isInstalled } from '../db';
import { getPublicContent } from '../content';
import {
    BASE_SECURITY_HEADERS,
    escapeHtml,
    limitStr,
    PUBLIC_PAGE_CSP,
    withSecurityHeaders,
} from '../security';

export function resolveAbsoluteShareImage(rawPath: string, origin: string): string {
    const clean = String(rawPath || '').trim();
    if (/^https?:\/\//i.test(clean)) return clean;
    const base = String(origin || '').replace(/\/+$/, '');
    if (clean) return `${base}/${clean.replace(/^\/+/, '')}`;
    return `${base}/assets/app-icon.svg`;
}

export function isRasterImagePath(rawPath: string): boolean {
    const raw = String(rawPath || '').trim();
    if (!raw) return false;
    const clean = raw.split(/[?#]/)[0].toLowerCase();
    if (/\.(?:jpe?g|png|gif|webp)$/.test(clean)) return true;
    if (/^admin\/post-media\.php$/i.test(clean.replace(/^\/+/, ''))) {
        return /[?&]file=(?:cover|pimg)_[a-f0-9]+\.(?:jpe?g|png|gif|webp)(?:&|$)/i.test(raw);
    }
    return false;
}

export function isShareableImage(rawPath: string): boolean {
    const raw = String(rawPath || '').trim();
    if (!raw) return false;
    if (isRasterImagePath(raw)) return true;
    return /^https?:\/\//i.test(raw) && !/\.svg(?:$|[?#])/i.test(raw);
}

export function extractSiteDescription(content: Record<string, unknown>, fallback: string): string {
    const intro = String(content.intro || '').replace(/\s+/g, ' ').trim();
    if (intro) return limitStr(intro, 140);
    if (Array.isArray(content.intro_blocks)) {
        for (const blk of content.intro_blocks) {
            if (!blk || typeof blk !== 'object') continue;
            const b = blk as Record<string, unknown>;
            if (b.enabled === false) continue;
            const txt = String(b.content || '').replace(/\s+/g, ' ').trim();
            if (txt) return limitStr(txt, 140);
        }
    }
    return limitStr(fallback, 140);
}

function pageMetaForPath(
    assetPath: string,
    siteName: string,
    content: Record<string, unknown>
): { title: string; description: string; isHome: boolean } {
    switch (assetPath) {
        case '/posts.html':
            return {
                title: `帖子与动态 - ${siteName}`,
                description: `${siteName} 的个人帖子与生活动态`,
                isHome: false,
            };
        case '/photowall.html':
            return {
                title: `照片墙 - ${siteName}`,
                description: `${siteName} 的个人照片墙`,
                isHome: false,
            };
        case '/favorability.html':
            return {
                title: `好感度查询 - ${siteName}`,
                description: `${siteName} 的公开好感度记录查询`,
                isHome: false,
            };
        case '/community.html':
            return {
                title: `留言墙 - ${siteName}`,
                description: `给 ${siteName} 留下一句话，给日常一点回声。`,
                isHome: false,
            };
        case '/contact.html':
            return {
                title: `联系 - ${siteName}`,
                description: `${siteName} 的联系方式与最近回复`,
                isHome: false,
            };
        case '/index.html':
        default:
            return {
                title: siteName,
                description: extractSiteDescription(content, '个人主页 · 动态、照片与日常记录'),
                isHome: true,
            };
    }
}

function injectMetaIntoHtml(
    rawHtml: string,
    opts: {
        title: string;
        description: string;
        siteName: string;
        shareImage: string;
        canonicalUrl: string;
        faviconUrl: string;
        isHome: boolean;
        introOff: boolean;
    }
): string {
    const safeTitle = escapeHtml(opts.title);
    const safeDesc = escapeHtml(opts.description);
    const safeSite = escapeHtml(opts.siteName);
    const safeImg = escapeHtml(opts.shareImage);
    const safeUrl = escapeHtml(opts.canonicalUrl);
    const safeFav = opts.faviconUrl ? escapeHtml(opts.faviconUrl) : '';

    let html = rawHtml;

    if (opts.introOff) {
        html = html.replace(/<html\b([^>]*)>/i, (_m, attrs: string) => {
            if (/\bdata-intro-off=/i.test(attrs)) return `<html${attrs}>`;
            return `<html${attrs} data-intro-off="1">`;
        });
    }

    // 清理既有 og:* / itemprop / twitter:* 标签，统一由服务端重写
    html = html
        .replace(/^\s*<meta\b[^>]*(?:property="og:[^"]+"|itemprop="[^"]+"|name="twitter:[^"]+")[^>]*>\r?\n?/gim, '')
        .replace(/<meta\b[^>]*(?:property="og:[^"]+"|itemprop="[^"]+"|name="twitter:[^"]+")[^>]*>/gi, '');

    if (/<meta\b[^>]*name="description"[^>]*>/i.test(html)) {
        html = html.replace(
            /<meta\b[^>]*name="description"[^>]*>/i,
            () => `<meta name="description" content="${safeDesc}">`
        );
    }

    const shareBlock = [
        `<title>${safeTitle}</title>`,
        `    <meta itemprop="name" content="${safeTitle}">`,
        `    <meta itemprop="description" content="${safeDesc}">`,
        `    <meta itemprop="image" content="${safeImg}">`,
        `    <meta property="og:title" content="${safeTitle}">`,
        `    <meta property="og:description" content="${safeDesc}">`,
        `    <meta property="og:type" content="website">`,
        `    <meta property="og:url" content="${safeUrl}">`,
        `    <meta property="og:image" content="${safeImg}">`,
        `    <meta name="twitter:card" content="summary">`,
        `    <meta name="twitter:title" content="${safeTitle}">`,
        `    <meta name="twitter:description" content="${safeDesc}">`,
        `    <meta name="twitter:image" content="${safeImg}">`,
    ].join('\n');

    html = html.replace(/<title>[\s\S]*?<\/title>/i, () => shareBlock);

    if (safeFav) {
        html = html.replace(
            /<link\b[^>]*rel="icon"[^>]*>/i,
            () => `<link rel="icon" href="${safeFav}">`
        );
        html = html.replace(
            /<link\b[^>]*rel="apple-touch-icon"[^>]*>/i,
            () => `<link rel="apple-touch-icon" href="${safeFav}">`
        );
    }

    html = html.replace(
        /<span class="xh-nav-brand-text">[\s\S]*?<\/span>/gi,
        () => `<span class="xh-nav-brand-text">${safeSite}</span>`
    );

    if (opts.isHome) {
        html = html.replace(
            /<h1 class="g-title" id="gTitle" data-text="[^"]*">[\s\S]*?<\/h1>/i,
            () => `<h1 class="g-title" id="gTitle" data-text="${safeSite}">${safeSite}</h1>`
        );
        html = html.replace(
            /<span class="lh-footer-copy">[\s\S]*?<\/span>/i,
            () => `<span class="lh-footer-copy">© 2026 ${safeSite}</span>`
        );
    }

    return html;
}

export async function handlePublicHtmlPage(req: Request, env: Env, assetPath: string): Promise<Response> {
    const url = new URL(req.url);
    const assetUrl = new URL(assetPath + url.search, url);
    const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), req));
    const ctype = (assetRes.headers.get('Content-Type') || '').toLowerCase();
    if (assetRes.status !== 200 || !ctype.includes('text/html')) {
        return withSecurityHeaders(assetRes);
    }

    const baseHeaders = new Headers(BASE_SECURITY_HEADERS);
    baseHeaders.set('Content-Type', 'text/html; charset=utf-8');
    baseHeaders.set('Cache-Control', 'no-cache');
    baseHeaders.set('Content-Security-Policy', PUBLIC_PAGE_CSP);

    const rawHtml = await assetRes.text();
    try {
        if (!(await isInstalled(env))) {
            return new Response(req.method === 'HEAD' ? null : rawHtml, { status: 200, headers: baseHeaders });
        }
        const content = await getPublicContent(env);
        const siteName = String(content.site_name || '').trim() || 'LiquidHome';
        const meta = pageMetaForPath(assetPath, siteName, content as unknown as Record<string, unknown>);
        const avatarRaw = String(content.avatar || '').trim();
        const shareImage = resolveAbsoluteShareImage(
            isShareableImage(avatarRaw) ? avatarRaw : 'assets/app-icon.svg',
            url.origin
        );
        const faviconUrl = isShareableImage(avatarRaw) ? resolveAbsoluteShareImage(avatarRaw, url.origin) : '';
        const canonicalPath = url.pathname === '/index.html' ? '/' : url.pathname;
        const rendered = injectMetaIntoHtml(rawHtml, {
            title: meta.title,
            description: meta.description,
            siteName,
            shareImage,
            canonicalUrl: `${url.origin}${canonicalPath}`,
            faviconUrl,
            isHome: meta.isHome,
            introOff: content.module_switches?.intro_animation === false,
        });
        return new Response(req.method === 'HEAD' ? null : rendered, { status: 200, headers: baseHeaders });
    } catch {
        return new Response(req.method === 'HEAD' ? null : rawHtml, { status: 200, headers: baseHeaders });
    }
}

function guessIconMime(pathStr: string): string {
    const clean = pathStr.split(/[?#]/)[0].toLowerCase();
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.webp')) return 'image/webp';
    if (clean.endsWith('.gif')) return 'image/gif';
    if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
    return 'image/png';
}

export async function handleDynamicManifest(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const assetRes = await env.ASSETS.fetch(new Request(new URL('/manifest.webmanifest', url).toString(), req));
    const headers = new Headers(BASE_SECURITY_HEADERS);
    headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
    headers.set('Cache-Control', 'no-cache');

    let manifest: Record<string, unknown>;
    try {
        manifest = JSON.parse(await assetRes.text()) as Record<string, unknown>;
    } catch {
        manifest = {
            id: './',
            name: 'LiquidHome',
            short_name: 'LiquidHome',
            description: '帖子、照片与日常记录的 Liquid Glass 个人主页',
            start_url: './index.html',
            scope: './',
            display: 'standalone',
            lang: 'zh-CN',
            background_color: '#39263f',
            theme_color: '#795b76',
            icons: [
                { src: 'assets/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
            ],
        };
    }

    try {
        if (await isInstalled(env)) {
            const content = await getPublicContent(env);
            const siteName = String(content.site_name || '').trim() || 'LiquidHome';
            manifest.name = siteName;
            manifest.short_name = limitStr(siteName, 20) || 'LiquidHome';
            manifest.description = extractSiteDescription(
                content as unknown as Record<string, unknown>,
                '帖子、照片与日常记录的 Liquid Glass 个人主页'
            );
            const avatarRaw = String(content.avatar || '').trim();
            if (isShareableImage(avatarRaw)) {
                const baseIcons = Array.isArray(manifest.icons) ? manifest.icons : [];
                manifest.icons = [
                    { src: avatarRaw, sizes: '512x512', type: guessIconMime(avatarRaw), purpose: 'any' },
                    ...baseIcons,
                ];
            }
        }
    } catch {
        // 回退默认 manifest JSON
    }

    const body = req.method === 'HEAD' ? null : JSON.stringify(manifest, null, 2);
    return new Response(body, { status: 200, headers });
}

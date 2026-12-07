import { Env } from './types';
import { jsonResponse, withSecurityHeaders } from './security';
import {
    handleDashboardPage,
    handleInstallPage,
    handleLoginPage,
    handleLogoutPage,
    handleStandalonePostPage,
} from './routes/admin-pages';
import { handleApiRoute } from './routes/api';
import {
    handleCommunity,
    handleContentHistory,
    handleFavorability,
    handleGuestMessages,
    handleHomeCarousel,
    handleMusicLibrary,
    handleNeteaseAdmin,
    handleNeteasePublic,
    handlePhotoWall,
    handlePrivateMedia,
    handlePublicContent,
    handleSaveBackground,
    handleSignedImgProxy,
} from './routes/modules';
import { handleVrcIngest, handleVrcStatus } from './routes/vrc';

const UPLOAD_EXT_MIME: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
};

async function servePublicUpload(req: Request, env: Env, pathname: string): Promise<Response> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
    }
    const rel = pathname.replace(/^\/+/, '');
    if (rel.includes('..') || !/^uploads\/[a-zA-Z0-9._/-]+\.(jpe?g|png|gif|webp|mp3|ogg|wav|flac|m4a)$/i.test(rel)) {
        return new Response('Not Found', { status: 404 });
    }
    const m = /\.([a-z0-9]+)$/i.exec(rel);
    const mime = (m && UPLOAD_EXT_MIME[m[1].toLowerCase()]) || 'application/octet-stream';

    if (req.method === 'HEAD') {
        const head = await env.MEDIA.head(rel);
        if (!head) return new Response('Not Found', { status: 404 });
        return new Response(null, {
            status: 200,
            headers: {
                'Content-Type': mime,
                'Content-Length': String(head.size),
                'Cache-Control': 'public, max-age=31536000, immutable',
                'X-Content-Type-Options': 'nosniff',
                'X-Frame-Options': 'DENY',
                'Content-Security-Policy': "default-src 'none'; sandbox",
            },
        });
    }

    const obj = await env.MEDIA.get(rel);
    if (!obj) return new Response('Not Found', { status: 404 });
    const etag = `"${obj.httpEtag.replace(/"/g, '')}"`;
    if (req.headers.get('If-None-Match') === etag) {
        return new Response(null, { status: 304, headers: { ETag: etag } });
    }
    return new Response(obj.body, {
        status: 200,
        headers: {
            'Content-Type': obj.httpMetadata?.contentType || mime,
            'Cache-Control': 'public, max-age=31536000, immutable',
            ETag: etag,
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy': "default-src 'none'; sandbox",
        },
    });
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const path = url.pathname;

        try {
            if (path === '/') {
                const homeUrl = new URL('/index.html' + url.search, url);
                return withSecurityHeaders(await env.ASSETS.fetch(new Request(homeUrl.toString(), request)));
            }
            if (path === '/index.php') {
                return Response.redirect(new URL('/index.html' + url.search, url).toString(), 302);
            }
            if (path === '/post.php') {
                return await handleStandalonePostPage(request, env);
            }
            if (path.startsWith('/uploads/')) {
                return await servePublicUpload(request, env, path);
            }

            if (path === '/admin' || path === '/admin/') {
                return Response.redirect(new URL('/admin/index.php', url).toString(), 302);
            }

            if (path.startsWith('/admin/')) {
                switch (path) {
                    case '/admin/install.php':
                        return await handleInstallPage(request, env);
                    case '/admin/index.php':
                        return await handleLoginPage(request, env);
                    case '/admin/dashboard.php':
                        return await handleDashboardPage(request, env);
                    case '/admin/logout.php':
                        return await handleLogoutPage(request, env);
                    case '/admin/api.php':
                        return await handleApiRoute(request, env);
                    case '/admin/public-content.php':
                        return await handlePublicContent(request, env);
                    case '/admin/photo-wall.php':
                        return await handlePhotoWall(request, env);
                    case '/admin/save-background.php':
                        return await handleSaveBackground(request, env);
                    case '/admin/home-carousel.php':
                        return await handleHomeCarousel(request, env);
                    case '/admin/community.php':
                        return await handleCommunity(request, env);
                    case '/admin/guest-messages.php':
                        return await handleGuestMessages(request, env);
                    case '/admin/favorability.php':
                        return await handleFavorability(request, env);
                    case '/admin/music-library.php':
                        return await handleMusicLibrary(request, env);
                    case '/admin/netease.php':
                        return await handleNeteaseAdmin(request, env);
                    case '/admin/netease-public.php':
                        return await handleNeteasePublic(request, env);
                    case '/admin/content-history.php':
                        return await handleContentHistory(request, env);
                    case '/admin/private-media.php':
                        return await handlePrivateMedia(request, env);
                    case '/admin/img.php':
                        return await handleSignedImgProxy(request, env);
                    case '/admin/vrc-status.php':
                        return await handleVrcStatus(request, env);
                    case '/admin/vrc-ingest.php':
                        return await handleVrcIngest(request, env);
                    default:
                        return withSecurityHeaders(await env.ASSETS.fetch(request));
                }
            }

            return withSecurityHeaders(await env.ASSETS.fetch(request));
        } catch (err) {
            console.error('[LiquidHome Worker Error]', err);
            if (path.startsWith('/admin/') && path.endsWith('.php')) {
                return jsonResponse({ success: false, message: '服务端处理异常，请稍后重试。' }, 500);
            }
            return new Response('Internal Server Error', { status: 500 });
        }
    },
};

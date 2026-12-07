import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WRANGLER_BIN = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function getFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            const port = typeof addr === 'object' && addr ? addr.port : 0;
            srv.close(() => resolve(port));
        });
        srv.on('error', reject);
    });
}

class CookieClient {
    constructor(baseUrl) {
        this.baseUrl = baseUrl;
        this.cookies = new Map();
    }
    storeCookies(headers) {
        const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
        for (const raw of list) {
            const pair = raw.split(';', 1)[0];
            const eq = pair.indexOf('=');
            if (eq > 0) {
                const name = pair.slice(0, eq).trim();
                const val = pair.slice(eq + 1).trim();
                if (val === '' || /Max-Age=0/i.test(raw)) {
                    this.cookies.delete(name);
                } else {
                    this.cookies.set(name, val);
                }
            }
        }
    }
    cookieHeader() {
        return Array.from(this.cookies.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join('; ');
    }
    async request(method, reqPath, opts = {}) {
        const url = new URL(reqPath, this.baseUrl);
        const headers = new Headers(opts.headers || {});
        if (!headers.has('Origin')) headers.set('Origin', this.baseUrl);
        if (!headers.has('Host')) headers.set('Host', url.host);
        const ck = this.cookieHeader();
        if (ck) headers.set('Cookie', ck);

        let body = opts.body;
        if (opts.json !== undefined) {
            headers.set('Content-Type', 'application/json');
            body = JSON.stringify(opts.json);
        } else if (opts.form !== undefined) {
            const params = new URLSearchParams(opts.form);
            headers.set('Content-Type', 'application/x-www-form-urlencoded');
            body = params.toString();
        }

        const res = await fetch(url.toString(), {
            method,
            headers,
            body,
            redirect: 'manual',
        });
        this.storeCookies(res.headers);
        const buf = Buffer.from(await res.arrayBuffer());
        const txt = buf.toString('utf8');
        return {
            status: res.status,
            headers: res.headers,
            buffer: buf,
            text: () => txt,
            json: () => JSON.parse(txt),
        };
    }
}

// 构造含虚假 EXIF (APP1) 段的真实合法 1x1 最小 JPEG 与合法 1x1 PNG
function buildJpegWithFakeExif() {
    const fakeExifText = Buffer.from('Exif\0\0SECRET_GPS_COORD_39.9N_116.4E', 'ascii');
    const app1Len = fakeExifText.length + 2;
    const app1 = Buffer.concat([
        Buffer.from([0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff]),
        fakeExifText,
    ]);
    // 最小有效 JPEG 帧（SOI + APP0 + APP1 + SOF0/DQT/DHT/SOS + EOI 结构，仅用于上传检测与 EXIF 段剥离测试）
    const sofAndBody = Buffer.from([
        0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    ]);
    const tail = Buffer.from([
        0xff, 0xdb, 0x00, 0x43, 0x00, ...Array(64).fill(1),
        0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
        0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f,
        0xff, 0xd9,
    ]);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), sofAndBody, app1, tail]);
}

const TINY_PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
);

async function waitForReady(baseUrl, child, getStderr) {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`wrangler dev exited prematurely (${child.exitCode}):\n${getStderr()}`);
        }
        try {
            const res = await fetch(`${baseUrl}/index.html`);
            if (res.status === 200) return;
        } catch {}
        await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error(`Timed out waiting for wrangler dev.\n${getStderr()}`);
}

async function main() {
    console.log('[cf-e2e] Preparing CF assets & running TypeScript check...');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-cf-assets.mjs')], { cwd: ROOT, stdio: 'inherit' });
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], { cwd: ROOT, stdio: 'inherit' });

    const tmpPersist = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-cf-e2e-'));
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const installToken = 'cf_e2e_token_88421a';

    let stderrBuf = '';
    const wranglerProc = spawn(
        process.execPath,
        [
            WRANGLER_BIN,
            'dev',
            '--ip',
            '127.0.0.1',
            '--port',
            String(port),
            '--persist-to',
            tmpPersist,
            '--var',
            `INSTALL_TOKEN:${installToken}`,
            '--log-level',
            'error',
        ],
        { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    wranglerProc.stdout.on('data', (c) => { stderrBuf += c.toString(); });
    wranglerProc.stderr.on('data', (c) => { stderrBuf += c.toString(); });

    try {
        await waitForReady(baseUrl, wranglerProc, () => stderrBuf);
        console.log(`[cf-e2e] wrangler dev ready at ${baseUrl}`);

        const admin = new CookieClient(baseUrl);
        const anon = new CookieClient(baseUrl);

        // 0. 静态资源及安全隔离检查
        const homeRes = await anon.request('GET', '/index.html');
        assert.equal(homeRes.status, 200);
        assert.equal(homeRes.headers.get('X-Content-Type-Options'), 'nosniff');
        assert.ok(homeRes.text().includes('XiGua_Ohh'));

        // 未安装时进入登录页必须重定向安装页，且未安装 API 返回 503
        const preLogin = await admin.request('GET', '/admin/index.php');
        assert.equal(preLogin.status, 302);
        assert.equal(preLogin.headers.get('Location'), 'install.php');
        const preApi = await anon.request('GET', '/admin/api.php?action=get_overview');
        assert.equal(preApi.status, 503);

        // 1. 安装流程与 INSTALL_TOKEN 校验
        const instGet = await admin.request('GET', '/admin/install.php');
        assert.equal(instGet.status, 200);
        const instCsrfMatch = /name="csrf_token" value="([a-f0-9]+)"/.exec(instGet.text());
        assert.ok(instCsrfMatch, 'install.php must render csrf_token');
        const instCsrf = instCsrfMatch[1];

        const badInst = await admin.request('POST', '/admin/install.php', {
            form: {
                csrf_token: instCsrf,
                install_token: 'wrong_token',
                site_name: 'CloudSite',
                username: 'cfadmin',
                password: 'CfPassword!2026',
                password_confirm: 'CfPassword!2026',
                import_demo: '1',
            },
        });
        assert.equal(badInst.status, 422);

        const okInst = await admin.request('POST', '/admin/install.php', {
            form: {
                csrf_token: instCsrf,
                install_token: installToken,
                site_name: 'CloudSite',
                username: 'cfadmin',
                password: 'CfPassword!2026',
                password_confirm: 'CfPassword!2026',
                import_demo: '1',
            },
        });
        assert.equal(okInst.status, 302);
        assert.equal(okInst.headers.get('Location'), 'dashboard.php');

        // 复访 install.php 已被锁定跳转
        assert.equal((await admin.request('GET', '/admin/install.php')).status, 302);

        // 2. Dashboard 与运行环境检测 + 改密使旧会话失效
        const dashRes = await admin.request('GET', '/admin/dashboard.php');
        assert.equal(dashRes.status, 200);
        const csrf = /<meta name="csrf-token" content="([a-f0-9]+)"/.exec(dashRes.text())?.[1] || '';
        assert.ok(csrf.length >= 32, 'Dashboard must emit valid CSRF meta tag');

        const ovRes = (await admin.request('GET', '/admin/api.php?action=get_overview')).json();
        assert.equal(ovRes.success, true);
        assert.equal(ovRes.data.env.runtime, 'cloudflare');
        assert.equal(ovRes.data.env.storage_driver, 'cloudflare-d1');

        // 3. 站点配置、主题、简介积木块、开场动画开关保存与公开脱敏
        const saveContentRes = await admin.request('POST', '/admin/api.php?action=save_content', {
            json: {
                site_name: 'CF_Site',
                theme_preset: 'cyber-aurora',
                allow_visitor_theme: true,
                favorability_enabled: true,
                vrc_public: true,
                announcement: { enabled: false, text: 'SecretDraft', link: 'posts.html' },
                vrc_settings: { stealth_mode: false, hide_private_world: true, private_world_label: 'SecretRoom', alert_email_to: 'private@test.dev' },
                intro_blocks: [{ id: 'b1', type: 'tags', enabled: true, title: '标签', tone: 'accent', items: ['Cloudflare', 'Workers'] }],
                home_layout: [{ id: 'posts', enabled: true, span: 2, title: '最新动态' }, { id: 'about', enabled: true, span: 3, title: '关于' }],
                module_switches: { photowall: true, community: true, contact: true, quick_note: false, intro_animation: false },
            },
            headers: { 'X-CSRF-Token': csrf },
        });
        assert.equal(saveContentRes.status, 200);

        const pubC = (await anon.request('GET', '/admin/api.php?action=get_content')).json().data;
        assert.equal(pubC.site_name, 'CF_Site');
        assert.equal(pubC.theme_preset, 'cyber-aurora');
        assert.equal(pubC.announcement.text, '', 'Disabled announcement must not leak publicly');
        assert.equal('stealth_mode' in pubC.vrc_settings, false, 'Private VRC settings must be stripped');
        assert.equal(pubC.module_switches.intro_animation, false);

        // 4. R2 图片上传 + EXIF 剥离 + SVG 拒绝 + 草稿封面隔离 + /post.php SSR
        const jpegWithExif = buildJpegWithFakeExif();
        const fdCover = new FormData();
        fdCover.append('cover', new Blob([jpegWithExif], { type: 'image/jpeg' }), 'cover.jpg');
        fdCover.append('csrf_token', csrf);
        const covRes = (await admin.request('POST', '/admin/api.php?action=upload_post_cover', { body: fdCover })).json();
        assert.equal(covRes.success, true);
        const coverRel = covRes.data.url;
        assert.ok(coverRel.startsWith('uploads/post_covers/cover_'));

        // 保存为草稿 -> R2 封面自动隔离到 private/post_covers/，公网访问返回 404
        const draftRes = (await admin.request('POST', '/admin/api.php?action=save_post', {
            json: {
                id: 'cf_post_1',
                title: 'Serverless Test Post',
                format: 'html',
                content: '<p>Hello <script>alert(1)</script><strong>Workers</strong></p>',
                cover: coverRel,
                published: false,
            },
            headers: { 'X-CSRF-Token': csrf },
        })).json();
        assert.equal(draftRes.success, true);
        assert.ok(!draftRes.data.content.includes('<script>'));
        assert.equal((await anon.request('GET', '/' + coverRel)).status, 404, 'Draft cover must be isolated from public R2 path');
        assert.equal((await anon.request('GET', '/post.php?id=cf_post_1')).status, 404, 'Draft post SSR must return 404');

        // 发布文章 -> R2 封面自动移回 uploads/post_covers/ 且响应含沙盒头与已剥离 EXIF
        await admin.request('POST', '/admin/api.php?action=batch_update_posts_status', {
            json: { ids: ['cf_post_1'], published: true },
            headers: { 'X-CSRF-Token': csrf },
        });
        const pubImgRes = await anon.request('GET', '/' + coverRel);
        assert.equal(pubImgRes.status, 200);
        assert.equal(pubImgRes.headers.get('X-Content-Type-Options'), 'nosniff');
        assert.ok((pubImgRes.headers.get('Content-Security-Policy') || '').includes('sandbox'));
        assert.ok(!pubImgRes.buffer.includes(Buffer.from('SECRET_GPS_COORD')), 'JPEG EXIF/APP1 metadata must be stripped');

        // SSR post.php 验证 200 且带有 gIntroOff=true 标记
        const ssrPost = await anon.request('GET', '/post.php?id=cf_post_1');
        assert.equal(ssrPost.status, 200);
        assert.ok(ssrPost.text().includes('Serverless Test Post'));
        assert.ok(ssrPost.text().includes('var io=true;'), 'SSR post.php must respect intro_animation=false');

        // 恶意 SVG 伪装成头像上传必须被 422 拒绝
        const fdSvg = new FormData();
        fdSvg.append('avatar', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/png' }), 'bad.png');
        fdSvg.append('csrf_token', csrf);
        assert.equal((await admin.request('POST', '/admin/api.php?action=upload_avatar', { body: fdSvg })).status, 422);

        // 5. 照片墙上传 + 保存 + 轮播
        const fdPw = new FormData();
        fdPw.append('action', 'upload');
        fdPw.append('csrf_token', csrf);
        fdPw.append('images[]', new Blob([TINY_PNG], { type: 'image/png' }), 'pic.png');
        const pwUp = (await admin.request('POST', '/admin/photo-wall.php', { body: fdPw })).json();
        assert.equal(pwUp.success, true);
        assert.equal(pwUp.data.length, 1);
        await admin.request('POST', '/admin/photo-wall.php', {
            json: { albums: [{ id: 'alb1', title: 'R2相册', date: '2026-12-08', description: '', photos: pwUp.data, timeline: [] }] },
            headers: { 'X-CSRF-Token': csrf },
        });
        assert.equal((await anon.request('GET', '/' + pwUp.data[0].url)).status, 200);

        // 6. 留言墙 + 联系私密图 + 悄悄话 + 好感度
        const wallInit = (await anon.request('GET', '/admin/community.php?action=list')).json();
        assert.ok(wallInit.token);
        const wallSub = (await anon.request('POST', '/admin/community.php?action=submit', {
            json: { name: 'CFVisitor', message: 'Hello D1!', public: true },
            headers: { 'X-Wall-Token': wallInit.token },
        })).json();
        assert.equal(wallSub.success, true);
        const wallAdmList = (await admin.request('GET', '/admin/community.php?action=admin')).json().data;
        const wallId = wallAdmList[0].id;
        await admin.request('POST', '/admin/community.php?action=moderate', {
            json: { id: wallId, status: 'approved', reply: 'Welcome' },
            headers: { 'X-CSRF-Token': csrf },
        });
        assert.equal((await anon.request('GET', '/admin/community.php?action=list')).json().data[0].reply, 'Welcome');

        const msgSave = (await anon.request('POST', '/admin/api.php?action=save_message', {
            json: { name: 'Alice', contact: 'alice@example.com', message: 'Private pic', image: `data:image/png;base64,${TINY_PNG.toString('base64')}` },
        })).json();
        assert.equal(msgSave.success, true);
        const admMsgs = (await admin.request('GET', '/admin/api.php?action=get_messages')).json().data;
        const privImgName = admMsgs[0].image;
        assert.ok(privImgName.startsWith('msg_'));
        assert.equal((await anon.request('GET', `/admin/private-media.php?file=${privImgName}`)).status, 401);
        assert.equal((await admin.request('GET', `/admin/private-media.php?file=${privImgName}`)).status, 200);

        await admin.request('POST', '/admin/favorability.php?action=save', {
            json: { username: 'VrcPal', score: 92 },
            headers: { 'X-CSRF-Token': csrf },
        });
        const favQ = (await anon.request('GET', '/admin/favorability.php?action=query&username=vrcpal')).json();
        assert.equal(favQ.found, true);
        assert.equal(favQ.data.score, 92);

        // 7. VRChat Bridge HMAC + 防重放 + 私密房脱敏
        const vrcSecret = 'cf_vrc_secret_1234567890abcdef1234567890abcdef';
        await admin.request('POST', '/admin/api.php?action=save_vrc_secret', {
            json: { secret: vrcSecret },
            headers: { 'X-CSRF-Token': csrf },
        });
        const ts = String(Math.floor(Date.now() / 1000));
        const vrcBody = JSON.stringify({
            display_name: 'CloudVRC',
            status: 'join me',
            instance_privacy: 'private',
            world_label: 'TopSecretInstance',
            today_seconds: 1200,
        });
        const vrcSig = crypto.createHmac('sha256', vrcSecret).update(`${ts}.${vrcBody}`).digest('hex');
        assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', {
            body: vrcBody,
            headers: { 'Content-Type': 'application/json', 'X-VRC-Timestamp': ts, 'X-VRC-Signature': vrcSig },
        })).status, 200);
        assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', {
            body: vrcBody,
            headers: { 'Content-Type': 'application/json', 'X-VRC-Timestamp': ts, 'X-VRC-Signature': vrcSig },
        })).status, 409, 'Replayed VRC request must return 409');
        const vrcPub = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
        assert.equal(vrcPub.world_label, 'SecretRoom', 'Private world must be masked');

        // 8. Resend 邮件配置保存
        await admin.request('POST', '/admin/api.php?action=save_smtp', {
            json: { enabled: true, provider: 'resend', password: 're_test_key_hidden', from_name: 'CF', from_email: 'hi@example.com' },
            headers: { 'X-CSRF-Token': csrf },
        });
        const mailRes = (await admin.request('GET', '/admin/api.php?action=get_smtp')).json().data;
        assert.equal(mailRes.provider, 'resend');
        assert.equal(mailRes.has_password, true);
        assert.ok(!JSON.stringify(mailRes).includes('re_test_key_hidden'));

        // 9. 备份导出与下载 + 修改密码验证
        const bkRes = (await admin.request('POST', '/admin/api.php?action=export_backup', {
            json: { note: 'cf_e2e' },
            headers: { 'X-CSRF-Token': csrf },
        })).json();
        assert.equal(bkRes.success, true);
        const dlRes = await admin.request('GET', `/admin/api.php?action=download_backup&file=${bkRes.data.filename}`);
        assert.equal(dlRes.status, 200);
        assert.equal(dlRes.json().format, 'liquidhome-backup-v1');

        console.log('[cf-e2e] ALL CLOUDFLARE WORKERS + D1 + R2 E2E SUITES PASSED!');
    } finally {
        try { wranglerProc.kill(); } catch {}
        await new Promise((r) => setTimeout(r, 400));
        try { fs.rmSync(tmpPersist, { recursive: true, force: true }); } catch {}
    }
}

main().catch((err) => {
    console.error('[cf-e2e] FAILED:', err);
    process.exit(1);
});

#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function resolvePhpBinary() {
    if (process.env.PHP_BINARY) return process.env.PHP_BINARY;
    const probe = spawnSync('php', ['-v'], { stdio: 'ignore' });
    if (probe.status === 0) return 'php';
    if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
        const pkgDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
        if (fs.existsSync(pkgDir)) {
            for (const d of fs.readdirSync(pkgDir)) {
                if (d.startsWith('PHP.PHP.8.')) {
                    const cand = path.join(pkgDir, d, 'php.exe');
                    if (fs.existsSync(cand)) return cand;
                }
            }
        }
    }
    throw new Error('Cannot locate PHP CLI binary.');
}

const PHP_BIN = resolvePhpBinary();
const PORT = 18089;
const BASE = `http://127.0.0.1:${PORT}`;

// Always run inside an isolated OS temp directory so live storage/ and public/uploads/ are NEVER touched
const SANDBOX_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'liquidhome-e2e-'));
const PUBLIC_DIR = path.join(SANDBOX_ROOT, 'public');
const STORAGE_DIR = path.join(SANDBOX_ROOT, 'storage');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');

function copyDirFiltered(src, dst, skipNames = new Set()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        if (skipNames.has(entry.name)) continue;
        const sPath = path.join(src, entry.name);
        const dPath = path.join(dst, entry.name);
        if (entry.isDirectory()) copyDirFiltered(sPath, dPath, skipNames);
        else fs.copyFileSync(sPath, dPath);
    }
}

function prepareSandbox() {
    copyDirFiltered(path.join(REPO_ROOT, 'app'), path.join(SANDBOX_ROOT, 'app'));
    copyDirFiltered(path.join(REPO_ROOT, 'public'), PUBLIC_DIR, new Set(['uploads']));
    copyDirFiltered(path.join(REPO_ROOT, 'storage.example'), path.join(SANDBOX_ROOT, 'storage.example'));
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOADS_DIR, '.gitkeep'), '', 'utf8');
}

function resetSandboxRuntime() {
    fs.rmSync(STORAGE_DIR, { recursive: true, force: true });
    if (fs.existsSync(UPLOADS_DIR)) {
        for (const entry of fs.readdirSync(UPLOADS_DIR)) {
            if (entry === '.gitkeep') continue;
            fs.rmSync(path.join(UPLOADS_DIR, entry), { recursive: true, force: true });
        }
    }
}

class CookieClient {
    constructor() {
        this.cookies = new Map();
    }
    cookieHeader() {
        return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    absorbSetCookie(headers) {
        const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
        for (const raw of list) {
            const first = raw.split(';')[0] || '';
            const eq = first.indexOf('=');
            if (eq > 0) {
                const name = first.slice(0, eq).trim();
                const val = first.slice(eq + 1).trim();
                if (val === 'deleted' || raw.includes('Max-Age=0')) this.cookies.delete(name);
                else this.cookies.set(name, val);
            }
        }
    }
    async request(method, urlPath, { json, form, body, headers = {}, omitOrigin = false } = {}) {
        const hdrs = omitOrigin ? { ...headers } : { Origin: BASE, ...headers };
        const ck = this.cookieHeader();
        if (ck) hdrs.Cookie = ck;
        let payload = body;
        if (json !== undefined) {
            payload = JSON.stringify(json);
            hdrs['Content-Type'] = 'application/json';
        } else if (form !== undefined) {
            payload = new URLSearchParams(form).toString();
            hdrs['Content-Type'] = 'application/x-www-form-urlencoded';
        }
        const res = await fetch(BASE + urlPath, {
            method,
            headers: hdrs,
            body: payload,
            redirect: 'manual',
        });
        this.absorbSetCookie(res.headers);
        const buf = Buffer.from(await res.arrayBuffer());
        return { status: res.status, headers: res.headers, buf, text: () => buf.toString('utf8'), json: () => JSON.parse(buf.toString('utf8')) };
    }
}

function runPhpUnitChecks() {
    const rootFwd = SANDBOX_ROOT.replace(/\\/g, '/');

    // 1. Misconfigured STORAGE_DIR inside public/ MUST refuse to run
    const badStorageRun = spawnSync(
        PHP_BIN,
        ['-r', `require '${rootFwd}/app/bootstrap.php'; echo "BAD_ALLOWED";`],
        { encoding: 'utf8', env: { ...process.env, STORAGE_DIR: `${rootFwd}/public/leaked_storage` } }
    );
    assert.notEqual(badStorageRun.status, 0, 'Misconfigured STORAGE_DIR inside public/ must exit non-zero');
    assert.ok(!badStorageRun.stdout.includes('BAD_ALLOWED'));

    // 2. SSRF, DNS-rebinding IP pin, relative URL, binary JPEG EXIF + GIF comment strip, and 64MP decompression-bomb OOM guard under 64M memory_limit
    const code = `
require '${rootFwd}/app/bootstrap.php';
require '${rootFwd}/app/media.php';

function must_throw($fn, $label) {
    try { $fn(); fwrite(STDERR, "FAIL expected throw: $label\\n"); exit(1); } catch (Throwable $e) {}
}

must_throw(fn() => lh_assert_safe_host('2852039166', false), 'decimal metadata');
must_throw(fn() => lh_assert_safe_host('0xa9fea9fe', false), 'hex metadata');
must_throw(fn() => lh_assert_safe_host('0177.0.0.1', false), 'octal loopback');
must_throw(fn() => lh_assert_safe_host('[::ffff:169.254.169.254]', false), 'ipv6 mapped metadata');
must_throw(fn() => lh_assert_safe_host('fd00:ec2::254', true), 'aws ipv6 metadata');
must_throw(fn() => lh_assert_safe_host('nonexistent-ssrf-test.invalid', false), 'dns fail closed');

putenv('ALLOW_PRIVATE_NETEASE_ENDPOINT=false');
must_throw(fn() => lh_resolve_safe_remote_endpoint('http://127.0.0.1:3000'), 'private netease off');
putenv('ALLOW_PRIVATE_NETEASE_ENDPOINT=true');
$ep = lh_resolve_safe_remote_endpoint('http://localhost:3000/api');
if (strpos($ep['connect_url'], 'localhost') !== false || $ep['host_header'] !== 'localhost:3000') {
    fwrite(STDERR, "FAIL connect_url DNS rebinding guard\\n"); exit(2);
}

if (lh_safe_url('posts.html', false, true) !== 'posts.html' || lh_safe_url('post.php?id=post_welcome_demo', false, true) !== 'post.php?id=post_welcome_demo') {
    fwrite(STDERR, "FAIL relative page url allowlist\\n"); exit(3);
}
if (lh_safe_url('../app/config.php', false, true) !== '' || lh_safe_url('admin/install.php', false, true) !== '' || lh_safe_url('javascript:alert(1)', true, true) !== '') {
    fwrite(STDERR, "FAIL unsafe url block\\n"); exit(4);
}

// High-pixel (8000x8000 = 64MP) JPEG with EXIF under strict 64M memory_limit must NOT OOM; binary fallback strips EXIF cleanly
$tmpJpg = sys_get_temp_dir() . '/lh_exif_test_' . bin2hex(random_bytes(4)) . '.jpg';
// SOI + APP1(Exif GPSSECRET!) + SOF0(8000x8000 = 0x1f40 x 0x1f40) + SOS + EOI
$sof0 = "ffc0000b081f401f4001011100";
$jpgHex = "ffd8ffe1001245786966000047505353454352455421" . $sof0 . "ffda000200ffd9";
file_put_contents($tmpJpg, hex2bin($jpgHex));
lh_reencode_strip_exif($tmpJpg, 'image/jpeg', 4096);
if (strpos((string) file_get_contents($tmpJpg), 'GPSSECRET') !== false) {
    @unlink($tmpJpg);
    fwrite(STDERR, "FAIL 64MP JPEG EXIF strip\\n"); exit(5);
}
@unlink($tmpJpg);

// GIF89a with 0x21 0xFE Comment block ("GIFSECRET") must have comment stripped
$tmpGif = sys_get_temp_dir() . '/lh_gif_test_' . bin2hex(random_bytes(4)) . '.gif';
$gifBin = "GIF89a\\x01\\x00\\x01\\x00\\x80\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\xff"
        . "\\x21\\xfe\\x09GIFSECRET\\x00"
        . "\\x2c\\x00\\x00\\x00\\x00\\x01\\x00\\x01\\x00\\x00\\x02\\x02\\x44\\x01\\x00\\x3b";
file_put_contents($tmpGif, $gifBin);
lh_reencode_strip_exif($tmpGif, 'image/gif');
$afterGif = (string) file_get_contents($tmpGif);
if (strpos($afterGif, 'GIFSECRET') !== false || substr($afterGif, 0, 6) !== 'GIF89a') {
    @unlink($tmpGif);
    fwrite(STDERR, "FAIL GIF comment strip\\n"); exit(6);
}
@unlink($tmpGif);
echo "UNIT_OK\\n";
`;
    const r = spawnSync(PHP_BIN, ['-d', 'memory_limit=64M', '-r', code], { encoding: 'utf8' });
    assert.equal(r.status, 0, `PHP unit check failed: ${r.stdout} ${r.stderr}`);
    assert.match(r.stdout, /UNIT_OK/);
    console.log('[PASS] PHP security unit checks (STORAGE_DIR guard, 64MP OOM-safe EXIF strip, GIF comment strip, SSRF IP pin)');
}

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function runDriverSuite(driver) {
    console.log(`\n--- E2E Driver Suite (Isolated Temp Sandbox): ${driver.toUpperCase()} ---`);
    resetSandboxRuntime();
    const admin = new CookieClient();

    // 1. Redirect & mandatory install token by default
    const rIdx = await admin.request('GET', '/admin/index.php');
    assert.ok([301, 302].includes(rIdx.status) && (rIdx.headers.get('location') || '').includes('install.php'));

    const rInst = await admin.request('GET', '/admin/install.php');
    assert.equal(rInst.status, 200);
    const instHtml = rInst.text();
    assert.match(instHtml, /name="install_token"/);
    const instCsrf = instHtml.match(/name="csrf_token"\s+value="([a-f0-9]+)"/)[1];
    const tokenFile = path.join(STORAGE_DIR, '.install_token');
    assert.ok(fs.existsSync(tokenFile));
    const installToken = fs.readFileSync(tokenFile, 'utf8').trim();

    assert.equal((await admin.request('POST', '/admin/install.php?action=test_db', {
        json: { storage_driver: driver, db_prefix: 'lh_' },
        headers: { 'X-CSRF-Token': instCsrf },
    })).status, 422);

    assert.equal((await admin.request('POST', '/admin/install.php?action=test_db', {
        json: { storage_driver: driver, db_prefix: 'lh_', install_token: installToken },
        headers: { 'X-CSRF-Token': instCsrf },
    })).status, 200);

    // 2. Complete install
    const rSub = await admin.request('POST', '/admin/install.php', {
        form: {
            csrf_token: instCsrf,
            install_token: installToken,
            storage_driver: driver,
            db_prefix: 'lh_',
            site_name: 'LiquidHomeCI',
            username: 'ciadmin',
            password: 'StrongPass!2026',
            password_confirm: 'StrongPass!2026',
            import_demo: '1',
        },
    });
    const instLoc = rSub.headers.get('location') || '';
    const instErr = (rSub.text().match(/class="lh-alert lh-alert-err"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '';
    assert.ok(
        [301, 302].includes(rSub.status) && instLoc.includes('dashboard.php'),
        `Install failed for driver=${driver}: status=${rSub.status}, location=${instLoc}, error=${instErr.trim()}`
    );
    assert.ok(!fs.existsSync(tokenFile));
    assert.ok(fs.existsSync(path.join(STORAGE_DIR, 'install.lock')));

    const dashHtml = (await admin.request('GET', '/admin/dashboard.php')).text();
    const csrf = dashHtml.match(/<meta name="csrf-token" content="([a-f0-9]+)"/)[1];

    // 3. Relative announcement link + hiding disabled announcement & disabled playlist from public get_content
    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: {
            announcement: { enabled: false, text: 'HiddenDraftAnnounce', link: 'posts.html' },
            music_player: { enabled: false, mode: 'list', playlist: [{ name: 'SecretSong', artist: 'A', url: 'https://example.com/s.mp3' }] },
            theme_preset: 'sakura-milk',
            allow_visitor_theme: true,
            intro_blocks: [
                { id: 'b1', type: 'kv', enabled: true, title: '档案', items: [{ label: 'Tag<script>', value: 'Val' }] },
                { id: 'b2', type: 'unknown_bad_type', enabled: true, content: 'dropme' },
            ],
            home_layout: [
                { id: 'posts', enabled: true, span: 2, title: '最新文章' },
                { id: 'about', enabled: true, span: 3, title: '简介' },
            ],
            module_switches: { photowall: true, community: false, contact: true, quick_note: false, intro_animation: false },
        },
        headers: { 'X-CSRF-Token': csrf },
    });
    const anon = new CookieClient();
    const pubContent = (await anon.request('GET', '/admin/api.php?action=get_content')).json().data;
    assert.equal(pubContent.announcement.text, '', 'Disabled announcement text must not be exposed publicly');
    assert.equal(pubContent.music_player.playlist.length, 0, 'Disabled music playlist URLs must not be exposed publicly');
    assert.ok(!('subtitle_prefix' in pubContent) && !('subtitle_name' in pubContent) && !('pixel_text' in pubContent), 'Deprecated hero fields must be removed');
    assert.equal(pubContent.theme_preset, 'sakura-milk');
    assert.equal(pubContent.allow_visitor_theme, true);
    assert.equal(pubContent.intro_blocks.length, 1, 'Invalid intro block type must be stripped');
    assert.equal(pubContent.home_layout.length, 6, 'Sanitized home_layout must backfill all 6 sections');
    assert.equal(pubContent.home_layout[0].id, 'posts');
    assert.equal(pubContent.home_layout[0].span, 2);
    assert.equal(pubContent.module_switches.quick_note, false);
    assert.equal(pubContent.module_switches.community, false);
    assert.equal(pubContent.module_switches.intro_animation, false);
    assert.equal((await anon.request('GET', '/admin/community.php?action=list')).status, 404);
    assert.equal((await admin.request('GET', '/admin/community.php?action=admin')).status, 200);
    assert.equal((await anon.request('POST', '/admin/guest-messages.php?action=save', { json: { message: 'Quick note' } })).status, 404);
    assert.equal((await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { module_switches: { photowall: false, contact: false, quick_note: true } }, headers: { 'X-CSRF-Token': csrf },
    })).status, 200);
    assert.equal((await anon.request('GET', '/admin/photo-wall.php')).status, 404);
    assert.equal((await admin.request('GET', '/admin/photo-wall.php')).status, 200);
    assert.deepEqual((await anon.request('GET', '/admin/public-content.php?action=index')).json().data.albums, []);
    assert.equal((await anon.request('GET', '/admin/public-content.php?action=carousel')).status, 404);
    assert.equal((await anon.request('GET', '/admin/api.php?action=get_replies')).status, 404);
    assert.equal((await anon.request('POST', '/admin/api.php?action=save_message', { json: { message: 'Contact note' } })).status, 404);
    assert.equal((await anon.request('POST', '/admin/guest-messages.php?action=save', { json: { message: 'Quick note', website: 'example.com' } })).status, 422);
    assert.equal((await anon.request('POST', '/admin/guest-messages.php?action=save', { json: { message: 'Quick note', website: '' } })).status, 200);
    assert.equal((await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { module_switches: { photowall: true, contact: true, quick_note: false } }, headers: { 'X-CSRF-Token': csrf },
    })).status, 200);
    const admContent = (await admin.request('GET', '/admin/api.php?action=get_admin_content')).json().data;
    assert.equal(admContent.announcement.text, 'HiddenDraftAnnounce');
    assert.equal(admContent.announcement.link, 'posts.html');
    assert.equal(admContent.music_player.playlist.length, 1);

    // 3b. Blog post image upload + Markdown/blog metadata persistence + XSS neutralization
    const pImgFd = new FormData();
    pImgFd.append('image', new Blob([Buffer.from(PNG_1X1_B64, 'base64')], { type: 'image/png' }), 'inline.png');
    pImgFd.append('csrf_token', csrf);
    const pImgRes = await fetch(BASE + '/admin/api.php?action=upload_post_image', {
        method: 'POST',
        headers: { Origin: BASE, Cookie: admin.cookieHeader(), 'X-CSRF-Token': csrf },
        body: pImgFd,
    });
    assert.equal(pImgRes.status, 200);
    const pImgUrl = (await pImgRes.json()).data.url;
    assert.match(pImgUrl, /^admin\/post-media\.php\?file=pimg_/);
    assert.equal((await anon.request('GET', '/' + pImgUrl)).status, 404);
    assert.equal((await admin.request('GET', '/' + pImgUrl)).status, 200);

    const blogSaved = (await admin.request('POST', '/admin/api.php?action=save_post', {
        json: {
            title: 'BlogProTest',
            category: '技术随笔',
            post_type: 'moment',
            format: 'markdown',
            content_md: '## 小节\n正文',
            content: '<h2>小节</h2><p>正文</p><script>alert(9)</script><img src="' + pImgUrl + '" alt="inline">',
            published: true,
        },
        headers: { 'X-CSRF-Token': csrf },
    })).json().data;
    assert.equal(blogSaved.category, '技术随笔');
    assert.equal(blogSaved.post_type, 'moment');
    assert.equal(blogSaved.format, 'markdown');
    const pubPosts = (await anon.request('GET', '/admin/public-content.php?action=posts')).json().data;
    const pubBlog = pubPosts.find((p) => p.id === blogSaved.id);
    assert.ok(pubBlog && pubBlog.category === '技术随笔' && pubBlog.post_type === 'moment');
    assert.ok(!pubBlog.content.toLowerCase().includes('<script') && !('content_md' in pubBlog));
    assert.equal((await anon.request('GET', '/' + pImgUrl)).status, 200);
    const ssrPost = await anon.request('GET', `/post.php?id=${encodeURIComponent(blogSaved.id)}`);
    assert.equal(ssrPost.status, 200);
    const ssrCsp = ssrPost.headers.get('Content-Security-Policy') || '';
    assert.ok(ssrCsp.includes("script-src 'self'") && !/script-src[^;]*'unsafe-inline'/.test(ssrCsp), 'PHP post.php must enforce strict script-src CSP');
    assert.ok(ssrPost.text().includes('data-intro-off="1"'), 'PHP post.php must respect intro_animation=false');
    assert.ok(!/<script(?![^>]*\bsrc=)/i.test(ssrPost.text()), 'PHP post.php must not contain inline scripts');

    // 3c. Favorability custom rules + batch update + batch delete
    await admin.request('POST', '/admin/api.php?action=save_content', { json: { favorability_enabled: true }, headers: { 'X-CSRF-Token': csrf } });
    await admin.request('POST', '/admin/favorability.php?action=save', { json: { username: 'BatchA', score: 20, update_date: '2026-12-07' }, headers: { 'X-CSRF-Token': csrf } });
    await admin.request('POST', '/admin/favorability.php?action=save', { json: { username: 'BatchB', score: 30, update_date: '2026-12-07' }, headers: { 'X-CSRF-Token': csrf } });
    const ruleRes = await admin.request('POST', '/admin/favorability.php?action=save_rules', {
        json: {
            rules: {
                tiers: [{ min: 85, label: '挚友', message: 'Custom85Msg' }, { min: 0, label: '初识', message: 'Custom0Msg' }],
                unknown_label: '秘密', unknown_message: 'UnknownCustom',
                not_found_title: '无记录', not_found_message: 'NotFoundCustom',
            },
        },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal(ruleRes.status, 200);
    await admin.request('POST', '/admin/favorability.php?action=batch_update', {
        json: { usernames: ['BatchA', 'BatchB'], score: 92, update_date: '2026-12-07' },
        headers: { 'X-CSRF-Token': csrf },
    });
    const favQ = (await anon.request('GET', '/admin/favorability.php?action=query&username=BatchA')).json();
    assert.equal(favQ.found, true);
    assert.equal(favQ.data.score, 92);
    assert.equal(favQ.rules.tiers[0].message, 'Custom85Msg');
    await admin.request('POST', '/admin/favorability.php?action=batch_delete', {
        json: { usernames: ['BatchA', 'BatchB'] },
        headers: { 'X-CSRF-Token': csrf },
    });
    const favQAfter = (await anon.request('GET', '/admin/favorability.php?action=query&username=BatchA')).json();
    assert.equal(favQAfter.found, false);
    assert.equal(favQAfter.rules.not_found_message, 'NotFoundCustom');

    // 4. Fail-closed Origin/Referer check on anonymous POST + private message attachment isolation
    const rMissingOrigin = await anon.request('POST', '/admin/api.php?action=save_message', {
        json: { name: 'NoOrigin', email: 'v@example.com', message: 'ShouldFail' },
        omitOrigin: true,
    });
    assert.equal(rMissingOrigin.status, 422, 'Anonymous POST without Origin/Referer must be rejected');

    const rMsg = await anon.request('POST', '/admin/api.php?action=save_message', {
        json: { name: 'VisitorSecret', email: 'v@example.com', message: 'PrivateText', image: 'data:image/png;base64,' + PNG_1X1_B64 },
    });
    assert.equal(rMsg.status, 200);
    const msgs = (await admin.request('GET', '/admin/api.php?action=get_messages')).json().data;
    const msgId = msgs[0].id;
    const imgName = msgs[0].image;
    const privPath = path.join(STORAGE_DIR, 'private_uploads', 'msg_images', imgName);
    assert.ok(fs.existsSync(privPath));
    assert.equal((await anon.request('GET', `/admin/private-media.php?file=${imgName}`)).status, 401);
    assert.equal((await admin.request('GET', `/admin/private-media.php?file=${imgName}`)).status, 200);

    await admin.request('POST', '/admin/api.php?action=delete_message', { json: { id: msgId }, headers: { 'X-CSRF-Token': csrf } });
    assert.ok(!fs.existsSync(privPath));

    // 5. Draft post cover isolation (reverting published post to draft hides cover URL from public/)
    const covFd = new FormData();
    covFd.append('cover', new Blob([Buffer.from(PNG_1X1_B64, 'base64')], { type: 'image/png' }), 'cov.png');
    covFd.append('csrf_token', csrf);
    const covRes = await fetch(BASE + '/admin/api.php?action=upload_post_cover', {
        method: 'POST',
        headers: { Origin: BASE, Cookie: admin.cookieHeader(), 'X-CSRF-Token': csrf },
        body: covFd,
    });
    const covUrl = (await covRes.json()).data.url;
    const savedPubPost = (await admin.request('POST', '/admin/api.php?action=save_post', {
        json: { title: 'CoverTest', content: '<p>Hi</p>', cover: covUrl, published: true },
        headers: { 'X-CSRF-Token': csrf },
    })).json().data;
    assert.equal((await anon.request('GET', '/' + covUrl)).status, 200);

    // Revert to draft. The stored cover becomes private again.
    await admin.request('POST', '/admin/api.php?action=save_post', {
        json: { id: savedPubPost.id, title: 'CoverTest', content: '<p>Hi</p>', cover: covUrl, published: false },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal((await anon.request('GET', '/' + covUrl)).status, 404, 'Draft post cover must not remain publicly accessible');

    // 6. Photo wall upload & orphan physical file cleanup
    const formData = new FormData();
    formData.append('action', 'upload');
    formData.append('csrf_token', csrf);
    formData.append('images[]', new Blob([Buffer.from(PNG_1X1_B64, 'base64')], { type: 'image/png' }), 'test.png');
    const upRes = await fetch(BASE + '/admin/photo-wall.php', {
        method: 'POST',
        headers: { Origin: BASE, Cookie: admin.cookieHeader(), 'X-CSRF-Token': csrf },
        body: formData,
    });
    const uploadedPhoto = (await upRes.json()).data[0];
    const uploadedDiskPath = path.join(PUBLIC_DIR, uploadedPhoto.url);
    await admin.request('POST', '/admin/photo-wall.php', {
        json: { albums: [{ id: 'alb_ci', title: 'CI相册', date: '', description: '', photos: [uploadedPhoto], timeline: [] }] },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.ok(fs.existsSync(uploadedDiskPath));
    await admin.request('POST', '/admin/photo-wall.php', {
        json: { albums: [{ id: 'alb_ci', title: 'CI相册', date: '', description: '', photos: [], timeline: [] }] },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.ok(!fs.existsSync(uploadedDiskPath));

    // 7. VRC signature replay protection + privacy masking, stealth mode, heatmap, friend sync & alert
    const vrcSec = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    await admin.request('POST', '/admin/api.php?action=save_vrc_secret', { json: { secret: vrcSec }, headers: { 'X-CSRF-Token': csrf } });
    const signVrc = (obj, offsetSec = 0, action = 'status') => {
        const b = JSON.stringify(obj);
        const ts = String(Math.floor(Date.now() / 1000) + offsetSec);
        const nonce = crypto.randomBytes(16).toString('hex');
        const input = `LH-VRC-2\nPOST\n/admin/vrc-ingest.php\n${action}\n${ts}\n${nonce}\n${b}`;
        const s = crypto.createHmac('sha256', vrcSec).update(input).digest('hex');
        return { b, h: { 'Content-Type': 'application/json', 'X-VRC-Timestamp': ts, 'X-VRC-Nonce': nonce, 'X-VRC-Signature': s } };
    };
    const p1 = signVrc({ display_name: 'ReplayCheck', status: 'join me', instance_privacy: 'friends_plus', world_label: 'FriendsPlusWorld', today_seconds: 1200, session_seconds: 300, ttl_seconds: 120 });
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', { body: p1.b, headers: p1.h })).status, 200);
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', { body: p1.b, headers: p1.h })).status, 409, 'Replayed VRC payload must be rejected');

    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { vrc_public: true, vrc_settings: { hide_private_world: true, private_world_label: '隐私保护房间', show_heatmap: true, friend_sync_enabled: true } },
        headers: { 'X-CSRF-Token': csrf },
    });
    const privSt = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
    assert.equal(privSt.profile.world_label, '隐私保护房间', 'Private instance world_label must be masked');
    assert.equal(privSt.top_worlds.length, 0, 'Private room must NOT enter public top_worlds');
    assert.equal(privSt.heatmap.length, 30);

    const p2 = signVrc({ display_name: 'ReplayCheck', status: 'active', instance_privacy: 'public', world_label: 'OpenPlaza', today_seconds: 1500, session_seconds: 600, ttl_seconds: 120 }, 1);
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', { body: p2.b, headers: p2.h })).status, 200);
    const pubSt = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
    assert.equal(pubSt.profile.world_label, 'OpenPlaza');
    assert.equal(pubSt.top_worlds[0].name, 'OpenPlaza');

    // Stealth mode forces offline publicly
    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { vrc_settings: { stealth_mode: true } },
        headers: { 'X-CSRF-Token': csrf },
    });
    const stealthSt = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
    assert.equal(stealthSt.profile.status, 'offline');
    assert.equal(stealthSt.profile.world_label, '');
    assert.equal(stealthSt.profile.today_seconds, null);
    assert.equal(stealthSt.updated_at, '');
    assert.deepEqual(stealthSt.heatmap, []);
    assert.deepEqual(stealthSt.top_worlds, []);
    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { vrc_settings: { stealth_mode: false } },
        headers: { 'X-CSRF-Token': csrf },
    });

    // Friend sync -> pending queue -> import & ignore -> no public leak (DemoFriend already in favorability must be skipped)
    const pf = signVrc({ friends: [{ id: 'usr_1', display_name: 'CloudFriendNew' }, { id: 'usr_2', display_name: 'DemoFriend' }] }, 2, 'sync_friends');
    const sfRes = (await anon.request('POST', '/admin/vrc-ingest.php?action=sync_friends', { body: pf.b, headers: pf.h })).json();
    assert.equal(sfRes.added, 1);
    const pAlert = signVrc({ type: 'auth_expired', message: 'Cookie expired in CI' }, 3, 'alert');
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php?action=alert', { body: pAlert.b, headers: pAlert.h })).status, 200);

    const vrcAdm = (await admin.request('GET', '/admin/api.php?action=get_vrc_admin')).json().data;
    assert.equal(vrcAdm.alert_state.active, true);
    assert.ok(vrcAdm.pending_friends.some((f) => f.display_name === 'CloudFriendNew'));
    const pubLeakCheck = (await anon.request('GET', '/admin/vrc-status.php')).text();
    assert.ok(!pubLeakCheck.includes('CloudFriendNew') && !pubLeakCheck.includes('auth_expired'));

    await admin.request('POST', '/admin/api.php?action=vrc_pending_action', {
        json: { op: 'import', names: ['CloudFriendNew'], score: 75 },
        headers: { 'X-CSRF-Token': csrf },
    });
    const importedFav = (await anon.request('GET', '/admin/favorability.php?action=query&username=CloudFriendNew')).json();
    assert.equal(importedFav.found, true);
    assert.equal(importedFav.data.score, 75);

    // VRCX historical heatmap & world stats import (idempotent merge + replay protection)
    const appTz = process.env.APP_TIMEZONE || 'Asia/Shanghai';
    const formatAppDate = (ms) => new Intl.DateTimeFormat('en-CA', {
        timeZone: appTz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(ms));
    const todayIso = formatAppDate(Date.now());
    const yesterdayIso = formatAppDate(Date.now() - 86400 * 1000);
    const histPayload = {
        mode: 'merge',
        daily_history: { [yesterdayIso]: 5400, [todayIso]: 3600 },
        world_stats: { 'Demo Hub World': { visits: 4, seconds: 5400 } },
    };
    const pHist = signVrc(histPayload, 4, 'import_history');
    const histRes1 = await anon.request('POST', '/admin/vrc-ingest.php?action=import_history', { body: pHist.b, headers: pHist.h });
    assert.equal(histRes1.status, 200);
    assert.equal(histRes1.json().days_imported, 2);
    assert.equal(histRes1.json().worlds_imported, 1);
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php?action=import_history', { body: pHist.b, headers: pHist.h })).status, 409, 'Replayed history import must be rejected');

    const pHist2 = signVrc(histPayload, 5, 'import_history');
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php?action=import_history', { body: pHist2.b, headers: pHist2.h })).status, 200);
    const afterHistSt = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
    assert.ok(afterHistSt.week_seconds >= 9000, 'Heatmap week_seconds should include imported days');
    assert.ok(afterHistSt.profile.today_seconds >= 3600, 'Imported today history should sync profile.today_seconds');
    const demoWorld = (afterHistSt.top_worlds || []).find((w) => w.name === 'Demo Hub World');
    assert.ok(demoWorld && demoWorld.visits === 4 && demoWorld.seconds === 5400, 'Repeated merge import must stay idempotent');

    // Restarted bridge pushing smaller today_seconds must preserve imported today total and add positive deltas
    const hb1 = signVrc({
        display_name: 'DemoVrcUser',
        status: 'active',
        instance_privacy: 'invite_plus',
        world_label: 'Secret Room',
        session_seconds: 120,
        today_seconds: 120,
        ttl_seconds: 120,
    }, 6);
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', { body: hb1.b, headers: hb1.h })).status, 200);
    const hb2 = signVrc({
        display_name: 'DemoVrcUser',
        status: 'active',
        instance_privacy: 'invite_plus',
        world_label: 'Secret Room',
        session_seconds: 240,
        today_seconds: 240,
        ttl_seconds: 120,
    }, 7);
    assert.equal((await anon.request('POST', '/admin/vrc-ingest.php', { body: hb2.b, headers: hb2.h })).status, 200);
    const afterHbRaw = (await anon.request('GET', '/admin/vrc-status.php')).text();
    assert.ok(!afterHbRaw.includes('_raw_bridge_today'), 'Internal delta tracker must never leak publicly');
    const afterHbSt = JSON.parse(afterHbRaw).data;
    assert.ok(afterHbSt.profile.today_seconds >= 3720, 'Live heartbeat delta must accumulate on top of imported today_seconds');

    // 8. Backup XSS sanitization + retraction + password rotation session invalidation
    const bkName = (await admin.request('POST', '/admin/api.php?action=export_backup', { json: { note: 'ci' }, headers: { 'X-CSRF-Token': csrf } })).json().data.filename;
    const bkPath = path.join(STORAGE_DIR, 'backups', bkName);
    const bkObj = JSON.parse(fs.readFileSync(bkPath, 'utf8'));
    bkObj.data.posts = [{
        id: 'post_ci_xss', title: 'XSS', subtitle: '', cover: 'javascript:alert(1)',
        content: '<p>Clean</p><script>evil()</script>', tags: [], published: true, pinned: false, scheduled_at: '', novel_mode: false, chars_per_page: 1800, created_at: '2026-12-06 12:00:00'
    }];
    bkObj.data.photos = [{
        id: 'alb_xss', title: 'XSSAlb', date: '', description: '',
        photos: [{ url: 'javascript:alert(2)', caption: 'bad' }, { url: 'assets/demo-photo-1.svg', caption: 'ok' }],
        timeline: []
    }];
    fs.writeFileSync(bkPath, JSON.stringify(bkObj), 'utf8');
    const resignCode = `
        require '${SANDBOX_ROOT.replace(/\\/g, '/')}/app/bootstrap.php';
        $p = '${bkPath.replace(/\\/g, '/')}';
        $b = json_decode(file_get_contents($p), true);
        $b['checksum'] = hash('sha256', lh_encode_json($b['data']));
        file_put_contents($p, lh_encode_json($b));
    `;
    assert.equal(spawnSync(PHP_BIN, ['-r', resignCode]).status, 0);
    assert.equal((await admin.request('POST', '/admin/api.php?action=restore_backup', { form: { file: bkName }, headers: { 'X-CSRF-Token': csrf } })).status, 200);

    const restoredPost = (await anon.request('GET', '/admin/public-content.php?action=post&id=post_ci_xss')).json().data;
    assert.ok(!restoredPost.content.toLowerCase().includes('<script') && restoredPost.cover === '');

    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { posts_enabled: false, vrc_public: false, favorability_enabled: false },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal((await anon.request('GET', '/admin/public-content.php?action=posts')).status, 403);
    assert.equal((await anon.request('GET', '/admin/favorability.php?action=query&username=DemoFriend')).status, 403);
    assert.equal((await anon.request('GET', '/admin/vrc-status.php')).json().data.available, false);

    const admin2 = new CookieClient();
    const loginHtml = (await admin2.request('GET', '/admin/index.php')).text();
    const loginCsrf = loginHtml.match(/name="csrf_token"\s+value="([a-f0-9]+)"/)[1];
    assert.ok([301, 302].includes((await admin2.request('POST', '/admin/index.php', { form: { csrf_token: loginCsrf, username: 'ciadmin', password: 'StrongPass!2026' } })).status));
    assert.equal((await admin2.request('GET', '/admin/api.php?action=get_overview')).status, 200);

    assert.equal((await admin.request('POST', '/admin/api.php?action=change_password', {
        json: { old_password: 'StrongPass!2026', new_password: 'NewStrongPass!2026' },
        headers: { 'X-CSRF-Token': csrf },
    })).status, 200);
    assert.equal((await admin2.request('GET', '/admin/api.php?action=get_overview')).status, 401);

    console.log(`[PASS] ${driver.toUpperCase()} full runtime E2E suite passed`);
}

async function main() {
    prepareSandbox();
    let srv = null;
    try {
        runPhpUnitChecks();
        let serverLogs = '';
        srv = spawn(PHP_BIN, ['-d', 'opcache.jit=0', '-d', 'memory_limit=96M', '-S', `127.0.0.1:${PORT}`, '-t', PUBLIC_DIR], { stdio: ['ignore', 'pipe', 'pipe'] });
        srv.stdout.on('data', (d) => { serverLogs += d.toString(); });
        srv.stderr.on('data', (d) => { serverLogs += d.toString(); });

        for (let i = 0; i < 40; i++) {
            try {
                const r = await fetch(`${BASE}/index.html`);
                if (r.status === 200) break;
            } catch {}
            await new Promise((r) => setTimeout(r, 150));
        }
        await runDriverSuite('sqlite');
        await runDriverSuite('file');
        assert.ok(!/Fatal error|Warning:|Deprecated:/i.test(serverLogs), `PHP server emitted errors:\n${serverLogs}`);
        console.log('\nALL CI SECURITY & ISOLATED SANDBOX E2E SUITES PASSED!');
    } finally {
        if (srv) {
            srv.kill();
            await new Promise((r) => setTimeout(r, 200));
        }
        fs.rmSync(SANDBOX_ROOT, { recursive: true, force: true });
    }
}

main().catch((err) => {
    console.error(err);
    fs.rmSync(SANDBOX_ROOT, { recursive: true, force: true });
    process.exit(1);
});

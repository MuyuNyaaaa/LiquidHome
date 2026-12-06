#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const STORAGE_DIR = path.join(ROOT, 'storage');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');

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

function cleanRuntime() {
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
    async request(method, urlPath, { json, form, body, headers = {} } = {}) {
        const hdrs = { Origin: BASE, ...headers };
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
    const rootFwd = ROOT.replace(/\\/g, '/');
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

// Binary JPEG APP1 EXIF strip check
$tmpJpg = sys_get_temp_dir() . '/lh_exif_test_' . bin2hex(random_bytes(4)) . '.jpg';
file_put_contents($tmpJpg, hex2bin('ffd8ffe1001245786966000047505353454352455421ffdb00040001ffda000200ffd9'));
if (!lh_binary_strip_metadata($tmpJpg, 'image/jpeg') || strpos(file_get_contents($tmpJpg), 'GPSSECRET') !== false) {
    @unlink($tmpJpg);
    fwrite(STDERR, "FAIL binary JPEG EXIF strip\\n"); exit(5);
}
@unlink($tmpJpg);
echo "UNIT_OK\\n";
`;
    const r = spawnSync(PHP_BIN, ['-r', code], { encoding: 'utf8' });
    assert.equal(r.status, 0, `PHP unit check failed: ${r.stdout} ${r.stderr}`);
    assert.match(r.stdout, /UNIT_OK/);
    console.log('[PASS] PHP security unit checks (SSRF, DNS-rebinding IP pin, relative URL, binary EXIF strip)');
}

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function runDriverSuite(driver) {
    console.log(`\n--- E2E Driver Suite: ${driver.toUpperCase()} ---`);
    cleanRuntime();
    const admin = new CookieClient();

    // 1. Redirect & mandatory install token by default (even on 127.0.0.1)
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

    const rNoTok = await admin.request('POST', '/admin/install.php?action=test_db', {
        json: { storage_driver: driver, db_prefix: 'lh_' },
        headers: { 'X-CSRF-Token': instCsrf },
    });
    assert.equal(rNoTok.status, 422);

    const rWithTok = await admin.request('POST', '/admin/install.php?action=test_db', {
        json: { storage_driver: driver, db_prefix: 'lh_', install_token: installToken },
        headers: { 'X-CSRF-Token': instCsrf },
    });
    assert.equal(rWithTok.status, 200);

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
    assert.ok([301, 302].includes(rSub.status) && (rSub.headers.get('location') || '').includes('dashboard.php'));
    assert.ok(!fs.existsSync(tokenFile), '.install_token must be deleted after install');
    assert.ok(fs.existsSync(path.join(STORAGE_DIR, 'install.lock')));

    const dashHtml = (await admin.request('GET', '/admin/dashboard.php')).text();
    const csrf = dashHtml.match(/<meta name="csrf-token" content="([a-f0-9]+)"/)[1];

    // 3. Relative announcement link preserved
    const rSaveContent = await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { announcement: { enabled: true, text: '看新帖', link: 'posts.html' } },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal(rSaveContent.status, 200);
    assert.equal(rSaveContent.json().data.announcement.link, 'posts.html');

    // 4. Private message attachment isolation & deletion
    const anon = new CookieClient();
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

    await admin.request('POST', '/admin/api.php?action=reply_message', {
        json: { id: msgId, reply: 'PublicReplyBody', public_reply: true },
        headers: { 'X-CSRF-Token': csrf },
    });
    const repRaw = (await anon.request('GET', '/admin/api.php?action=get_replies')).text();
    assert.ok(!repRaw.includes('VisitorSecret') && !repRaw.includes('PrivateText') && repRaw.includes('PublicReplyBody'));

    await admin.request('POST', '/admin/api.php?action=delete_message', { json: { id: msgId }, headers: { 'X-CSRF-Token': csrf } });
    assert.ok(!fs.existsSync(privPath));

    // 5. Photo wall upload & orphan physical file cleanup on removal
    const formData = new FormData();
    formData.append('action', 'upload');
    formData.append('csrf_token', csrf);
    formData.append('images[]', new Blob([Buffer.from(PNG_1X1_B64, 'base64')], { type: 'image/png' }), 'test.png');
    const upRes = await fetch(BASE + '/admin/photo-wall.php', {
        method: 'POST',
        headers: { Origin: BASE, Cookie: admin.cookieHeader(), 'X-CSRF-Token': csrf },
        body: formData,
    });
    const upJson = await upRes.json();
    assert.equal(upRes.status, 200);
    const uploadedPhoto = upJson.data[0];
    const uploadedDiskPath = path.join(PUBLIC_DIR, uploadedPhoto.url);
    assert.ok(fs.existsSync(uploadedDiskPath));

    await admin.request('POST', '/admin/photo-wall.php', {
        json: { albums: [{ id: 'alb_ci', title: 'CI相册', date: '', description: '', photos: [uploadedPhoto], timeline: [] }] },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.ok(fs.existsSync(uploadedDiskPath));

    // Now save empty photo list -> physical file must be garbage-collected
    await admin.request('POST', '/admin/photo-wall.php', {
        json: { albums: [{ id: 'alb_ci', title: 'CI相册', date: '', description: '', photos: [], timeline: [] }] },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.ok(!fs.existsSync(uploadedDiskPath), 'Removed photo physical file must be deleted');

    // 6. Backup export & tampered XSS restore sanitization (posts + photos)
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
        require '${ROOT.replace(/\\/g, '/')}/app/bootstrap.php';
        $p = '${bkPath.replace(/\\/g, '/')}';
        $b = json_decode(file_get_contents($p), true);
        $b['checksum'] = hash('sha256', lh_encode_json($b['data']));
        file_put_contents($p, lh_encode_json($b));
    `;
    assert.equal(spawnSync(PHP_BIN, ['-r', resignCode]).status, 0);
    assert.equal((await admin.request('POST', '/admin/api.php?action=restore_backup', { form: { file: bkName }, headers: { 'X-CSRF-Token': csrf } })).status, 200);

    const restoredPost = (await anon.request('GET', '/admin/public-content.php?action=post&id=post_ci_xss')).json().data;
    assert.ok(!restoredPost.content.toLowerCase().includes('<script') && restoredPost.cover === '');
    const restoredAlbums = (await anon.request('GET', '/admin/photo-wall.php')).json().data;
    assert.equal(restoredAlbums[0].photos.length, 1);
    assert.equal(restoredAlbums[0].photos[0].url, 'assets/demo-photo-1.svg');

    // 7. Retraction & privacy switches (posts_enabled, vrc_public, favorability_enabled)
    await admin.request('POST', '/admin/api.php?action=save_content', {
        json: { posts_enabled: false, vrc_public: false, favorability_enabled: false },
        headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal((await anon.request('GET', '/admin/public-content.php?action=posts')).status, 403);
    assert.equal((await anon.request('GET', '/post.php?id=post_ci_xss')).status, 404);
    assert.equal((await anon.request('GET', '/admin/favorability.php?action=query&username=DemoFriend')).status, 403);
    const vrcHidden = (await anon.request('GET', '/admin/vrc-status.php')).json().data;
    assert.equal(vrcHidden.available, false);

    // 8. Password rotation invalidates parallel session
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
    runPhpUnitChecks();
    let serverLogs = '';
    const srv = spawn(PHP_BIN, ['-d', 'opcache.jit=0', '-S', `127.0.0.1:${PORT}`, '-t', PUBLIC_DIR], { stdio: ['ignore', 'pipe', 'pipe'] });
    srv.stdout.on('data', (d) => { serverLogs += d.toString(); });
    srv.stderr.on('data', (d) => { serverLogs += d.toString(); });

    try {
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
        console.log('\nALL CI SECURITY & RUNTIME E2E SUITES PASSED!');
    } finally {
        srv.kill();
        await new Promise((r) => setTimeout(r, 200));
        cleanRuntime();
    }
}

main().catch((err) => {
    console.error(err);
    cleanRuntime();
    process.exit(1);
});

import { AdminConfig, Env } from './types';
import {
    b64UrlDecodeBytes,
    b64UrlEncode,
    bytesToHex,
    getClientIp,
    hexToBytes,
    hmacSha256Hex,
    isHttpsRequest,
    jsonResponse,
    parseCookies,
    randomHex,
    timingSafeEqual,
    verifyOrigin,
} from './security';
import {
    checkRateLimit,
    getAppSecret,
    isInstalled,
    logOperation,
    readKind,
    updateKind,
} from './db';

const SESSION_COOKIE = 'LH_ADMIN_SID';
const PRE_CSRF_COOKIE = 'LH_PRE_CSRF';
const SESSION_TTL_SEC = 604800; // 7 天

export async function hashPassword(password: string): Promise<string> {
    const salt = randomHex(16);
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: hexToBytes(salt) as BufferSource,
            iterations: 100000,
            hash: 'SHA-256',
        },
        keyMaterial,
        256
    );
    return `pbkdf2_sha256$100000$${salt}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10000 || !saltHex || !expectedHex) return false;
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: hexToBytes(saltHex) as BufferSource,
            iterations,
            hash: 'SHA-256',
        },
        keyMaterial,
        256
    );
    return timingSafeEqual(bytesToHex(new Uint8Array(bits)), expectedHex);
}

interface SessionPayload {
    u: string;
    v: string;
    c: string;
    exp: number;
}

export async function createSessionCookieHeader(
    req: Request,
    env: Env,
    username: string,
    sessionVersion: string,
    csrfToken?: string
): Promise<{ cookieHeader: string; csrf: string }> {
    const secret = await getAppSecret(env);
    const csrf = csrfToken || randomHex(24);
    const payload: SessionPayload = {
        u: username,
        v: sessionVersion,
        c: csrf,
        exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
    };
    const p64 = b64UrlEncode(JSON.stringify(payload));
    const sig = await hmacSha256Hex(`sid|${p64}`, secret);
    const value = `${p64}.${sig}`;
    const secure = isHttpsRequest(req) ? '; Secure' : '';
    return {
        cookieHeader: `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${SESSION_TTL_SEC}; HttpOnly; SameSite=Lax${secure}`,
        csrf,
    };
}

export function clearSessionCookieHeader(req: Request): string {
    const secure = isHttpsRequest(req) ? '; Secure' : '';
    return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
}

export interface SessionInfo {
    username: string;
    csrf: string;
    admin: AdminConfig;
}

export async function getActiveSession(req: Request, env: Env): Promise<SessionInfo | null> {
    if (!(await isInstalled(env))) return null;
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE] || '';
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const p64 = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    if (!p64 || !sig) return null;

    const secret = await getAppSecret(env);
    const expectedSig = await hmacSha256Hex(`sid|${p64}`, secret);
    if (!timingSafeEqual(sig, expectedSig)) return null;

    const rawBytes = b64UrlDecodeBytes(p64);
    if (!rawBytes) return null;
    let payload: SessionPayload;
    try {
        payload = JSON.parse(new TextDecoder().decode(rawBytes)) as SessionPayload;
    } catch {
        return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (!payload || !payload.u || !payload.v || !payload.c || typeof payload.exp !== 'number' || payload.exp <= now) {
        return null;
    }

    const admin = await readKind<AdminConfig | null>(env.DB, 'admin', null);
    if (!admin || !admin.session_version || !admin.username) return null;
    if (!timingSafeEqual(admin.session_version, payload.v) || !timingSafeEqual(admin.username, payload.u)) {
        return null;
    }
    return { username: admin.username, csrf: payload.c, admin };
}

export async function issuePreCsrfCookie(req: Request, env: Env): Promise<{ token: string; setCookie?: string }> {
    const cookies = parseCookies(req);
    const existing = cookies[PRE_CSRF_COOKIE] || '';
    const secret = await getAppSecret(env);
    const now = Math.floor(Date.now() / 1000);

    if (existing.includes('.')) {
        const [p64, sig] = existing.split('.');
        const expected = await hmacSha256Hex(`pre|${p64}`, secret);
        if (p64 && sig && timingSafeEqual(sig, expected)) {
            const raw = b64UrlDecodeBytes(p64);
            if (raw) {
                try {
                    const obj = JSON.parse(new TextDecoder().decode(raw)) as { t: string; exp: number };
                    if (obj.t && obj.exp > now + 60) {
                        return { token: obj.t };
                    }
                } catch {}
            }
        }
    }

    const token = randomHex(24);
    const p64 = b64UrlEncode(JSON.stringify({ t: token, exp: now + 7200 }));
    const sig = await hmacSha256Hex(`pre|${p64}`, secret);
    const secure = isHttpsRequest(req) ? '; Secure' : '';
    return {
        token,
        setCookie: `${PRE_CSRF_COOKIE}=${p64}.${sig}; Path=/admin/; Max-Age=7200; HttpOnly; SameSite=Lax${secure}`,
    };
}

export async function verifyPreCsrf(req: Request, env: Env, submittedToken: string): Promise<boolean> {
    const cookies = parseCookies(req);
    const existing = cookies[PRE_CSRF_COOKIE] || '';
    const dot = existing.indexOf('.');
    if (dot <= 0 || !submittedToken) return false;
    const p64 = existing.slice(0, dot);
    const sig = existing.slice(dot + 1);
    const secret = await getAppSecret(env);
    const expected = await hmacSha256Hex(`pre|${p64}`, secret);
    if (!timingSafeEqual(sig, expected)) return false;
    const raw = b64UrlDecodeBytes(p64);
    if (!raw) return false;
    try {
        const obj = JSON.parse(new TextDecoder().decode(raw)) as { t: string; exp: number };
        const now = Math.floor(Date.now() / 1000);
        return obj.exp > now && timingSafeEqual(obj.t, submittedToken);
    } catch {
        return false;
    }
}

export async function requireAdmin(req: Request, env: Env): Promise<{ ok: true; session: SessionInfo } | { ok: false; response: Response }> {
    if (!(await isInstalled(env))) {
        return { ok: false, response: jsonResponse({ success: false, message: '系统尚未完成初始化安装。' }, 503) };
    }
    const session = await getActiveSession(req, env);
    if (!session) {
        return { ok: false, response: jsonResponse({ success: false, message: '登录已失效，请重新登录后台。' }, 401) };
    }
    return { ok: true, session };
}

export async function requireAdminWrite(
    req: Request,
    env: Env,
    bodyToken = ''
): Promise<{ ok: true; session: SessionInfo } | { ok: false; response: Response }> {
    const auth = await requireAdmin(req, env);
    if (!auth.ok) return auth;
    try {
        verifyOrigin(req);
    } catch (err) {
        return { ok: false, response: jsonResponse({ success: false, message: (err as Error).message }, 422) };
    }
    const supplied = req.headers.get('X-CSRF-Token') || bodyToken || '';
    if (!supplied || !timingSafeEqual(auth.session.csrf, supplied)) {
        return { ok: false, response: jsonResponse({ success: false, message: '安全令牌无效或已过期，请刷新后台页面。' }, 403) };
    }
    return auth;
}

export async function checkLoginLockout(env: Env, ip: string, username: string): Promise<boolean> {
    const uKey = `u:${username.toLowerCase()}`;
    const ipUserKey = `${ip}|${username.toLowerCase()}`;
    const now = Math.floor(Date.now() / 1000);
    const limits = await readKind<Record<string, { count: number; expires: number }>>(env.DB, 'limits', {});
    const isBlocked = (k: string, max: number) => {
        const entry = limits[`login:${k}`];
        return Boolean(entry && entry.expires > now && entry.count >= max);
    };
    return isBlocked(ip, 10) || isBlocked(ipUserKey, 8) || isBlocked(uKey, 20);
}

export async function recordLoginFailure(env: Env, ip: string, username: string): Promise<void> {
    await checkRateLimit(env.DB, 'login', ip, 10, 900);
    await checkRateLimit(env.DB, 'login', `${ip}|${username.toLowerCase()}`, 8, 900);
    await checkRateLimit(env.DB, 'login', `u:${username.toLowerCase()}`, 20, 900);
    await logOperation(env, ip, username, 'login', '管理员登录失败', 'failed');
}

export async function clearLoginFailures(env: Env, ip: string, username: string): Promise<void> {
    const targets = new Set([
        `login:${ip}`,
        `login:${ip}|${username.toLowerCase()}`,
        `login:u:${username.toLowerCase()}`,
    ]);
    await updateKind<Record<string, { count: number; expires: number }>>(
        env.DB,
        'limits',
        {},
        (limits) => {
            const next: Record<string, { count: number; expires: number }> = {};
            for (const [k, v] of Object.entries(limits)) {
                if (!targets.has(k)) next[k] = v;
            }
            return next;
        },
        false
    );
    await logOperation(env, ip, username, 'login', '管理员登录成功', 'ok');
}

export function getClientIpAddress(req: Request): string {
    return getClientIp(req);
}

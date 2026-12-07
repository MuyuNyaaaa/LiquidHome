export const BASE_SECURITY_HEADERS: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export function jsonResponse(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
    const headers = new Headers(BASE_SECURITY_HEADERS);
    headers.set('Content-Type', 'application/json; charset=utf-8');
    headers.set('Cache-Control', 'no-store, max-age=0');
    if (extraHeaders) {
        new Headers(extraHeaders).forEach((v, k) => headers.append(k, v));
    }
    return new Response(JSON.stringify(data), { status, headers });
}

export function htmlResponse(html: string, status = 200, extraHeaders?: HeadersInit): Response {
    const headers = new Headers(BASE_SECURITY_HEADERS);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'no-store, max-age=0');
    if (extraHeaders) {
        new Headers(extraHeaders).forEach((v, k) => headers.append(k, v));
    }
    return new Response(html, { status, headers });
}

export function redirectResponse(location: string, status = 302, extraHeaders?: HeadersInit): Response {
    const headers = new Headers(BASE_SECURITY_HEADERS);
    headers.set('Location', location);
    if (extraHeaders) {
        new Headers(extraHeaders).forEach((v, k) => headers.append(k, v));
    }
    return new Response(null, { status, headers });
}

export function withSecurityHeaders(res: Response): Response {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(BASE_SECURITY_HEADERS)) {
        if (!headers.has(k)) headers.set(k, v);
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export function escapeHtml(val: unknown): string {
    return String(val ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[c] || c));
}

export function limitStr(val: unknown, maxLen: number): string {
    const s = String(val ?? '').trim();
    const chars = Array.from(s);
    return chars.length <= maxLen ? s : chars.slice(0, maxLen).join('');
}

export function getAppTz(env?: { APP_TIMEZONE?: string }): string {
    return String(env?.APP_TIMEZONE || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
}

export function formatLocalDate(ms = Date.now(), tz = 'Asia/Shanghai'): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(ms));
}

export function formatLocalDateTime(ms = Date.now(), tz = 'Asia/Shanghai'): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    }).formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const h = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day} ${h}:${map.minute}:${map.second}`;
}

export function parseLocalDateTimeMs(input: string, tz = 'Asia/Shanghai'): number | null {
    const trimmed = String(input || '').trim();
    if (!trimmed) return null;
    if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
        const ts = Date.parse(trimmed);
        return Number.isFinite(ts) ? ts : null;
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed);
    if (!m) {
        const ts = Date.parse(trimmed);
        return Number.isFinite(ts) ? ts : null;
    }
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const hh = Number(m[4] || '0'), mm = Number(m[5] || '0'), ss = Number(m[6] || '0');
    const approxUtc = Date.UTC(y, mo - 1, d, hh, mm, ss);
    // 计算该时刻在目标时区的偏移量以还原精确 Unix 毫秒数
    const localInTz = formatLocalDateTime(approxUtc, tz);
    const parsedBack = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(localInTz);
    if (!parsedBack) return approxUtc;
    const tzWallAsUtc = Date.UTC(
        Number(parsedBack[1]),
        Number(parsedBack[2]) - 1,
        Number(parsedBack[3]),
        Number(parsedBack[4]),
        Number(parsedBack[5]),
        Number(parsedBack[6])
    );
    const offset = tzWallAsUtc - approxUtc;
    return approxUtc - offset;
}

export function compactUtcStamp(ms = Date.now()): string {
    return new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

export function safeUrl(val: unknown, allowLocalMedia = false, allowRelativePage = false): string {
    const raw = String(val ?? '').trim();
    if (!raw || raw.length > 2048 || /[\x00-\x1f\x7f\s]/.test(raw)) return '';
    if (raw.includes('..')) return '';

    if (allowLocalMedia) {
        const m = /^(?:uploads|assets)\/[a-zA-Z0-9_./-]+\.(?:jpe?g|png|gif|webp|svg|mp3|ogg|wav|flac|m4a)$/i.test(raw);
        if (m && !/^uploads\/.*\.svg$/i.test(raw)) {
            return raw;
        }
    }
    if (allowRelativePage) {
        if (/^(?:index|posts|photowall|favorability|community|contact)\.html(?:[?#][^\s]*)?$/.test(raw)) {
            return raw;
        }
        if (/^post\.php\?id=[a-zA-Z0-9_-]{1,80}(?:#[^\s]*)?$/.test(raw)) {
            return raw;
        }
    }
    try {
        const u = new URL(raw);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
            return u.toString();
        }
    } catch {
        return '';
    }
    return '';
}

const SAFE_HTML_TAGS = new Set([
    'p', 'br', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'strong', 'em', 'b', 'i', 'u', 's', 'del', 'hr',
    'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'figure', 'figcaption',
]);

const VOID_HTML_TAGS = new Set(['br', 'hr', 'img']);
const SIMPLE_SAFE_ATTRS = new Set(['alt', 'title', 'class', 'colspan', 'rowspan', 'width', 'height']);

function parseAttrs(rawAttrs: string): Array<{ name: string; value: string }> {
    const out: Array<{ name: string; value: string }> = [];
    const attrRe = /([a-zA-Z][a-zA-Z0-9:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(rawAttrs)) !== null) {
        const name = m[1].toLowerCase();
        const value = m[2] ?? m[3] ?? m[4] ?? '';
        out.push({ name, value });
    }
    return out;
}

export function sanitizeHtml(html: unknown): string {
    let s = String(html ?? '').trim();
    if (!s) return '';
    // 移除注定危险且含内部载荷的标签及注释
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|svg|math|template|link|meta|base|noscript)\b[^>]*\/?>/gi, '');

    return s.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_whole, slash: string, rawTag: string, rawAttrs: string) => {
        const tag = rawTag.toLowerCase();
        if (!SAFE_HTML_TAGS.has(tag)) return '';
        if (slash) {
            return VOID_HTML_TAGS.has(tag) ? '' : `</${tag}>`;
        }
        const attrs = parseAttrs(rawAttrs);
        const kept: string[] = [];
        for (const a of attrs) {
            if (a.name.startsWith('on')) continue;
            if (SIMPLE_SAFE_ATTRS.has(a.name)) {
                const clean = a.name === 'width' || a.name === 'height' || a.name === 'colspan' || a.name === 'rowspan'
                    ? a.value.replace(/[^0-9%a-zA-Z.-]/g, '').slice(0, 20)
                    : a.value.slice(0, 500);
                if (clean) kept.push(`${a.name}="${escapeHtml(clean)}"`);
            } else if (tag === 'a' && a.name === 'href') {
                const safeHref = safeUrl(a.value, false, false);
                if (safeHref) kept.push(`href="${escapeHtml(safeHref)}"`);
            } else if (tag === 'img' && a.name === 'src') {
                const safeSrc = safeUrl(a.value, true, false);
                if (safeSrc) kept.push(`src="${escapeHtml(safeSrc)}"`);
            }
        }
        if (tag === 'a') {
            kept.push('target="_blank"', 'rel="noopener noreferrer"');
        } else if (tag === 'img') {
            kept.push('loading="lazy"', 'decoding="async"');
        }
        return kept.length ? `<${tag} ${kept.join(' ')}>` : `<${tag}>`;
    });
}

function isPrivateOrReservedHost(host: string): boolean {
    const h = host.replace(/^\[|\]$/g, '').toLowerCase();
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:')) {
        return true;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (ipv4) {
        const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        if (a >= 224) return true;
    }
    return false;
}

export function validateExternalUrl(rawUrl: string, allowPrivate = false): string {
    const raw = String(rawUrl || '').trim();
    if (!raw || raw.length > 2048) {
        throw new Error('服务地址不能为空或过长。');
    }
    let u: URL;
    try {
        u = new URL(raw);
    } catch {
        throw new Error('服务地址格式无效。');
    }
    if (u.protocol !== 'https:' && !(allowPrivate && u.protocol === 'http:')) {
        throw new Error(allowPrivate ? '仅支持 HTTP/HTTPS 协议地址。' : '公网服务地址必须使用 HTTPS。');
    }
    if (u.username || u.password) {
        throw new Error('服务地址不允许内嵌账号密码。');
    }
    if (!allowPrivate && isPrivateOrReservedHost(u.hostname)) {
        throw new Error('禁止连接本机或内网私有地址。');
    }
    return u.toString().replace(/\/+$/, '');
}

export function detectImageType(bytes: Uint8Array): { mime: string; ext: string } | null {
    if (bytes.length < 12) return null;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return { mime: 'image/jpeg', ext: 'jpg' };
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
        return { mime: 'image/png', ext: 'png' };
    }
    // GIF87a / GIF89a
    if (
        bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
    ) {
        return { mime: 'image/gif', ext: 'gif' };
    }
    // WebP: RIFF....WEBP
    if (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
        return { mime: 'image/webp', ext: 'webp' };
    }
    return null;
}

export function stripImageMetadata(bytes: Uint8Array, mime: string): Uint8Array {
    if (mime === 'image/jpeg') return stripJpegSegments(bytes);
    if (mime === 'image/png') return stripPngAncillary(bytes);
    if (mime === 'image/gif') return stripGifComments(bytes);
    if (mime === 'image/webp') return stripWebpMetadata(bytes);
    return bytes;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
    }
    return out;
}

function stripJpegSegments(bytes: Uint8Array): Uint8Array {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
    const chunks: Uint8Array[] = [bytes.subarray(0, 2)];
    let i = 2;
    while (i + 1 < bytes.length) {
        if (bytes[i] !== 0xff) break;
        while (i + 1 < bytes.length && bytes[i + 1] === 0xff) i++;
        if (i + 1 >= bytes.length) break;
        const marker = bytes[i + 1];
        // EOI / SOS: SOS 之后是图像压缩字节流，整段保留至文件结尾
        if (marker === 0xda || marker === 0xd9) {
            chunks.push(bytes.subarray(i));
            return concatChunks(chunks);
        }
        // Standalone markers (RSTn, TEM)
        if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0x00) {
            chunks.push(bytes.subarray(i, i + 2));
            i += 2;
            continue;
        }
        if (i + 3 >= bytes.length) break;
        const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
        const next = i + 2 + segLen;
        if (segLen < 2 || next > bytes.length) {
            return bytes;
        }
        // 丢弃 APP1..APP15 (EXIF / XMP / IPTC / Adobe) 与 COM (0xFE)；保留 APP0 (JFIF) 等解码必要段
        const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
        if (!isMetadata) {
            chunks.push(bytes.subarray(i, next));
        }
        i = next;
    }
    return chunks.length > 1 ? concatChunks(chunks) : bytes;
}

function stripPngAncillary(bytes: Uint8Array): Uint8Array {
    if (bytes.length < 24) return bytes;
    const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
    let i = 8;
    const dropTypes = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf']);
    while (i + 12 <= bytes.length) {
        const len = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
        const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
        const end = i + 12 + len;
        if (end > bytes.length) return bytes;
        if (!dropTypes.has(type)) {
            chunks.push(bytes.subarray(i, end));
        }
        i = end;
        if (type === 'IEND') break;
    }
    return concatChunks(chunks);
}

function stripGifComments(bytes: Uint8Array): Uint8Array {
    if (bytes.length < 14) return bytes;
    const packed = bytes[10];
    const gctSize = (packed & 0x80) ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
    let i = 13 + gctSize;
    if (i > bytes.length) return bytes;
    const chunks: Uint8Array[] = [bytes.subarray(0, i)];
    const skipSubBlocks = (pos: number): number => {
        let p = pos;
        while (p < bytes.length) {
            const sz = bytes[p++];
            if (sz === 0) return p;
            p += sz;
        }
        return bytes.length;
    };
    while (i < bytes.length) {
        const b = bytes[i];
        if (b === 0x3b) {
            chunks.push(bytes.subarray(i, i + 1));
            break;
        }
        if (b === 0x21 && i + 1 < bytes.length) {
            const label = bytes[i + 1];
            if (label === 0xfe) {
                i = skipSubBlocks(i + 2);
                continue;
            }
            const start = i;
            if (label === 0xf9) {
                i = Math.min(bytes.length, i + 8);
            } else if (label === 0x01 || label === 0xff) {
                const hdrLen = bytes[i + 2] || 0;
                i = skipSubBlocks(i + 3 + hdrLen);
            } else {
                i = skipSubBlocks(i + 2);
            }
            chunks.push(bytes.subarray(start, i));
            continue;
        }
        if (b === 0x2c && i + 10 <= bytes.length) {
            const start = i;
            const lPacked = bytes[i + 9];
            const lctSize = (lPacked & 0x80) ? 3 * (1 << ((lPacked & 0x07) + 1)) : 0;
            i = skipSubBlocks(i + 10 + lctSize + 1);
            chunks.push(bytes.subarray(start, i));
            continue;
        }
        return bytes;
    }
    return concatChunks(chunks);
}

function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
    if (bytes.length < 16) return bytes;
    const bodyChunks: Uint8Array[] = [];
    let i = 12;
    let stripped = false;
    while (i + 8 <= bytes.length) {
        const fourcc = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
        const size = (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
        const padded = size + (size & 1);
        const end = i + 8 + padded;
        if (end > bytes.length) return bytes;
        if (fourcc === 'EXIF' || fourcc === 'XMP ') {
            stripped = true;
        } else {
            const chunkCopy = new Uint8Array(bytes.subarray(i, end));
            if (fourcc === 'VP8X' && chunkCopy.length >= 12) {
                // 清除 EXIF (bit 3) 与 XMP (bit 2) 标记位
                chunkCopy[8] &= ~0x0c;
            }
            bodyChunks.push(chunkCopy);
        }
        i = end;
    }
    if (!stripped) return bytes;
    const body = concatChunks(bodyChunks);
    const header = new Uint8Array(12);
    header.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    const riffSize = 4 + body.length;
    header[4] = riffSize & 0xff;
    header[5] = (riffSize >>> 8) & 0xff;
    header[6] = (riffSize >>> 16) & 0xff;
    header[7] = (riffSize >>> 24) & 0xff;
    header.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
    return concatChunks([header, body]);
}

export function verifyOrigin(req: Request): void {
    const sfs = (req.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (sfs === 'cross-site') {
        throw new Error('请求来源不合法，操作已拒绝。');
    }
    const hostHeader = (req.headers.get('Host') || new URL(req.url).host).toLowerCase();
    const origin = req.headers.get('Origin') || req.headers.get('Referer') || '';
    if (!origin) return;
    let parsed: URL;
    try {
        parsed = new URL(origin);
    } catch {
        throw new Error('请求来源不合法，操作已拒绝。');
    }
    if (parsed.host.toLowerCase() !== hostHeader) {
        throw new Error('请求来源与站点域名不一致，操作已拒绝。');
    }
}

export function getClientIp(req: Request): string {
    const cfIp = (req.headers.get('CF-Connecting-IP') || '').trim();
    if (cfIp) return cfIp;
    const xff = (req.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
    return xff || '127.0.0.1';
}

export function isHttpsRequest(req: Request): boolean {
    try {
        const u = new URL(req.url);
        if (u.protocol === 'https:') return true;
    } catch {}
    return (req.headers.get('X-Forwarded-Proto') || '').toLowerCase() === 'https';
}

const textEnc = new TextEncoder();

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
    const bytes = typeof input === 'string' ? textEnc.encode(input) : input;
    const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
    return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Raw(msg: string | Uint8Array, secret: string): Promise<Uint8Array> {
    const key = await crypto.subtle.importKey(
        'raw',
        textEnc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, typeof msg === 'string' ? textEnc.encode(msg) : (msg as BufferSource));
    return new Uint8Array(sig);
}

export async function hmacSha256Hex(msg: string | Uint8Array, secret: string): Promise<string> {
    return bytesToHex(await hmacSha256Raw(msg, secret));
}

export function bytesToHex(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
        out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
}

export function hexToBytes(hex: string): Uint8Array {
    const clean = hex.trim();
    if (clean.length % 2 !== 0) return new Uint8Array(0);
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

export function randomHex(byteLen = 16): string {
    const buf = new Uint8Array(byteLen);
    crypto.getRandomValues(buf);
    return bytesToHex(buf);
}

export function timingSafeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
}

export function b64UrlEncode(input: string | Uint8Array): string {
    const bytes = typeof input === 'string' ? textEnc.encode(input) : input;
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function b64UrlDecodeBytes(b64u: string): Uint8Array | null {
    try {
        const padLen = (4 - (b64u.length % 4)) % 4;
        const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    } catch {
        return null;
    }
}

export function decodeBase64DataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
    const m = /^data:(image\/(?:jpeg|png|gif|webp));base64,([a-zA-Z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!m) return null;
    try {
        const bin = atob(m[2].replace(/\s+/g, ''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { mime: m[1].toLowerCase(), bytes };
    } catch {
        return null;
    }
}

export function parseCookies(req: Request): Record<string, string> {
    const raw = req.headers.get('Cookie') || '';
    const out: Record<string, string> = {};
    for (const part of raw.split(';')) {
        const idx = part.indexOf('=');
        if (idx <= 0) continue;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) {
            try {
                out[k] = decodeURIComponent(v);
            } catch {
                out[k] = v;
            }
        }
    }
    return out;
}

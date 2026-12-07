import { defaultTreeAdapter, parseFragment, type DefaultTreeAdapterTypes } from 'parse5';

export const BASE_SECURITY_HEADERS: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export const PUBLIC_PAGE_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

export function adminPageCsp(nonce: string): string {
    return `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`;
}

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
    if (!headers.has('Content-Security-Policy') && (headers.get('Content-Type') || '').toLowerCase().includes('text/html')) {
        headers.set('Content-Security-Policy', PUBLIC_PAGE_CSP);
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

export function postMediaName(raw: string): string {
    const match = /^(?:(?:uploads|private)\/post_(?:covers|images)\/|admin\/post-media\.php\?file=)?((?:cover|pimg)_[a-f0-9]+\.(?:jpe?g|png|gif|webp))$/i.exec(raw);
    return match?.[1] || '';
}

export function postMediaUrl(file: string): string {
    return `admin/post-media.php?file=${file}`;
}

export function safeUrl(val: unknown, allowLocalMedia = false, allowRelativePage = false): string {
    const raw = String(val ?? '').trim();
    if (!raw || raw.length > 2048 || /[\x00-\x1f\x7f\s]/.test(raw)) return '';
    if (raw.includes('..')) return '';

    if (allowLocalMedia) {
        const file = postMediaName(raw);
        if (file) return postMediaUrl(file);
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
const DROP_HTML_ELEMENTS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button',
    'textarea', 'select', 'template', 'link', 'meta', 'base', 'noscript',
]);

function serializeSafeHtml(node: DefaultTreeAdapterTypes.ChildNode, depth: number): string {
    if (defaultTreeAdapter.isTextNode(node)) return escapeHtml(node.value);
    if (!defaultTreeAdapter.isElementNode(node) || depth > 128) return '';
    const tag = node.tagName;
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || DROP_HTML_ELEMENTS.has(tag)) return '';

    const children = () => node.childNodes.map((child) => serializeSafeHtml(child, depth + 1)).join('');
    if (!SAFE_HTML_TAGS.has(tag)) return children();

    const attrs: string[] = [];
    for (const { name, value, namespace } of node.attrs) {
        if (namespace) continue;
        let safe = '';
        if (SIMPLE_SAFE_ATTRS.has(name)) {
            safe = ['width', 'height', 'colspan', 'rowspan'].includes(name)
                ? value.replace(/[^0-9%a-zA-Z.-]/g, '').slice(0, 20)
                : value.slice(0, 500);
        } else if (tag === 'a' && name === 'href') {
            safe = safeUrl(value);
        } else if (tag === 'img' && name === 'src') {
            safe = safeUrl(value, true);
        }
        if (safe) attrs.push(` ${name}="${escapeHtml(safe)}"`);
    }
    if (tag === 'a') attrs.push(' target="_blank" rel="noopener noreferrer"');
    if (tag === 'img') attrs.push(' loading="lazy" decoding="async"');
    const open = `<${tag}${attrs.join('')}>`;
    return VOID_HTML_TAGS.has(tag) ? open : `${open}${children()}</${tag}>`;
}

export function sanitizeHtml(html: unknown): string {
    const input = String(html ?? '').trim();
    if (!input) return '';
    return parseFragment(input).childNodes.map((node) => serializeSafeHtml(node, 0)).join('');
}

function isPrivateOrReservedHost(h: string): boolean {
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (h.includes(':')) {
        const first = Number.parseInt(h.split(':', 1)[0], 16) || 0;
        return (first & 0xe000) !== 0x2000 || h.startsWith('2001:db8:');
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (ipv4) {
        const [, a, b, c] = ipv4.map(Number);
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        if ((a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19))) return true;
        if ((a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return true;
        if (a >= 224) return true;
    }
    return false;
}

export function validateExternalUrl(rawUrl: string, allowPrivate = false): string {
    const raw = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(raw) || raw.length > 400 || /[?#\s\\\x00-\x1f\x7f]/.test(raw)) {
        throw new Error('服务地址不是有效的 HTTP/HTTPS 服务 URL。');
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
    if (u.username || u.password || !/^\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]*$/.test(u.pathname)) {
        throw new Error('服务地址不允许内嵌账号密码、查询参数、片段或特殊路径。');
    }
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    const metadataName = /^(?:metadata(?:\.google(?:\.internal)?|\.azure\.internal)?|instance-data(?:\.ec2\.internal)?)$/;
    const first = Number.parseInt(host.split(':', 1)[0], 16) || 0;
    if (metadataName.test(host) || /^(?:169\.254|0)\./.test(host) || host.startsWith('::ffff:') || host.startsWith('64:ff9b:') || host === 'fd00:ec2::254'
        || (host.includes(':') && (first & 0xffc0) === 0xfe80) || host === '100.100.100.200' || host === '168.63.129.16') {
        throw new Error('禁止访问云元数据或链路本地地址。');
    }
    if (!allowPrivate && isPrivateOrReservedHost(host)) {
        throw new Error('禁止连接本机或内网私有地址。');
    }
    return u.toString().replace(/\/+$/, '');
}

const IMAGE_SIGNATURES = {
    jpeg: [0xff, 0xd8],
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

function matchesBytes(bytes: Uint8Array, start: number, signature: number[]): boolean {
    return signature.every((value, i) => bytes[start + i] === value);
}

function imageTag(bytes: Uint8Array, start: number, length: number): string {
    return String.fromCharCode(...bytes.subarray(start, start + length));
}

function imageDimensionsAllowed(width: number, height: number): boolean {
    return width > 0 && height > 0 && Math.max(width, height) <= 20_000 && width * height <= 16_000_000;
}

export function detectImageType(bytes: Uint8Array): { mime: string; ext: string } | null {
    if (matchesBytes(bytes, 0, IMAGE_SIGNATURES.jpeg) && readJpeg(bytes, false)) {
        return { mime: 'image/jpeg', ext: 'jpg' };
    }
    if (matchesBytes(bytes, 0, IMAGE_SIGNATURES.png) && readPng(bytes, false)) {
        return { mime: 'image/png', ext: 'png' };
    }
    if (imageTag(bytes, 0, 6).match(/^GIF8[79]a$/) && readGif(bytes, false)) {
        return { mime: 'image/gif', ext: 'gif' };
    }
    if (imageTag(bytes, 0, 4) === 'RIFF' && imageTag(bytes, 8, 4) === 'WEBP' && readWebp(bytes, false)) {
        return { mime: 'image/webp', ext: 'webp' };
    }
    return null;
}

export function stripImageMetadata(bytes: Uint8Array, mime: string): Uint8Array {
    const sanitized = mime === 'image/jpeg' ? readJpeg(bytes, true)
        : mime === 'image/png' ? readPng(bytes, true)
        : mime === 'image/gif' ? readGif(bytes, true)
        : mime === 'image/webp' ? readWebp(bytes, true)
        : null;
    if (!sanitized) throw new Error('图片结构损坏或尺寸超出限制。');
    return sanitized;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.length;
    }
    return out;
}

function endOfJpegScan(bytes: Uint8Array, from: number): number {
    let i = from;
    while ((i = bytes.indexOf(0xff, i)) !== -1) {
        const start = i++;
        while (bytes[i] === 0xff) i++;
        const code = bytes[i++];
        if (code !== 0 && !(code >= 0xd0 && code <= 0xd7)) return start;
    }
    return -1;
}

function readJpeg(bytes: Uint8Array, rewrite: boolean): Uint8Array | null {
    if (!matchesBytes(bytes, 0, IMAGE_SIGNATURES.jpeg)) return null;
    const chunks = [bytes.subarray(0, 2)];
    let components = 0;
    let scans = 0;
    let i = 2;
    for (let segments = 0; segments < 8192 && i + 1 < bytes.length; segments++) {
        const start = i;
        if (bytes[i++] !== 0xff) return null;
        while (bytes[i] === 0xff) i++;
        const marker = bytes[i++];
        if (marker === 0xd9) {
            if (!components || !scans || i !== bytes.length) return null;
            if (!rewrite) return bytes;
            chunks.push(bytes.subarray(start, i));
            return concatChunks(chunks);
        }
        if (marker < 0xc0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || i + 2 > bytes.length) return null;
        const size = (bytes[i] << 8) | bytes[i + 1];
        const next = i + size;
        if (size < 2 || next > bytes.length) return null;
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) {
            if (components || size < 11) return null;
            const height = (bytes[i + 3] << 8) | bytes[i + 4];
            const width = (bytes[i + 5] << 8) | bytes[i + 6];
            components = bytes[i + 7];
            if (!components || size !== 8 + 3 * components || !imageDimensionsAllowed(width, height)) return null;
        }
        if (marker === 0xda) {
            if (!components || size < 8 || !bytes[i + 2] || bytes[i + 2] > components || size !== 6 + 2 * bytes[i + 2]) return null;
            i = endOfJpegScan(bytes, next);
            if (i <= next) return null;
            scans++;
        } else {
            i = next;
        }
        const keepApp = (marker === 0xe0 && size === 16 && imageTag(bytes, next - size + 2, 5) === 'JFIF\0')
            || (marker === 0xee && size === 14 && imageTag(bytes, next - size + 2, 5) === 'Adobe');
        const isMetadata = (marker >= 0xe0 && marker <= 0xef && !keepApp) || marker === 0xfe;
        if (rewrite && !isMetadata) chunks.push(bytes.subarray(start, i));
    }
    return null;
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB',
    'cICP', 'mDCv', 'cLLi', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
const PNG_DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const PNG_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
    let crc = index;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc;
});

function pngChunkCrc(bytes: Uint8Array, start: number, end: number): number {
    let crc = 0xffffffff;
    for (let i = start; i < end; i++) crc = (crc >>> 8) ^ PNG_CRC_TABLE[(crc ^ bytes[i]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
}

function readPng(bytes: Uint8Array, rewrite: boolean): Uint8Array | null {
    if (!matchesBytes(bytes, 0, IMAGE_SIGNATURES.png)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const chunks = [bytes.subarray(0, 8)];
    let colorType = -1;
    let width = 0;
    let height = 0;
    let palette = false;
    let dataBytes = 0;
    let endedData = false;
    let i = 8;
    for (let count = 0; count < 8192 && i + 12 <= bytes.length; count++) {
        const size = view.getUint32(i);
        const data = i + 8;
        const crc = data + size;
        const next = crc + 4;
        if (next > bytes.length || view.getUint32(crc) !== pngChunkCrc(bytes, i + 4, crc)) return null;
        const tag = imageTag(bytes, i + 4, 4);
        if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(tag) || (count === 0 && tag !== 'IHDR')) return null;
        if (tag === 'IHDR') {
            if (count !== 0 || size !== 13) return null;
            colorType = bytes[data + 9];
            width = view.getUint32(data);
            height = view.getUint32(data + 4);
            if (!imageDimensionsAllowed(width, height) || !PNG_DEPTHS[colorType]?.includes(bytes[data + 8])
                || bytes[data + 10] !== 0 || bytes[data + 11] !== 0 || bytes[data + 12] > 1) return null;
        } else if (tag === 'PLTE') {
            if (palette || dataBytes || !size || size % 3 || size > 768 || colorType === 0 || colorType === 4) return null;
            palette = true;
        } else if (tag === 'IDAT') {
            if (endedData || (colorType === 3 && !palette)) return null;
            dataBytes += size;
        } else if (tag === 'IEND') {
            if (size || !dataBytes || next !== bytes.length) return null;
            if (!rewrite) return bytes;
            chunks.push(bytes.subarray(i, next));
            return concatChunks(chunks);
        } else if (tag === 'fcTL') {
            if (size !== 26) return null;
            const fw = view.getUint32(data + 4);
            const fh = view.getUint32(data + 8);
            if (!imageDimensionsAllowed(fw, fh) || view.getUint32(data + 12) + fw > width
                || view.getUint32(data + 16) + fh > height || bytes[data + 24] > 2 || bytes[data + 25] > 1) return null;
        } else if ((tag === 'acTL' && (size !== 8 || !view.getUint32(data)))
            || (tag === 'fdAT' && size <= 4) || /^[A-Z]/.test(tag)) {
            return null;
        }
        if (tag !== 'IDAT' && dataBytes > 0) endedData = true;
        if (rewrite && PNG_KEEP.has(tag)) chunks.push(bytes.subarray(i, next));
        i = next;
    }
    return null;
}

function endOfGifSubBlocks(bytes: Uint8Array, from: number): number {
    let i = from;
    while (i < bytes.length) {
        const size = bytes[i++];
        if (size === 0) return i;
        i += size;
    }
    return -1;
}

function readGif(bytes: Uint8Array, rewrite: boolean): Uint8Array | null {
    if (bytes.length < 14 || !/^GIF8[79]a$/.test(imageTag(bytes, 0, 6))) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    if (!imageDimensionsAllowed(width, height)) return null;
    const tableSize = (flags: number) => flags & 0x80 ? 3 << ((flags & 7) + 1) : 0;
    const globalTable = tableSize(bytes[10]);
    let i = 13 + globalTable;
    const chunks = [bytes.subarray(0, i)];
    let control: Uint8Array | undefined;
    let frames = 0;
    for (let blocks = 0; blocks < 8192 && i < bytes.length; blocks++) {
        const start = i;
        const introducer = bytes[i++];
        if (introducer === 0x3b) {
            if (!frames || control || i !== bytes.length) return null;
            if (!rewrite) return bytes;
            chunks.push(bytes.subarray(start, i));
            return concatChunks(chunks);
        }
        if (introducer === 0x2c) {
            if (i + 9 > bytes.length) return null;
            const fw = view.getUint16(i + 4, true);
            const fh = view.getUint16(i + 6, true);
            const localTable = tableSize(bytes[i + 8]);
            if ((!globalTable && !localTable) || !imageDimensionsAllowed(fw, fh)
                || view.getUint16(i, true) + fw > width || view.getUint16(i + 2, true) + fh > height) return null;
            i += 9 + localTable;
            if (!(bytes[i] >= 2 && bytes[i] <= 8) || !bytes[i + 1]) return null;
            i = endOfGifSubBlocks(bytes, i + 1);
            if (i < 0) return null;
            frames++;
            if (rewrite && control) chunks.push(control);
            if (rewrite) chunks.push(bytes.subarray(start, i));
            control = undefined;
            continue;
        }
        if (introducer !== 0x21 || i >= bytes.length) return null;
        const label = bytes[i++];
        if (label === 0xf9) {
            if (control || bytes[i] !== 4 || bytes[i + 5] !== 0) return null;
            i += 6;
            control = bytes.subarray(start, i);
            continue;
        }
        if ((label === 0xff && bytes[i] !== 11) || (label === 0x01 && bytes[i] !== 12)) return null;
        const block = i;
        i = endOfGifSubBlocks(bytes, i);
        if (i < 0) return null;
        if (label === 0x01) control = undefined;
        if (rewrite && label === 0xff && /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(imageTag(bytes, block + 1, 11))
            && i === block + 17 && bytes[block + 12] === 3 && bytes[block + 13] === 1) {
            chunks.push(bytes.subarray(start, i));
        }
    }
    return null;
}

function readWebpBitstream(bytes: Uint8Array, view: DataView, tag: string, data: number, size: number): [number, number] | null {
    if (tag === 'VP8 ') {
        if (size <= 10 || (bytes[data] & 1) || !matchesBytes(bytes, data + 3, [0x9d, 0x01, 0x2a])) return null;
        return [view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff];
    }
    if (size <= 5 || bytes[data] !== 0x2f) return null;
    const header = view.getUint32(data + 1, true);
    if (header >>> 29) return null;
    return [(header & 0x3fff) + 1, ((header >>> 14) & 0x3fff) + 1];
}

function webpU24(bytes: Uint8Array, i: number): number {
    return bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16);
}

function readWebpFrame(bytes: Uint8Array, view: DataView, start: number, end: number, width: number, height: number): boolean {
    let i = start;
    let alpha = false;
    let image = false;
    while (i + 8 <= end) {
        const tag = imageTag(bytes, i, 4);
        const size = view.getUint32(i + 4, true);
        const data = i + 8;
        const next = data + size + (size & 1);
        if (next > end || ((size & 1) && bytes[next - 1] !== 0)) return false;
        if (tag === 'ALPH') {
            if (alpha || image || size < 2) return false;
            alpha = true;
        } else if (tag === 'VP8 ' || tag === 'VP8L') {
            if (image || (alpha && tag !== 'VP8 ')) return false;
            const dims = readWebpBitstream(bytes, view, tag, data, size);
            if (!dims || dims[0] !== width || dims[1] !== height) return false;
            image = true;
        } else if (!image) {
            return false;
        }
        i = next;
    }
    return image && i === end;
}

function readWebp(bytes: Uint8Array, rewrite: boolean): Uint8Array | null {
    if (bytes.length < 20 || imageTag(bytes, 0, 4) !== 'RIFF' || imageTag(bytes, 8, 4) !== 'WEBP') return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (view.getUint32(4, true) + 8 !== bytes.length) return null;
    const chunks: Uint8Array[] = [];
    let width = 0;
    let height = 0;
    let animated = false;
    let animationControl = false;
    let alpha = false;
    let frames = 0;
    let i = 12;
    for (let count = 0; count < 8192 && i + 8 <= bytes.length; count++) {
        const tag = imageTag(bytes, i, 4);
        const size = view.getUint32(i + 4, true);
        const data = i + 8;
        const next = data + size + (size & 1);
        if (next > bytes.length || ((size & 1) && bytes[next - 1] !== 0)) return null;
        if (tag === 'VP8X') {
            if (count !== 0 || size !== 10 || (bytes[data] & 0xc1) || webpU24(bytes, data + 1)) return null;
            width = webpU24(bytes, data + 4) + 1;
            height = webpU24(bytes, data + 7) + 1;
            if (!imageDimensionsAllowed(width, height)) return null;
            animated = Boolean(bytes[data] & 2);
            if (rewrite) {
                const header = bytes.slice(i, next);
                header[8] &= ~0x0c;
                chunks.push(header);
            }
        } else if (tag === 'ANIM') {
            if (!animated || animationControl || size !== 6) return null;
            animationControl = true;
            if (rewrite) chunks.push(bytes.subarray(i, next));
        } else if (tag === 'ANMF') {
            if (!animationControl || size < 24 || (bytes[data + 15] & 0xfc)) return null;
            const fw = webpU24(bytes, data + 6) + 1;
            const fh = webpU24(bytes, data + 9) + 1;
            if (2 * webpU24(bytes, data) + fw > width || 2 * webpU24(bytes, data + 3) + fh > height
                || !readWebpFrame(bytes, view, data + 16, data + size, fw, fh)) return null;
            frames++;
            if (rewrite) chunks.push(bytes.subarray(i, next));
        } else if (tag === 'VP8 ' || tag === 'VP8L') {
            if (animated || frames || (alpha && tag !== 'VP8 ')) return null;
            const dims = readWebpBitstream(bytes, view, tag, data, size);
            if (!dims || !imageDimensionsAllowed(...dims) || (width && (dims[0] !== width || dims[1] !== height))) return null;
            frames++;
            if (rewrite) chunks.push(bytes.subarray(i, next));
        } else if (tag === 'ALPH') {
            if (!width || animated || alpha || frames || size < 2) return null;
            alpha = true;
            if (rewrite) chunks.push(bytes.subarray(i, next));
        } else if (tag === 'ICCP' && rewrite) {
            chunks.push(bytes.subarray(i, next));
        }
        i = next;
    }
    if (!frames || i !== bytes.length) return null;
    if (!rewrite) return bytes;
    const header = bytes.slice(0, 12);
    new DataView(header.buffer, header.byteOffset, header.length).setUint32(4, 4 + chunks.reduce((size, chunk) => size + chunk.length, 0), true);
    return concatChunks([header, ...chunks]);
}

export function verifyOrigin(req: Request): void {
    const sfs = (req.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (sfs === 'cross-site') {
        throw new Error('请求来源不合法，操作已拒绝。');
    }
    const origin = req.headers.get('Origin') || req.headers.get('Referer') || '';
    if (!origin) throw new Error('请求缺少同源来源标识，请刷新页面后重试。');
    let parsed: URL;
    try {
        parsed = new URL(origin);
    } catch {
        throw new Error('请求来源不合法，操作已拒绝。');
    }
    if (parsed.origin !== new URL(req.url).origin) {
        throw new Error('请求来源与站点域名不一致，操作已拒绝。');
    }
}

export function getClientIp(req: Request): string {
    const cfIp = (req.headers.get('CF-Connecting-IP') || '').trim();
    if (cfIp) return cfIp;
    return '127.0.0.1';
}

export function isHttpsRequest(req: Request): boolean {
    try {
        const u = new URL(req.url);
        if (u.protocol === 'https:') return true;
    } catch {}
    return (req.headers.get('X-Forwarded-Proto') || '').toLowerCase() === 'https';
}

export class BodyReadError extends Error {
    constructor(message: string, readonly status: 400 | 413) {
        super(message);
    }
}

export async function readBoundedBody(source: Request | Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
    const tooLarge = () => new BodyReadError('请求或响应体积超过限制。', 413);
    const stream = source.body;
    if (Number(source.headers.get('Content-Length')) > maxBytes) {
        if (stream) void stream.cancel().catch(() => {});
        throw tooLarge();
    }
    if (!stream) return new Uint8Array();

    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > maxBytes) {
                void reader.cancel().catch(() => {});
                throw tooLarge();
            }
            chunks.push(value);
        }
    } catch (error) {
        if (error instanceof BodyReadError) throw error;
        throw new BodyReadError('无法读取请求或响应内容。', 400);
    } finally {
        reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

export async function readJsonBody(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
    const bytes = await readBoundedBody(req, maxBytes);
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (!text.trim()) return {};
        const value: unknown = JSON.parse(text);
        if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
        // Malformed UTF-8 and malformed JSON share the same client error.
    }
    throw new BodyReadError('JSON 格式无效。', 400);
}

export async function readFormBody(req: Request, maxBytes: number): Promise<FormData> {
    const bytes = await readBoundedBody(req, maxBytes);
    try {
        return await new Response(bytes, { headers: { 'Content-Type': req.headers.get('Content-Type') || '' } }).formData();
    } catch {
        throw new BodyReadError('表单解析失败。', 400);
    }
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

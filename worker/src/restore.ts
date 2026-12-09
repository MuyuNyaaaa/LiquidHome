import { applyContentSettings, defaultContent, type PostItem } from './content';
import { limitStr, safeUrl, sanitizeHtml } from './security';

const hash = /^[a-f0-9]{64}$/i;
const id = /^[a-zA-Z0-9_-]{1,120}$/;
const day = /^\d{4}-\d{2}-\d{2}$/;
const reactions = ['heart', 'hug', 'sparkles'] as const;
const MAX_SINGLE_POST_BYTES = 1500 * 1024;
const textEncoder = new TextEncoder();

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function rows(value: unknown, limit: number): Record<string, unknown>[] {
    return Array.isArray(value)
        ? value.slice(0, limit).filter((row) => row && typeof row === 'object' && !Array.isArray(row))
        : [];
}

function tokens(value: unknown, pattern: RegExp, limit: number): string[] {
    return Array.isArray(value)
        ? [...new Set(value.slice(0, limit).filter((v): v is string => typeof v === 'string' && pattern.test(v)))]
        : [];
}

function number(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
    return Math.max(min, Math.min(max, Math.trunc(Number(value) || 0)));
}

function photos(value: unknown) {
    return rows(value, 5000).flatMap((p) => {
        const url = safeUrl(p.url, true);
        return url ? [{
            url, caption: limitStr(p.caption, 200),
            thumbnail: safeUrl(p.thumbnail, true), preview_url: safeUrl(p.preview_url, true),
        }] : [];
    });
}

export function sanitizeRestoredKind(kind: string, value: unknown): unknown {
    const body = record(value);
    if (value === null || typeof value !== 'object') {
        throw new Error('备份包含无效的栏目数据。');
    }
    switch (kind) {
        case 'content':
            return applyContentSettings(defaultContent(), body);
        case 'posts':
            return rows(value, 5000).filter((p) => typeof p.id === 'string' && id.test(p.id)).map((p): PostItem => {
                const format = p.format === 'markdown' ? 'markdown' : 'html';
                const rawMd = format === 'markdown' ? String(p.content_md ?? '').trim() : '';
                if (format === 'markdown' && Array.from(rawMd).length > 200000) {
                    throw new Error('备份中的 Markdown 文章内容超过 200,000 字符上限。');
                }
                const rawContent = String(p.content ?? '');
                if (textEncoder.encode(rawContent).byteLength > MAX_SINGLE_POST_BYTES * 2) {
                    throw new Error('备份中的单篇文章 HTML 内容过大，超过允许上限。');
                }
                const item: PostItem = {
                    id: String(p.id), title: limitStr(p.title, 150), subtitle: limitStr(p.subtitle, 250),
                    category: limitStr(p.category, 40) || '默认',
                    post_type: ['article', 'moment', 'note'].includes(String(p.post_type)) ? String(p.post_type) : 'article',
                    format,
                    content_md: rawMd,
                    content: sanitizeHtml(rawContent),
                    cover: safeUrl(p.cover, true), tags: Array.isArray(p.tags) ? p.tags.slice(0, 12).map((t) => limitStr(t, 30)) : [],
                    published: p.published === true, pinned: p.pinned === true, novel_mode: p.novel_mode === true,
                    chars_per_page: number(p.chars_per_page || 1800, 300, 10000),
                    scheduled_at: limitStr(p.scheduled_at, 40), created_at: limitStr(p.created_at, 40), updated_at: limitStr(p.updated_at, 40),
                };
                if (textEncoder.encode(JSON.stringify(item)).byteLength > MAX_SINGLE_POST_BYTES) {
                    throw new Error(`备份中的文章 "${item.title || item.id}" 体积超过 1.5 MB 限制。`);
                }
                return item;
            });
        case 'photos':
            return rows(value, 500).map((a) => ({
                id: limitStr(a.id, 120), title: limitStr(a.title, 120), description: limitStr(a.description, 500), date: limitStr(a.date, 40),
                photos: photos(a.photos),
                timeline: rows(a.timeline, 500).map((n) => ({
                    id: limitStr(n.id, 120), title: limitStr(n.title, 120), description: limitStr(n.description, 500),
                    date: limitStr(n.date, 40), photos: photos(n.photos),
                })),
            }));
        case 'carousel':
            return {
                enabled: body.enabled === true, source: ['albums', 'nodes', 'photos'].includes(String(body.source)) ? body.source : 'all',
                album_ids: tokens(body.album_ids, id, 5000), node_keys: tokens(body.node_keys, hash, 5000),
                photo_keys: tokens(body.photo_keys, hash, 5000), interval: number(body.interval || 6, 3, 60),
                order: body.order === 'random' ? 'random' : 'wall',
            };
        case 'music':
            return Object.fromEntries(Object.entries(body).slice(0, 1000).flatMap(([url, note]) => {
                const safe = safeUrl(url, true);
                return safe ? [[safe, { lyrics: limitStr(record(note).lyrics, 30000), updated_at: limitStr(record(note).updated_at, 40) }]] : [];
            }));
        case 'favorability':
            return rows(value, 10000).map((r) => ({
                username: limitStr(r.username, 80), score: number(r.score ?? -1, -1, 100), update_date: limitStr(r.update_date, 40),
            })).filter((r) => r.username);
        case 'guest_messages':
            return rows(value, 1000).map((m) => ({
                id: limitStr(m.id, 120), message: limitStr(m.message, 2000), time: limitStr(m.time, 40), read: m.read === true,
            }));
        case 'messages':
            return rows(value, 1000).map((m) => ({
                id: limitStr(m.id, 120), name: limitStr(m.name, 50), contact: limitStr(m.contact, 254),
                message: limitStr(m.message, 2000), time: limitStr(m.time, 40), read: m.read === true,
                reply: limitStr(m.reply, 2000), reply_time: limitStr(m.reply_time, 40), public_reply: m.public_reply === true,
                image: typeof m.image === 'string' && /^msg_[a-f0-9]+\.(?:jpe?g|png|gif|webp)$/i.test(m.image) ? m.image : '',
            }));
        case 'wall':
            return rows(value, 5000).map((w) => {
                const cleanVotes = Object.fromEntries(Object.entries(record(w.votes)).slice(0, 1000)
                    .filter(([key]) => hash.test(key))
                    .map(([key, votes]): [string, string[]] => [key, tokens(votes, /^(heart|hug|sparkles)$/, 3)])
                    .filter(([, votes]) => votes.length > 0));
                const voteCounts: Record<string, number> = { heart: 0, hug: 0, sparkles: 0 };
                for (const list of Object.values(cleanVotes)) {
                    for (const emoji of list) voteCounts[emoji] = (voteCounts[emoji] || 0) + 1;
                }
                const hasReactions = Boolean(w.reactions && typeof w.reactions === 'object' && !Array.isArray(w.reactions));
                const rawReactions = record(w.reactions);
                return {
                    id: limitStr(w.id, 120), name: limitStr(w.name, 50), message: limitStr(w.message, 1000),
                    time: limitStr(w.time, 40), pinned: w.pinned === true, deleted: w.deleted === true,
                    visibility: w.visibility === 'public' ? 'public' : 'private',
                    status: ['approved', 'rejected'].includes(String(w.status)) ? w.status : 'pending',
                    reply: limitStr(w.reply, 1000),
                    reactions: Object.fromEntries(reactions.map((emoji) => [
                        emoji,
                        hasReactions ? Math.max(number(rawReactions[emoji]), voteCounts[emoji]) : voteCounts[emoji],
                    ])),
                    votes: cleanVotes,
                };
            });
        case 'stats':
            return Object.fromEntries(Object.entries(body).filter(([date]) => day.test(date)).sort().slice(-90).map(([date, entry]) => {
                const stat = record(entry);
                const uv = tokens(stat.uv_hashes, hash, 20000);
                return [date, { pv: number(stat.pv), uv_count: number(stat.uv_count ?? uv.length), ...(uv.length ? { uv_hashes: uv } : {}) }];
            }));
        default:
            throw new Error('备份包含不支持的栏目。');
    }
}

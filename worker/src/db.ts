import {
    ALLOWED_SNAPSHOT_KINDS,
    BACKUP_KINDS,
    SnapshotKind,
    Env,
} from './types';
import type { PostItem } from './content';
import {
    compactUtcStamp,
    formatLocalDateTime,
    getAppTz,
    limitStr,
    randomHex,
    sha256Hex,
} from './security';

const initializedDbs = new WeakSet<D1Database>();

export async function ensureSchema(db: D1Database): Promise<void> {
    if (initializedDbs.has(db)) return;
    await db.batch([
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_store (
            kind TEXT PRIMARY KEY,
            payload TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_posts (
            id TEXT PRIMARY KEY,
            sort_order INTEGER NOT NULL,
            payload TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_lh_posts_order ON lh_posts (sort_order ASC, id ASC)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_posts_staging (
            batch_id TEXT NOT NULL,
            id TEXT NOT NULL,
            sort_order INTEGER NOT NULL,
            payload TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (batch_id, id)
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_history (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            created_at TEXT NOT NULL,
            created_unix REAL NOT NULL,
            label TEXT NOT NULL,
            checksum TEXT NOT NULL,
            payload TEXT NOT NULL,
            bytes INTEGER NOT NULL DEFAULT 0
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_lh_history_kind_unix ON lh_history (kind, created_unix)`),
        db.prepare('CREATE TABLE IF NOT EXISTS lh_history_purge (id TEXT PRIMARY KEY)'),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_backups (
            filename TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            size INTEGER NOT NULL,
            payload TEXT NOT NULL
        )`),
        db.prepare('CREATE TABLE IF NOT EXISTS lh_backup_purge (filename TEXT PRIMARY KEY)'),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_rate_limits (
            action TEXT NOT NULL,
            key TEXT NOT NULL,
            count INTEGER NOT NULL,
            expires INTEGER NOT NULL,
            PRIMARY KEY (action, key)
        )`),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_lh_rate_limits_expires ON lh_rate_limits (expires)'),
        db.prepare(`CREATE TABLE IF NOT EXISTS lh_nonces (
            scope TEXT NOT NULL,
            nonce TEXT NOT NULL,
            expires INTEGER NOT NULL,
            PRIMARY KEY (scope, nonce)
        )`),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_lh_nonces_expires ON lh_nonces (expires)'),
    ]);
    initializedDbs.add(db);
}

const HISTORY_INLINE_MAX_BYTES = 256 * 1024;
const MAX_HISTORY_BYTES = 20 * 1024 * 1024;
const MAX_SINGLE_POST_BYTES = 1500 * 1024;
const SNAPSHOT_ID_RE = new RegExp(`^\\d{14}_(?:${ALLOWED_SNAPSHOT_KINDS.join('|')})_[a-f0-9]{12}$`);

function historyObjectKey(id: string): string {
    return `private/history/${id}.json`;
}

async function purgeHistoryObjects(db: D1Database, media?: R2Bucket): Promise<void> {
    if (!media) return;
    try {
        const { results } = await db.prepare('SELECT id FROM lh_history_purge LIMIT 50').all<{ id: string }>();
        if (!results.length) return;
        await media.delete(results.map(({ id }) => historyObjectKey(id)));
        const placeholders = results.map(() => '?').join(', ');
        await db.prepare(`DELETE FROM lh_history_purge WHERE id IN (${placeholders})`)
            .bind(...results.map(({ id }) => id)).run();
    } catch {
        // 清理失败保留队列记录，等待后续快照操作重试
        console.error('[LiquidHome Worker] History object cleanup will be retried.');
    }
}

function encodePostPayload(post: PostItem): string {
    const encoded = JSON.stringify(post);
    if (new TextEncoder().encode(encoded).byteLength > MAX_SINGLE_POST_BYTES) {
        throw new Error('单篇文章内容过大，超过 1.5 MB 限制。');
    }
    return encoded;
}

async function migrateLegacyPostsIfNeeded(db: D1Database): Promise<PostItem[] | null> {
    const legacy = await db.prepare('SELECT payload FROM lh_store WHERE kind = ?').bind('posts').first<{ payload: string }>();
    if (!legacy || typeof legacy.payload !== 'string') return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(legacy.payload);
    } catch {
        return null;
    }
    if (!Array.isArray(parsed)) return null;
    const list = deduplicatePosts(parsed);
    const now = new Date().toISOString();
    const { batchId, swapStmts } = await stagePostsForAtomicSwap(db, list, now);
    try {
        await db.batch(swapStmts);
    } catch (error) {
        if (batchId) {
            await db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId).run().catch(() => undefined);
        }
        throw error;
    }
    return list;
}

export async function readPosts(db: D1Database): Promise<PostItem[]> {
    await ensureSchema(db);
    const res = await db.prepare('SELECT payload FROM lh_posts ORDER BY sort_order ASC, id ASC').all<{ payload: string }>();
    const rows = res.results || [];
    if (rows.length > 0) {
        const out: PostItem[] = [];
        for (const r of rows) {
            if (typeof r.payload !== 'string') continue;
            try {
                const parsed = JSON.parse(r.payload) as PostItem;
                if (parsed && typeof parsed === 'object') out.push(parsed);
            } catch {
                // 跳过单行损坏数据
            }
        }
        return out;
    }
    const migrated = await migrateLegacyPostsIfNeeded(db);
    return migrated ?? [];
}

export async function getPostById(db: D1Database, id: string): Promise<PostItem | null> {
    if (!id) return null;
    await ensureSchema(db);
    const row = await db.prepare('SELECT payload FROM lh_posts WHERE id = ?').bind(id).first<{ payload: string }>();
    if (row && typeof row.payload === 'string') {
        try {
            return JSON.parse(row.payload) as PostItem;
        } catch {
            return null;
        }
    }
    const posts = await readPosts(db);
    return posts.find((p) => p && p.id === id) || null;
}

function deduplicatePosts(posts: unknown): PostItem[] {
    const arr = Array.isArray(posts)
        ? posts.filter((p): p is PostItem => Boolean(p && typeof p === 'object' && typeof (p as PostItem).id === 'string' && (p as PostItem).id))
        : [];
    const seen = new Set<string>();
    const unique: PostItem[] = [];
    for (const p of arr) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        unique.push(p);
    }
    return unique;
}

async function runStatementBatches(db: D1Database, stmts: D1PreparedStatement[], batchSize = 50): Promise<void> {
    for (let i = 0; i < stmts.length; i += batchSize) {
        await db.batch(stmts.slice(i, i + batchSize));
    }
}

async function stagePostsForAtomicSwap(
    db: D1Database,
    posts: unknown,
    now: string
): Promise<{ batchId: string | null; swapStmts: D1PreparedStatement[] }> {
    const unique = deduplicatePosts(posts);
    const encodedRows = unique.map((p, idx) => ({
        id: p.id,
        sortOrder: idx,
        payload: encodePostPayload(p),
    }));

    if (encodedRows.length === 0) {
        return {
            batchId: null,
            swapStmts: [
                db.prepare('DELETE FROM lh_posts'),
                db.prepare('DELETE FROM lh_store WHERE kind = ?').bind('posts'),
            ],
        };
    }

    const batchId = randomHex(8);
    const stageStmts = encodedRows.map((row) =>
        db.prepare('INSERT INTO lh_posts_staging (batch_id, id, sort_order, payload, updated_at) VALUES (?, ?, ?, ?, ?)')
            .bind(batchId, row.id, row.sortOrder, row.payload, now)
    );
    try {
        await runStatementBatches(db, stageStmts, 50);
    } catch (error) {
        await db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId).run().catch(() => undefined);
        throw error;
    }

    return {
        batchId,
        swapStmts: [
            db.prepare('DELETE FROM lh_posts'),
            db.prepare('DELETE FROM lh_store WHERE kind = ?').bind('posts'),
            db.prepare('INSERT INTO lh_posts (id, sort_order, payload, updated_at) SELECT id, sort_order, payload, updated_at FROM lh_posts_staging WHERE batch_id = ? ORDER BY sort_order ASC').bind(batchId),
            db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId),
        ],
    };
}

export async function readKind<T>(db: D1Database, kind: string, fallback: T): Promise<T> {
    await ensureSchema(db);
    if (kind === 'posts') {
        return (await readPosts(db)) as unknown as T;
    }
    const row = await db.prepare('SELECT payload FROM lh_store WHERE kind = ?').bind(kind).first<{ payload: string }>();
    if (!row || typeof row.payload !== 'string') return fallback;
    try {
        return JSON.parse(row.payload) as T;
    } catch {
        return fallback;
    }
}

function storeUpsert(db: D1Database, kind: string, value: unknown, now: string): D1PreparedStatement {
    return db
        .prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(kind) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
        .bind(kind, JSON.stringify(value), now);
}

export async function writeKind(db: D1Database, kind: string, value: unknown): Promise<void> {
    await ensureSchema(db);
    const now = new Date().toISOString();
    if (kind === 'posts') {
        const { batchId, swapStmts } = await stagePostsForAtomicSwap(db, value, now);
        try {
            await db.batch(swapStmts);
        } catch (error) {
            if (batchId) {
                await db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId).run().catch(() => undefined);
            }
            throw error;
        }
        return;
    }
    await storeUpsert(db, kind, value, now).run();
}

export async function writeKindsAtomic(db: D1Database, entries: ReadonlyArray<readonly [string, unknown]>): Promise<void> {
    await ensureSchema(db);
    if (!entries.length) return;
    const now = new Date().toISOString();
    const atomicStmts: D1PreparedStatement[] = [];
    const stageBatchIds: string[] = [];
    try {
        for (const [kind, value] of entries) {
            if (kind === 'posts') {
                const { batchId, swapStmts } = await stagePostsForAtomicSwap(db, value, now);
                if (batchId) stageBatchIds.push(batchId);
                atomicStmts.push(...swapStmts);
            } else {
                atomicStmts.push(storeUpsert(db, kind, value, now));
            }
        }
        if (atomicStmts.length) {
            await db.batch(atomicStmts);
        }
    } catch (error) {
        for (const batchId of stageBatchIds) {
            await db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId).run().catch(() => undefined);
        }
        throw error;
    }
}

export async function initializeStore(env: Env, entries: ReadonlyArray<readonly [string, unknown]>): Promise<boolean> {
    await ensureSchema(env.DB);
    const now = new Date().toISOString();
    const marker = JSON.stringify({ installed_at: now, runtime: 'cloudflare' });
    const atomicStmts: D1PreparedStatement[] = [
        env.DB.prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?)').bind('_installed', marker, now),
    ];
    const stageBatchIds: string[] = [];
    try {
        for (const [kind, value] of entries) {
            if (kind === 'posts') {
                const { batchId, swapStmts } = await stagePostsForAtomicSwap(env.DB, value, now);
                if (batchId) stageBatchIds.push(batchId);
                atomicStmts.push(...swapStmts);
            } else {
                atomicStmts.push(storeUpsert(env.DB, kind, value, now));
            }
        }
        // 主键唯一约束保证只有一个并发安装器提交；D1 冲突或任意失败时整批自动回滚。
        await env.DB.batch(atomicStmts);
        return true;
    } catch (error) {
        for (const batchId of stageBatchIds) {
            await dbCleanupStaging(env.DB, batchId);
        }
        if (await isInstalled(env)) return false;
        throw error;
    }
}

async function dbCleanupStaging(db: D1Database, batchId: string): Promise<void> {
    await db.prepare('DELETE FROM lh_posts_staging WHERE batch_id = ?').bind(batchId).run().catch(() => undefined);
}

export interface PostsDeltaSnapshot {
    __lh_snapshot_mode: 'posts_delta';
    action: string;
    posts: PostItem[];
}

export function isPostsDeltaSnapshot(data: unknown): data is PostsDeltaSnapshot {
    return Boolean(
        data &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        (data as PostsDeltaSnapshot).__lh_snapshot_mode === 'posts_delta' &&
        Array.isArray((data as PostsDeltaSnapshot).posts)
    );
}

async function insertPostsSnapshotSafe(
    env: Env,
    prevPosts: PostItem[],
    affectedPosts: PostItem[],
    action: string,
    label: string,
    throwOnError = false
): Promise<void> {
    const enc = new TextEncoder();
    const fullBytes = enc.encode(JSON.stringify(prevPosts)).byteLength;
    if (fullBytes <= MAX_HISTORY_BYTES) {
        await insertSnapshot(env, 'posts', prevPosts, label);
        return;
    }
    if (!affectedPosts.length) {
        return;
    }
    const maxChunkBytes = MAX_HISTORY_BYTES - 2 * 1024 * 1024;
    const chunks: PostItem[][] = [];
    let currentChunk: PostItem[] = [];
    let approxBytes = 128;

    for (const p of affectedPosts) {
        const size = enc.encode(JSON.stringify(p)).byteLength + 4;
        if (size > maxChunkBytes) {
            continue;
        }
        if (currentChunk.length > 0 && approxBytes + size > maxChunkBytes) {
            chunks.push(currentChunk);
            currentChunk = [];
            approxBytes = 128;
        }
        currentChunk.push(p);
        approxBytes += size;
    }
    if (currentChunk.length > 0) {
        chunks.push(currentChunk);
    }
    if (!chunks.length) {
        return;
    }
    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const delta: PostsDeltaSnapshot = {
            __lh_snapshot_mode: 'posts_delta',
            action,
            posts: chunk,
        };
        const chunkLabel = chunks.length > 1
            ? `${label}（增量分块 ${i + 1}/${chunks.length}）`
            : `${label}（增量）`;
        try {
            await insertSnapshot(env, 'posts', delta, chunkLabel);
        } catch (error) {
            if (throwOnError) {
                throw error;
            }
            // 总量超限时优先保障管理员日常编辑/删除可用，不因快照失败造成死锁
        }
    }
}

export async function snapshotKindBeforeRestore(
    env: Env,
    kind: string,
    current: unknown,
    label = '恢复内容 JSON 备份前'
): Promise<void> {
    if (kind === 'posts' && Array.isArray(current)) {
        await insertPostsSnapshotSafe(env, current as PostItem[], current as PostItem[], 'restore_backup', label, true);
        return;
    }
    await insertSnapshot(env, kind, current, label);
}

export async function upsertPost(env: Env, post: PostItem, snapshotLabel = '保存文章前'): Promise<PostItem> {
    await ensureSchema(env.DB);
    const encoded = encodePostPayload(post);
    const prevPosts = await readPosts(env.DB);
    const existing = prevPosts.find((p) => p && p.id === post.id);
    if (existing || prevPosts.length > 0) {
        const changed = existing ? [existing] : [];
        await insertPostsSnapshotSafe(env, prevPosts, changed, 'upsert', snapshotLabel);
    }
    const now = new Date().toISOString();
    if (existing) {
        await env.DB.prepare('UPDATE lh_posts SET payload = ?, updated_at = ? WHERE id = ?')
            .bind(encoded, now, post.id).run();
    } else {
        const minRow = await env.DB.prepare('SELECT MIN(sort_order) AS min_order FROM lh_posts')
            .first<{ min_order: number | null }>();
        const nextOrder = typeof minRow?.min_order === 'number' ? minRow.min_order - 1 : 0;
        await env.DB.prepare('INSERT INTO lh_posts (id, sort_order, payload, updated_at) VALUES (?, ?, ?, ?)')
            .bind(post.id, nextOrder, encoded, now).run();
    }
    return post;
}

export async function deletePostById(env: Env, id: string, snapshotLabel = '删除文章前'): Promise<boolean> {
    await ensureSchema(env.DB);
    const prevPosts = await readPosts(env.DB);
    const target = prevPosts.find((p) => p && p.id === id);
    if (!target) return false;
    await insertPostsSnapshotSafe(env, prevPosts, [target], 'delete', snapshotLabel);
    await env.DB.prepare('DELETE FROM lh_posts WHERE id = ?').bind(id).run();
    return true;
}

export async function togglePostPin(env: Env, id: string): Promise<boolean> {
    await ensureSchema(env.DB);
    const existing = await getPostById(env.DB, id);
    if (!existing) return false;
    const updated: PostItem = { ...existing, pinned: !existing.pinned };
    const encoded = encodePostPayload(updated);
    await env.DB.prepare('UPDATE lh_posts SET payload = ?, updated_at = ? WHERE id = ?')
        .bind(encoded, new Date().toISOString(), id).run();
    return true;
}

export async function batchUpdatePostsStatus(
    env: Env,
    ids: Set<string>,
    published: boolean,
    snapshotLabel = '批量更新文章状态前'
): Promise<void> {
    if (!ids.size) return;
    await ensureSchema(env.DB);
    const prevPosts = await readPosts(env.DB);
    const targets = prevPosts.filter((p) => p && ids.has(p.id));
    if (!targets.length) return;
    await insertPostsSnapshotSafe(env, prevPosts, targets, 'batch_status', snapshotLabel);
    const now = new Date().toISOString();
    const stmts = targets.map((p) =>
        env.DB.prepare('UPDATE lh_posts SET payload = ?, updated_at = ? WHERE id = ?')
            .bind(encodePostPayload({ ...p, published }), now, p.id)
    );
    await runStatementBatches(env.DB, stmts, 50);
}

export async function batchDeletePosts(env: Env, ids: Set<string>, snapshotLabel = '批量删除文章前'): Promise<void> {
    if (!ids.size) return;
    await ensureSchema(env.DB);
    const prevPosts = await readPosts(env.DB);
    const targets = prevPosts.filter((p) => p && ids.has(p.id));
    if (!targets.length) return;
    await insertPostsSnapshotSafe(env, prevPosts, targets, 'batch_delete', snapshotLabel);
    const stmts = targets.map((p) => env.DB.prepare('DELETE FROM lh_posts WHERE id = ?').bind(p.id));
    await runStatementBatches(env.DB, stmts, 50);
}

export async function replaceAllPosts(env: Env, posts: PostItem[], snapshotLabel = '恢复历史版本前'): Promise<void> {
    await ensureSchema(env.DB);
    const prevPosts = await readPosts(env.DB);
    if (prevPosts.length > 0 && JSON.stringify(prevPosts) !== JSON.stringify(posts)) {
        const nextById = new Map(posts.map((p) => [p.id, JSON.stringify(p)]));
        const changed = prevPosts.filter((p) => nextById.get(p.id) !== JSON.stringify(p));
        await insertPostsSnapshotSafe(env, prevPosts, changed, 'replace_all', snapshotLabel);
    }
    await writeKind(env.DB, 'posts', posts);
}

export async function mergeRestoredPosts(env: Env, deltaPosts: PostItem[], snapshotLabel = '恢复增量快照前'): Promise<void> {
    await ensureSchema(env.DB);
    const unique = deduplicatePosts(deltaPosts);
    if (!unique.length) return;
    const prevPosts = await readPosts(env.DB);
    const prevMap = new Map(prevPosts.map((p) => [p.id, p]));
    const affectedPrev = unique.map((p) => prevMap.get(p.id)).filter((p): p is PostItem => Boolean(p));
    if (affectedPrev.length > 0 || prevPosts.length > 0) {
        await insertPostsSnapshotSafe(env, prevPosts, affectedPrev, 'merge_restore', snapshotLabel);
    }
    const now = new Date().toISOString();
    const minRow = await env.DB.prepare('SELECT MIN(sort_order) AS min_order FROM lh_posts').first<{ min_order: number | null }>();
    let nextOrder = typeof minRow?.min_order === 'number' ? minRow.min_order - 1 : 0;
    const stmts: D1PreparedStatement[] = [];
    for (const p of unique) {
        const encoded = encodePostPayload(p);
        if (prevMap.has(p.id)) {
            stmts.push(env.DB.prepare('UPDATE lh_posts SET payload = ?, updated_at = ? WHERE id = ?').bind(encoded, now, p.id));
        } else {
            stmts.push(env.DB.prepare('INSERT INTO lh_posts (id, sort_order, payload, updated_at) VALUES (?, ?, ?, ?)').bind(p.id, nextOrder--, encoded, now));
        }
    }
    await runStatementBatches(env.DB, stmts, 50);
}

interface PreparedSnapshot {
    id: string;
    insert: D1PreparedStatement;
    purgeMark: D1PreparedStatement;
    prune: D1PreparedStatement;
    r2Key: string | null;
}

async function prepareSnapshot(
    db: D1Database,
    kind: string,
    payload: unknown,
    label: string,
    expectedPayload?: string,
    media?: R2Bucket
): Promise<PreparedSnapshot> {
    const id = `${compactUtcStamp()}_${kind}_${randomHex(6)}`;
    const createdAt = new Date().toISOString();
    const createdUnix = Date.now() / 1000;
    const encoded = JSON.stringify(payload);
    const encodedBytes = new TextEncoder().encode(encoded);
    if (encodedBytes.byteLength > MAX_HISTORY_BYTES) {
        throw new Error('历史快照体积超过 20 MiB 上限。');
    }
    const checksum = await sha256Hex(encoded);
    const cleanLabel = limitStr(label || '内容修改前', 80);

    let r2Key: string | null = null;
    let storedPayload = encoded;
    if (media && (kind === 'posts' || encodedBytes.byteLength > HISTORY_INLINE_MAX_BYTES)) {
        r2Key = historyObjectKey(id);
        const putRes = await media.put(r2Key, encodedBytes, {
            onlyIf: { etagDoesNotMatch: '*' },
            httpMetadata: { contentType: 'application/json; charset=utf-8' },
        });
        if (!putRes) {
            throw new Error('历史快照对象名冲突，请重试。');
        }
        storedPayload = '';
    }

    const fields = [id, kind, createdAt, createdUnix, cleanLabel, checksum, storedPayload, encodedBytes.byteLength];
    const insert = expectedPayload === undefined
        ? db.prepare(`INSERT INTO lh_history (id, kind, created_at, created_unix, label, checksum, payload, bytes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...fields)
        : db.prepare(`INSERT INTO lh_history (id, kind, created_at, created_unix, label, checksum, payload, bytes)
            SELECT ?, ?, ?, ?, ?, ?, ?, ? FROM lh_store WHERE kind = ? AND payload = ?`).bind(...fields, kind, expectedPayload);
    const overflow = 'SELECT id FROM lh_history WHERE kind = ? ORDER BY created_unix DESC, id DESC LIMIT -1 OFFSET 40';
    const purgeMark = db.prepare(`INSERT OR IGNORE INTO lh_history_purge (id)
        SELECT id FROM lh_history WHERE payload = '' AND id IN (${overflow})
        AND EXISTS (SELECT 1 FROM lh_history WHERE id = ?)`).bind(kind, id);
    const prune = db.prepare(`DELETE FROM lh_history WHERE id IN (${overflow})
        AND EXISTS (SELECT 1 FROM lh_history WHERE id = ?)`).bind(kind, id);
    return { id, insert, purgeMark, prune, r2Key };
}

export async function insertSnapshot(env: Env, kind: string, payload: unknown, label: string): Promise<string> {
    if (!(ALLOWED_SNAPSHOT_KINDS as readonly string[]).includes(kind)) {
        throw new Error('不支持为该栏目创建历史快照。');
    }
    await ensureSchema(env.DB);
    const { id, insert, purgeMark, prune, r2Key } = await prepareSnapshot(env.DB, kind, payload, label, undefined, env.MEDIA);
    try {
        await env.DB.batch([insert, purgeMark, prune]);
    } catch (error) {
        if (r2Key) {
            const saved = await env.DB.prepare('SELECT id FROM lh_history WHERE id = ?').bind(id).first().catch(() => undefined);
            if (saved === null) await env.MEDIA.delete(r2Key).catch(() => undefined);
        }
        throw error;
    }
    await purgeHistoryObjects(env.DB, env.MEDIA);
    return id;
}

export async function updateKind<T>(
    db: D1Database,
    kind: string,
    fallback: T,
    mutator: (prev: T) => T | Promise<T>,
    snapshot = false,
    snapshotLabel = '内容修改前',
    media?: R2Bucket
): Promise<T> {
    await ensureSchema(db);
    const canSnapshot = snapshot && (ALLOWED_SNAPSHOT_KINDS as readonly string[]).includes(kind);
    for (let attempt = 0; attempt < 5; attempt++) {
        const row = await db.prepare('SELECT payload FROM lh_store WHERE kind = ?').bind(kind).first<{ payload: string }>();
        let prev = fallback;
        if (row) {
            try {
                prev = JSON.parse(row.payload) as T;
            } catch {
                prev = fallback;
            }
        }
        // 并发写入冲突时会使用最新提交值重跑 mutator。
        const next = await mutator(structuredClone(prev));
        const nextJson = JSON.stringify(next);
        const now = new Date().toISOString();
        if (row && nextJson === JSON.stringify(prev)) return next;

        let result: D1Result;
        if (!row) {
            result = await db.prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(kind) DO NOTHING')
                .bind(kind, nextJson, now).run();
        } else {
            const write = db.prepare('UPDATE lh_store SET payload = ?, updated_at = ? WHERE kind = ? AND payload = ?')
                .bind(nextJson, now, kind, row.payload);
            if (canSnapshot) {
                const prepared = await prepareSnapshot(db, kind, prev, snapshotLabel, row.payload, media);
                try {
                    [, result] = await db.batch([prepared.insert, write, prepared.purgeMark, prepared.prune]);
                } catch (error) {
                    if (prepared.r2Key && media) {
                        const saved = await db.prepare('SELECT id FROM lh_history WHERE id = ?').bind(prepared.id).first().catch(() => undefined);
                        if (saved === null) await media.delete(prepared.r2Key).catch(() => undefined);
                    }
                    throw error;
                }
                if ((result.meta.changes ?? 0) === 0 && prepared.r2Key && media) {
                    await media.delete(prepared.r2Key).catch(() => undefined);
                }
            } else {
                result = await write.run();
            }
        }
        if ((result.meta.changes ?? 0) > 0) {
            if (canSnapshot) await purgeHistoryObjects(db, media);
            return next;
        }
    }
    throw new Error('数据正在更新，请稍后重试。');
}

export async function getAppSecret(env: Env): Promise<string> {
    const fromEnv = (env.APP_SECRET || '').trim();
    if (fromEnv.length >= 32) return fromEnv;
    const stored = await updateKind(env.DB, '_secret', { secret: '', created_at: '' }, (prev) => {
        if (typeof prev?.secret === 'string' && prev.secret.length >= 32) return prev;
        return { secret: randomHex(32), created_at: new Date().toISOString() };
    });
    return stored.secret;
}

export async function isInstalled(env: Env): Promise<boolean> {
    const marker = await readKind<{ installed_at?: string } | null>(env.DB, '_installed', null);
    if (marker && marker.installed_at) return true;
    const adm = await readKind<{ password_hash?: string } | null>(env.DB, 'admin', null);
    return Boolean(adm && adm.password_hash);
}

export async function checkRateLimit(
    db: D1Database,
    action: string,
    key: string,
    limit: number,
    windowSec: number
): Promise<boolean> {
    return reserveRateLimits(db, [{ action, key, limit }], windowSec);
}

type RateLimitKey = { action: string; key: string };

export async function reserveRateLimits(db: D1Database, keys: Array<RateLimitKey & { limit: number }>, windowSec: number): Promise<boolean> {
    await ensureSchema(db);
    if (!keys.length) return true;
    const now = Math.floor(Date.now() / 1000);
    const values = keys.map(() => '(?, ?, ?)').join(', ');
    const result = await db.prepare(`WITH requested(action, key, cap) AS (VALUES ${values})
        INSERT INTO lh_rate_limits (action, key, count, expires)
        SELECT action, key, 1, ? FROM requested
        WHERE NOT EXISTS (
            SELECT 1 FROM lh_rate_limits current
            JOIN requested r ON current.action = r.action AND current.key = r.key
            WHERE current.expires > ? AND current.count >= r.cap
        ) ON CONFLICT(action, key) DO UPDATE SET
            count = CASE WHEN lh_rate_limits.expires <= ? THEN 1 ELSE lh_rate_limits.count + 1 END,
            expires = CASE WHEN lh_rate_limits.expires <= ? THEN excluded.expires ELSE lh_rate_limits.expires END`)
        .bind(...keys.flatMap(({ action, key, limit }) => [action, key, limit]), now + windowSec, now, now, now).run();
    if (Math.random() < 1 / 16) {
        await db.prepare(`DELETE FROM lh_rate_limits WHERE rowid IN (
            SELECT rowid FROM lh_rate_limits WHERE expires <= ? ORDER BY expires LIMIT 128
        )`).bind(now).run().catch(() => undefined);
    }
    return (result.meta.changes ?? 0) === keys.length;
}

export async function clearRateLimits(db: D1Database, keys: RateLimitKey[]): Promise<void> {
    await ensureSchema(db);
    if (!keys.length) return;
    await db.batch(
        keys.map(({ action, key }) =>
            db.prepare('DELETE FROM lh_rate_limits WHERE action = ? AND key = ?').bind(action, key)
        )
    );
}

export async function claimReplayNonce(db: D1Database, scope: string, nonce: string, expiresAt: number): Promise<boolean> {
    await ensureSchema(db);
    const now = Math.floor(Date.now() / 1000);
    if (expiresAt <= now) return false;
    const result = await db.prepare(`INSERT INTO lh_nonces (scope, nonce, expires) VALUES (?, ?, ?)
        ON CONFLICT(scope, nonce) DO UPDATE SET expires = excluded.expires WHERE lh_nonces.expires <= ?`)
        .bind(scope, nonce, expiresAt, now).run();
    if (Math.random() < 1 / 16) {
        await db.prepare(`DELETE FROM lh_nonces WHERE rowid IN (
            SELECT rowid FROM lh_nonces WHERE expires <= ? ORDER BY expires LIMIT 128
        )`).bind(now).run().catch(() => undefined);
    }
    return (result.meta.changes ?? 0) > 0;
}

export async function hasActiveNonce(db: D1Database, scope: string, nonce: string): Promise<boolean> {
    await ensureSchema(db);
    const row = await db.prepare('SELECT 1 FROM lh_nonces WHERE scope = ? AND nonce = ? AND expires > ?')
        .bind(scope, nonce, Math.floor(Date.now() / 1000)).first();
    return row !== null;
}

export interface OpLogItem {
    id: string;
    time: string;
    ip: string;
    user: string;
    action: string;
    detail: string;
    result: string;
}

export async function logOperation(
    env: Env,
    ip: string,
    user: string,
    action: string,
    detail: string,
    result: 'ok' | 'failed' = 'ok'
): Promise<void> {
    const tz = getAppTz(env);
    await updateKind<OpLogItem[]>(
        env.DB,
        'operation_logs',
        [],
        (logs) => {
            const list = Array.isArray(logs) ? logs : [];
            list.unshift({
                id: randomHex(8),
                time: formatLocalDateTime(Date.now(), tz),
                ip: limitStr(ip, 64),
                user: limitStr(user || 'system', 40),
                action: limitStr(action, 40),
                detail: limitStr(detail, 200),
                result,
            });
            return list.slice(0, 500);
        },
        false
    );
}

export async function listHistory(db: D1Database): Promise<Array<{
    id: string;
    kind: string;
    created_at: string;
    label: string;
    checksum: string;
    bytes: number;
    created_unix: number;
}>> {
    await ensureSchema(db);
    const res = await db
        .prepare('SELECT id, kind, created_at, created_unix, label, checksum, bytes FROM lh_history ORDER BY created_unix DESC LIMIT 100')
        .all<{
            id: string;
            kind: string;
            created_at: string;
            created_unix: number;
            label: string;
            checksum: string;
            bytes: number;
        }>();
    return res.results || [];
}

export async function getHistoryEntry(env: Env, id: string): Promise<{
    id: string;
    kind: SnapshotKind;
    created_at: string;
    created_unix: number;
    label: string;
    checksum: string;
    bytes: number;
    data: unknown;
} | null> {
    if (!SNAPSHOT_ID_RE.test(id)) {
        return null;
    }
    await ensureSchema(env.DB);
    const row = await env.DB
        .prepare('SELECT id, kind, created_at, created_unix, label, checksum, payload, bytes FROM lh_history WHERE id = ?')
        .bind(id)
        .first<{
            id: string;
            kind: SnapshotKind;
            created_at: string;
            created_unix: number;
            label: string;
            checksum: string;
            payload: string;
            bytes: number;
        }>();
    if (!row) return null;
    let rawPayload = row.payload;
    if (!rawPayload) {
        const object = await env.MEDIA.get(historyObjectKey(row.id));
        if (!object || object.size > MAX_HISTORY_BYTES) return null;
        rawPayload = await object.text();
    }
    let data: unknown;
    try {
        data = JSON.parse(rawPayload);
    } catch {
        return null;
    }
    return {
        id: row.id,
        kind: row.kind,
        created_at: row.created_at,
        created_unix: row.created_unix,
        label: row.label,
        checksum: row.checksum,
        bytes: row.bytes,
        data,
    };
}

export async function createCheckpoint(env: Env, label = '手动保存检查点'): Promise<string[]> {
    const kinds: SnapshotKind[] = ['posts', 'photos', 'content', 'carousel', 'favorability'];
    const created: string[] = [];
    for (const k of kinds) {
        if (!ALLOWED_SNAPSHOT_KINDS.includes(k)) continue;
        const current = await readKind<unknown>(env.DB, k, k === 'content' || k === 'carousel' ? {} : []);
        const encoded = JSON.stringify(current);
        if (new TextEncoder().encode(encoded).byteLength > MAX_HISTORY_BYTES) continue;
        const checksum = await sha256Hex(encoded);
        const latest = await env.DB
            .prepare('SELECT checksum FROM lh_history WHERE kind = ? ORDER BY created_unix DESC LIMIT 1')
            .bind(k)
            .first<{ checksum: string }>();
        if (latest && latest.checksum === checksum) continue;
        const id = await insertSnapshot(env, k, current, label);
        created.push(id);
    }
    return created;
}

const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const BACKUP_FILENAME = /^backup_\d{8}_\d{6}_[a-f0-9]{8}\.json$/;

export async function cleanupOrphanedContentMedia(
    env: Env,
    prefix: 'uploads/avatars/' | 'uploads/backgrounds/',
    candidateKey = ''
): Promise<void> {
    await ensureSchema(env.DB);
    const field = prefix === 'uploads/avatars/' ? 'avatar' : 'bg_image';
    const keep = new Set<string>();

    const current = await readKind<Record<string, unknown>>(env.DB, 'content', {});
    const curVal = typeof current?.[field] === 'string' ? current[field].trim() : '';
    if (curVal.startsWith(prefix)) {
        keep.add(curVal);
    }

    const histRows = await env.DB
        .prepare("SELECT id FROM lh_history WHERE kind = 'content' ORDER BY created_unix DESC LIMIT 50")
        .all<{ id: string }>();
    for (const row of histRows.results || []) {
        try {
            const snap = await getHistoryEntry(env, row.id);
            const snapData = snap && snap.data && typeof snap.data === 'object' && !Array.isArray(snap.data)
                ? (snap.data as Record<string, unknown>)
                : null;
            const ref = typeof snapData?.[field] === 'string' ? snapData[field].trim() : '';
            if (ref.startsWith(prefix)) {
                keep.add(ref);
            }
        } catch {
            if (candidateKey && candidateKey.startsWith(prefix)) {
                keep.add(candidateKey);
            }
        }
    }

    const toDelete = new Set<string>();
    if (candidateKey && candidateKey.startsWith(prefix) && !keep.has(candidateKey)) {
        toDelete.add(candidateKey);
    }

    try {
        let cursor: string | undefined = undefined;
        do {
            const listed = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
            for (const obj of listed.objects || []) {
                if (obj?.key && obj.key.startsWith(prefix) && !keep.has(obj.key)) {
                    toDelete.add(obj.key);
                }
            }
            cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);
    } catch {
        // list 不可用时至少处理传入的 candidateKey
    }

    if (toDelete.size > 0) {
        await env.MEDIA.delete([...toDelete]).catch(() => undefined);
    }
}

function backupObjectKey(filename: string): string {
    return `private/backups/${filename}`;
}

async function purgeBackupObjects(env: Env): Promise<void> {
    try {
        const { results } = await env.DB.prepare('SELECT filename FROM lh_backup_purge LIMIT 50').all<{ filename: string }>();
        if (results.length === 0) return;
        await env.MEDIA.delete(results.map(({ filename }) => backupObjectKey(filename)));
        const parameters = results.map(() => '?').join(', ');
        await env.DB.prepare(`DELETE FROM lh_backup_purge WHERE filename IN (${parameters})`)
            .bind(...results.map(({ filename }) => filename)).run();
    } catch {
        // The queue retains entries so a later backup operation can retry deletion.
        console.error('[LiquidHome Worker] Backup object cleanup will be retried.');
    }
}

export async function exportFullBackup(env: Env, note = '后台手动备份'): Promise<{
    filename: string;
    created_at: string;
    size: number;
}> {
    const db = env.DB;
    await ensureSchema(db);
    const data: Record<string, unknown> = {};
    for (const k of BACKUP_KINDS) {
        data[k] = await readKind<unknown>(db, k, k === 'content' || k === 'carousel' || k === 'music' || k === 'stats' ? {} : []);
    }
    const createdAt = new Date().toISOString();
    const checksum = await sha256Hex(JSON.stringify(data));
    const bundle = {
        format: 'liquidhome-backup-v1',
        created_at: createdAt,
        note: limitStr(note || '后台手动备份', 100),
        checksum,
        data,
    };
    const payload = new TextEncoder().encode(JSON.stringify(bundle));
    if (payload.byteLength > MAX_BACKUP_BYTES) throw new Error('整站备份超过 20 MiB 上限。');
    const stamp = compactUtcStamp();
    const filename = `backup_${stamp.slice(0, 8)}_${stamp.slice(8, 14)}_${randomHex(4)}.json`;
    const key = backupObjectKey(filename);
    const object = await env.MEDIA.put(key, payload, {
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });
    if (!object) throw new Error('备份文件名已存在，请重试。');
    try {
        // An empty payload denotes a private R2 backup. Existing JSON in D1 remains readable.
        const overflow = 'SELECT filename FROM lh_backups ORDER BY filename DESC LIMIT -1 OFFSET 20';
        await db.batch([
            db.prepare('INSERT INTO lh_backups (filename, created_at, size, payload) VALUES (?, ?, ?, ?)')
                .bind(filename, createdAt, payload.byteLength, ''),
            db.prepare(`INSERT OR IGNORE INTO lh_backup_purge (filename)
                SELECT filename FROM lh_backups WHERE payload = '' AND filename IN (${overflow})`),
            db.prepare(`DELETE FROM lh_backups WHERE filename IN (${overflow})`),
        ]);
    } catch (error) {
        const saved = await db.prepare('SELECT filename FROM lh_backups WHERE filename = ?').bind(filename).first().catch(() => undefined);
        if (saved === null) await env.MEDIA.delete(key).catch(() => undefined);
        throw error;
    }

    await purgeBackupObjects(env);
    return { filename, created_at: createdAt, size: payload.byteLength };
}

export async function listBackups(db: D1Database): Promise<Array<{ filename: string; size: number; created_at: string }>> {
    await ensureSchema(db);
    const res = await db
        .prepare('SELECT filename, size, created_at FROM lh_backups ORDER BY filename DESC')
        .all<{ filename: string; size: number; created_at: string }>();
    return res.results || [];
}

export async function getBackupPayload(env: Env, filename: string): Promise<string | null> {
    if (!BACKUP_FILENAME.test(filename)) return null;
    await ensureSchema(env.DB);
    const row = await env.DB.prepare('SELECT payload FROM lh_backups WHERE filename = ?').bind(filename).first<{ payload: string }>();
    if (!row) return null;
    if (row.payload) return row.payload;
    const object = await env.MEDIA.get(backupObjectKey(filename));
    if (!object || object.size > MAX_BACKUP_BYTES) return null;
    return object.text();
}

export async function deleteBackup(env: Env, filename: string): Promise<boolean> {
    if (!BACKUP_FILENAME.test(filename)) return false;
    await ensureSchema(env.DB);
    const [, result] = await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO lh_backup_purge (filename)
            SELECT filename FROM lh_backups WHERE filename = ? AND payload = ''`).bind(filename),
        env.DB.prepare('DELETE FROM lh_backups WHERE filename = ?').bind(filename),
    ]);
    await purgeBackupObjects(env);
    return (result.meta.changes ?? 0) > 0;
}

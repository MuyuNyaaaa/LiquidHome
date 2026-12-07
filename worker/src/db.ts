import {
    ALLOWED_SNAPSHOT_KINDS,
    BACKUP_KINDS,
    SnapshotKind,
    Env,
} from './types';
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

export async function readKind<T>(db: D1Database, kind: string, fallback: T): Promise<T> {
    await ensureSchema(db);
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
    await storeUpsert(db, kind, value, new Date().toISOString()).run();
}

export async function writeKindsAtomic(db: D1Database, entries: ReadonlyArray<readonly [string, unknown]>): Promise<void> {
    await ensureSchema(db);
    const now = new Date().toISOString();
    if (entries.length) await db.batch(entries.map(([kind, value]) => storeUpsert(db, kind, value, now)));
}

export async function initializeStore(env: Env, entries: ReadonlyArray<readonly [string, unknown]>): Promise<boolean> {
    await ensureSchema(env.DB);
    const now = new Date().toISOString();
    const marker = JSON.stringify({ installed_at: now, runtime: 'cloudflare' });
    try {
        // The primary key allows one installer to commit. D1 rolls the whole batch back on conflict.
        await env.DB.batch([
            env.DB.prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?)').bind('_installed', marker, now),
            ...entries.map(([kind, value]) => storeUpsert(env.DB, kind, value, now)),
        ]);
        return true;
    } catch (error) {
        if (await isInstalled(env)) return false;
        throw error;
    }
}

async function prepareSnapshot(db: D1Database, kind: string, payload: unknown, label: string, expectedPayload?: string) {
    const id = `${compactUtcStamp()}_${kind}_${randomHex(6)}`;
    const createdAt = new Date().toISOString();
    const createdUnix = Date.now() / 1000;
    const encoded = JSON.stringify(payload);
    const checksum = await sha256Hex(encoded);
    const cleanLabel = limitStr(label || '内容修改前', 80);
    const fields = [id, kind, createdAt, createdUnix, cleanLabel, checksum, encoded, new TextEncoder().encode(encoded).byteLength];
    const insert = expectedPayload === undefined
        ? db.prepare(`INSERT INTO lh_history (id, kind, created_at, created_unix, label, checksum, payload, bytes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...fields)
        : db.prepare(`INSERT INTO lh_history (id, kind, created_at, created_unix, label, checksum, payload, bytes)
            SELECT ?, ?, ?, ?, ?, ?, ?, ? FROM lh_store WHERE kind = ? AND payload = ?`).bind(...fields, kind, expectedPayload);
    const prune = db.prepare(`DELETE FROM lh_history WHERE id IN (
        SELECT id FROM lh_history WHERE kind = ? ORDER BY created_unix DESC, id DESC LIMIT -1 OFFSET 40
    ) AND EXISTS (SELECT 1 FROM lh_history WHERE id = ?)`).bind(kind, id);
    return { id, insert, prune };
}

export async function insertSnapshot(db: D1Database, kind: string, payload: unknown, label: string): Promise<string> {
    await ensureSchema(db);
    const { id, insert, prune } = await prepareSnapshot(db, kind, payload, label);
    await db.batch([insert, prune]);
    return id;
}

export async function updateKind<T>(
    db: D1Database,
    kind: string,
    fallback: T,
    mutator: (prev: T) => T | Promise<T>,
    snapshot = false,
    snapshotLabel = '内容修改前'
): Promise<T> {
    await ensureSchema(db);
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
        // A competing write can cause the mutator to run again with the committed value.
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
            if (snapshot && !['limits', 'stats', 'operation_logs', '_secret'].includes(kind)) {
                const { insert, prune } = await prepareSnapshot(db, kind, prev, snapshotLabel, row.payload);
                [, result] = await db.batch([insert, write, prune]);
            } else {
                result = await write.run();
            }
        }
        if ((result.meta.changes ?? 0) > 0) return next;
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

export async function getHistoryEntry(db: D1Database, id: string): Promise<{
    id: string;
    kind: SnapshotKind;
    created_at: string;
    created_unix: number;
    label: string;
    checksum: string;
    bytes: number;
    data: unknown;
} | null> {
    if (!/^\d{14}_(?:posts|photos|content|wall|music|carousel|favorability)_[a-f0-9]{12}$/.test(id)) {
        return null;
    }
    await ensureSchema(db);
    const row = await db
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
    return {
        id: row.id,
        kind: row.kind,
        created_at: row.created_at,
        created_unix: row.created_unix,
        label: row.label,
        checksum: row.checksum,
        bytes: row.bytes,
        data: JSON.parse(row.payload),
    };
}

export async function createCheckpoint(db: D1Database, label = '手动保存检查点'): Promise<string[]> {
    const kinds: SnapshotKind[] = ['posts', 'photos', 'content', 'carousel', 'favorability'];
    const created: string[] = [];
    for (const k of kinds) {
        if (!ALLOWED_SNAPSHOT_KINDS.includes(k)) continue;
        const current = await readKind<unknown>(db, k, k === 'content' || k === 'carousel' ? {} : []);
        const encoded = JSON.stringify(current);
        const checksum = await sha256Hex(encoded);
        const latest = await db
            .prepare('SELECT checksum FROM lh_history WHERE kind = ? ORDER BY created_unix DESC LIMIT 1')
            .bind(k)
            .first<{ checksum: string }>();
        if (latest && latest.checksum === checksum) continue;
        const id = await insertSnapshot(db, k, current, label);
        created.push(id);
    }
    return created;
}

const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const BACKUP_FILENAME = /^backup_\d{8}_\d{6}_[a-f0-9]{8}\.json$/;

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

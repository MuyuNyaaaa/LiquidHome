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

export async function writeKind(db: D1Database, kind: string, value: unknown): Promise<void> {
    await ensureSchema(db);
    const encoded = JSON.stringify(value);
    const now = new Date().toISOString();
    await db
        .prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(kind) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
        .bind(kind, encoded, now)
        .run();
}

export async function insertSnapshot(
    db: D1Database,
    kind: string,
    payloadObj: unknown,
    label: string
): Promise<string> {
    await ensureSchema(db);
    const id = `${compactUtcStamp()}_${kind}_${randomHex(6)}`;
    const createdAt = new Date().toISOString();
    const createdUnix = Date.now() / 1000;
    const encoded = JSON.stringify(payloadObj);
    const checksum = await sha256Hex(encoded);
    const cleanLabel = limitStr(label || '内容修改前', 80);

    await db
        .prepare('INSERT INTO lh_history (id, kind, created_at, created_unix, label, checksum, payload, bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, kind, createdAt, createdUnix, cleanLabel, checksum, encoded, encoded.length)
        .run();

    // 保留每种 kind 最近 40 份快照
    const overflow = await db
        .prepare('SELECT id FROM lh_history WHERE kind = ? ORDER BY created_unix DESC LIMIT -1 OFFSET 40')
        .bind(kind)
        .all<{ id: string }>();
    if (overflow.results && overflow.results.length > 0) {
        const stmts = overflow.results.map((r) => db.prepare('DELETE FROM lh_history WHERE id = ?').bind(r.id));
        await db.batch(stmts);
    }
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
    const row = await db.prepare('SELECT payload FROM lh_store WHERE kind = ?').bind(kind).first<{ payload: string }>();
    const existed = Boolean(row && typeof row.payload === 'string');
    let prev: T = fallback;
    if (existed && row) {
        try {
            prev = JSON.parse(row.payload) as T;
        } catch {
            prev = fallback;
        }
    }
    const prevJson = existed ? JSON.stringify(prev) : '';
    const next = await mutator(structuredClone(prev));
    const nextJson = JSON.stringify(next);

    if (!existed || nextJson !== prevJson) {
        if (snapshot && existed && !['limits', 'stats', 'operation_logs', '_secret'].includes(kind)) {
            await insertSnapshot(db, kind, prev, snapshotLabel);
        }
        await db
            .prepare('INSERT INTO lh_store (kind, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(kind) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
            .bind(kind, nextJson, new Date().toISOString())
            .run();
    }
    return next;
}

export async function getAppSecret(env: Env): Promise<string> {
    const fromEnv = (env.APP_SECRET || '').trim();
    if (fromEnv.length >= 32) return fromEnv;
    const stored = await readKind<{ secret?: string }>(env.DB, '_secret', {});
    if (stored.secret && stored.secret.length >= 32) return stored.secret;
    const fresh = randomHex(32);
    await writeKind(env.DB, '_secret', { secret: fresh, created_at: new Date().toISOString() });
    return fresh;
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
    const composite = `${action}:${key}`;
    const now = Math.floor(Date.now() / 1000);
    let allowed = true;
    await updateKind<Record<string, { count: number; expires: number }>>(
        db,
        'limits',
        {},
        (limits) => {
            const next: Record<string, { count: number; expires: number }> = {};
            for (const [k, v] of Object.entries(limits)) {
                if (v && typeof v.expires === 'number' && v.expires > now) {
                    next[k] = v;
                }
            }
            const cur = next[composite];
            if (!cur) {
                next[composite] = { count: 1, expires: now + windowSec };
                allowed = true;
            } else if (cur.count >= limit) {
                allowed = false;
            } else {
                next[composite] = { count: cur.count + 1, expires: cur.expires };
                allowed = true;
            }
            return next;
        },
        false
    );
    return allowed;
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

export async function exportFullBackup(db: D1Database, note = '后台手动备份'): Promise<{
    filename: string;
    created_at: string;
    size: number;
}> {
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
    const payload = JSON.stringify(bundle);
    const stamp = compactUtcStamp();
    const filename = `backup_${stamp.slice(0, 8)}_${stamp.slice(8, 14)}_${randomHex(4)}.json`;
    await db
        .prepare('INSERT INTO lh_backups (filename, created_at, size, payload) VALUES (?, ?, ?, ?)')
        .bind(filename, createdAt, payload.length, payload)
        .run();

    // 保留最近 20 份整站备份
    const overflow = await db
        .prepare('SELECT filename FROM lh_backups ORDER BY filename DESC LIMIT -1 OFFSET 20')
        .all<{ filename: string }>();
    if (overflow.results && overflow.results.length > 0) {
        await db.batch(overflow.results.map((r) => db.prepare('DELETE FROM lh_backups WHERE filename = ?').bind(r.filename)));
    }
    return { filename, created_at: createdAt, size: payload.length };
}

export async function listBackups(db: D1Database): Promise<Array<{ filename: string; size: number; created_at: string }>> {
    await ensureSchema(db);
    const res = await db
        .prepare('SELECT filename, size, created_at FROM lh_backups ORDER BY filename DESC')
        .all<{ filename: string; size: number; created_at: string }>();
    return res.results || [];
}

export async function getBackupPayload(db: D1Database, filename: string): Promise<string | null> {
    if (!/^backup_\d{8}_\d{6}_[a-f0-9]{8}\.json$/.test(filename)) return null;
    await ensureSchema(db);
    const row = await db.prepare('SELECT payload FROM lh_backups WHERE filename = ?').bind(filename).first<{ payload: string }>();
    return row?.payload ?? null;
}

export async function deleteBackup(db: D1Database, filename: string): Promise<boolean> {
    if (!/^backup_\d{8}_\d{6}_[a-f0-9]{8}\.json$/.test(filename)) return false;
    await ensureSchema(db);
    const res = await db.prepare('DELETE FROM lh_backups WHERE filename = ?').bind(filename).run();
    return (res.meta?.changes ?? 0) > 0;
}

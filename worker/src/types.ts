export interface Env {
    DB: D1Database;
    MEDIA: R2Bucket;
    ASSETS: Fetcher;
    APP_TIMEZONE?: string;
    APP_SECRET?: string;
    INSTALL_TOKEN?: string;
    ADMIN_USERNAME?: string;
    ADMIN_PASSWORD?: string;
    VRC_INGEST_SECRET?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM_EMAIL?: string;
    RESEND_FROM_NAME?: string;
    ALLOW_PRIVATE_NETEASE_ENDPOINT?: string;
    GITHUB_REPO?: string;
    GITHUB_UPDATE_TOKEN?: string;
    GITHUB_DEPLOY_WORKFLOW?: string;
}

export const LH_APP_VERSION = '1.5.3';

export const ALLOWED_SNAPSHOT_KINDS = [
    'posts',
    'photos',
    'content',
    'wall',
    'music',
    'carousel',
    'favorability',
    'messages',
    'guest_messages',
] as const;

export type SnapshotKind = (typeof ALLOWED_SNAPSHOT_KINDS)[number];

export const BACKUP_KINDS = [
    'content',
    'posts',
    'photos',
    'wall',
    'guest_messages',
    'messages',
    'favorability',
    'music',
    'carousel',
    'stats',
] as const;

export interface AdminConfig {
    username: string;
    password_hash: string;
    session_version: string;
    smtp?: {
        enabled?: boolean;
        provider?: string;
        host?: string;
        port?: number;
        encryption?: string;
        username?: string;
        password?: string;
        from_name?: string;
        from_email?: string;
    };
    vrc_ingest_secret?: string;
}

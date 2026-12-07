import { AdminConfig, Env } from './types';
import { limitStr } from './security';

export interface MailConfig {
    enabled: boolean;
    provider: 'resend';
    apiKey: string;
    hasPassword: boolean;
    fromName: string;
    fromEmail: string;
}

export function getMailConfig(env: Env, admin: AdminConfig | null): MailConfig {
    const s = admin?.smtp || {};
    const envKey = String(env.RESEND_API_KEY || '').trim();
    const storedKey = String(s.password || '').trim();
    const apiKey = storedKey || envKey;
    const fromEmail = limitStr(s.from_email || env.RESEND_FROM_EMAIL || '', 120);
    const fromName = limitStr(s.from_name || env.RESEND_FROM_NAME || 'LiquidHome', 80) || 'LiquidHome';
    const enabled = Boolean(s.enabled) || (Boolean(envKey) && Boolean(fromEmail) && s.enabled !== false);
    return {
        enabled,
        provider: 'resend',
        apiKey,
        hasPassword: apiKey.length > 0,
        fromName,
        fromEmail,
    };
}

export function isMailReady(cfg: MailConfig): boolean {
    return cfg.enabled && cfg.apiKey.length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.fromEmail);
}

export async function sendMail(
    cfg: MailConfig,
    to: string,
    subject: string,
    textBody: string
): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!cfg.enabled) {
        return { ok: false, error: '邮件通知功能尚未启用。' };
    }
    if (!cfg.apiKey) {
        return { ok: false, error: '尚未配置 Resend API Key。' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.fromEmail)) {
        return { ok: false, error: '发件人邮箱格式无效（Resend 需填已验证域名下的发件地址）。' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return { ok: false, error: '收件人邮箱格式无效。' };
    }

    const from = `${cfg.fromName.replace(/[<>"]/g, '')} <${cfg.fromEmail}>`;
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${cfg.apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            from,
            to: [to],
            subject: limitStr(subject, 180),
            text: limitStr(textBody, 10000),
        }),
    });

    if (!res.ok) {
        const msg = await res.text().catch(() => '');
        return { ok: false, error: `Resend API 错误 (${res.status})：${limitStr(msg, 200)}` };
    }
    return { ok: true };
}

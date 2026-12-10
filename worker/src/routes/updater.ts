import { AdminConfig, Env, LH_APP_VERSION } from '../types';
import { getClientIpAddress, requireAdmin, requireAdminWrite, verifyPassword } from '../auth';
import { checkRateLimit, logOperation, readKind } from '../db';
import { BodyReadError, jsonResponse, limitStr, readJsonBody } from '../security';

const UPSTREAM_OWNER = 'XiGuaOhh';
const UPSTREAM_REPO = 'LiquidHome';
const UPSTREAM_SLUG = `${UPSTREAM_OWNER}/${UPSTREAM_REPO}`;
const GITHUB_API_BASE = 'https://api.github.com';
const REPO_SLUG_RE = /^[a-zA-Z0-9_.-]{1,60}\/[a-zA-Z0-9_.-]{1,100}$/;
const WORKFLOW_FILE_RE = /^[a-zA-Z0-9_.-]{1,80}\.ya?ml$/;

interface ParsedSemver {
    major: number;
    minor: number;
    patch: number;
    valid: boolean;
}

function parseSemver(raw: string): ParsedSemver {
    const clean = String(raw || '').trim().replace(/^v/i, '').split(/[-+]/, 1)[0];
    const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(clean);
    if (!m) {
        return { major: 0, minor: 0, patch: 0, valid: false };
    }
    return {
        major: Number.parseInt(m[1], 10) || 0,
        minor: Number.parseInt(m[2], 10) || 0,
        patch: Number.parseInt(m[3] || '0', 10) || 0,
        valid: true,
    };
}

function compareVersions(a: string, b: string): number {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa.valid || !pb.valid) {
        return 0;
    }
    if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
    if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
    if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
    return 0;
}

function normalizeConfiguredRepo(raw: unknown): { slug: string; valid: boolean } {
    const s = String(raw ?? '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    if (!s) return { slug: '', valid: false };
    if (s.includes('..') || !REPO_SLUG_RE.test(s)) return { slug: s, valid: false };
    return { slug: s, valid: true };
}

function normalizeWorkflowFile(raw: unknown): string {
    const s = String(raw ?? '').trim();
    if (s && WORKFLOW_FILE_RE.test(s) && !s.includes('..')) {
        return s;
    }
    return 'deploy-cloudflare.yml';
}

function buildGithubHeaders(token?: string): Record<string, string> {
    const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': `LiquidHome-Updater/${LH_APP_VERSION}`,
        'X-GitHub-Api-Version': '2022-11-28',
    };
    const t = String(token || '').trim();
    if (t) {
        headers.Authorization = `Bearer ${t}`;
    }
    return headers;
}

async function fetchGithubJson(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: any; message: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        let data: any = null;
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json') || ct.includes('github')) {
            data = await res.json().catch(() => null);
        } else {
            const text = await res.text().catch(() => '');
            if (text) {
                try {
                    data = JSON.parse(text);
                } catch {
                    data = { raw: text.slice(0, 300) };
                }
            }
        }
        const message = typeof data?.message === 'string' ? data.message : `HTTP ${res.status}`;
        return { ok: res.ok, status: res.status, data, message };
    } finally {
        clearTimeout(timer);
    }
}

async function checkRemoteFallbackWithoutApi(): Promise<Record<string, unknown> | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const relPageRes = await fetch(`https://github.com/${UPSTREAM_SLUG}/releases/latest`, {
            redirect: 'manual',
            headers: { 'User-Agent': `LiquidHome-Updater/${LH_APP_VERSION}` },
            signal: controller.signal,
        }).catch(() => null);

        if (relPageRes && relPageRes.status >= 300 && relPageRes.status < 400) {
            const loc = relPageRes.headers.get('location') || '';
            const m = /\/releases\/tag\/([^/?#]+)/i.exec(loc);
            if (m && m[1]) {
                const tagName = decodeURIComponent(m[1]);
                const latestVersion = tagName.replace(/^v/i, '');
                return {
                    source: 'release',
                    upstream_repo: UPSTREAM_SLUG,
                    current_version: LH_APP_VERSION,
                    latest_version: latestVersion,
                    tag_name: tagName,
                    release_name: `${tagName}（免 API 限额检测）`,
                    release_notes: '已通过 GitHub Releases 页面跳转获取最新正式版。由于 Cloudflare 公共出口 IP 匿名调用 GitHub API 触发限额，详细更新日志与下载附件摘要暂不可见；配置 GITHUB_UPDATE_TOKEN 后可完整读取。',
                    published_at: '',
                    html_url: `https://github.com/${UPSTREAM_SLUG}/releases/tag/${encodeURIComponent(tagName)}`,
                    zip_asset_name: '',
                    zip_asset_size: 0,
                    has_checksum: false,
                    has_update: compareVersions(latestVersion, LH_APP_VERSION) > 0,
                };
            }
        }

        const rawPkgRes = await fetch(`https://raw.githubusercontent.com/${UPSTREAM_SLUG}/main/package.json`, {
            headers: { 'User-Agent': `LiquidHome-Updater/${LH_APP_VERSION}` },
            signal: controller.signal,
        }).catch(() => null);
        if (rawPkgRes && rawPkgRes.ok) {
            const pkg = await rawPkgRes.json().catch(() => null) as { version?: unknown } | null;
            const ver = typeof pkg?.version === 'string' ? pkg.version.trim().replace(/^v/i, '') : '';
            if (ver) {
                return {
                    source: 'release',
                    upstream_repo: UPSTREAM_SLUG,
                    current_version: LH_APP_VERSION,
                    latest_version: ver,
                    tag_name: `v${ver}`,
                    release_name: `main 分支源码版本 v${ver}（免 API 限额检测）`,
                    release_notes: '已通过 raw.githubusercontent.com 检测上游 main 分支版本号。配置 GITHUB_UPDATE_TOKEN 后可读取完整 Release 与最新 Commit 详情。',
                    published_at: '',
                    html_url: `https://github.com/${UPSTREAM_SLUG}`,
                    zip_asset_name: '',
                    zip_asset_size: 0,
                    has_checksum: false,
                    has_update: compareVersions(ver, LH_APP_VERSION) > 0,
                };
            }
        }
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function checkRemoteUpstream(token?: string): Promise<Record<string, unknown>> {
    const headers = buildGithubHeaders(token);
    const relRes = await fetchGithubJson(`${GITHUB_API_BASE}/repos/${UPSTREAM_SLUG}/releases/latest`, { headers });

    if (relRes.ok && relRes.data && typeof relRes.data.tag_name === 'string') {
        const rel = relRes.data;
        const latestVersion = String(rel.tag_name).replace(/^v/i, '');
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const zipAsset = assets.find((a: any) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.zip') && !a.name.startsWith('.'));
        const shaAsset = assets.find((a: any) => a?.name === 'SHA256SUMS.txt');

        return {
            source: 'release',
            upstream_repo: UPSTREAM_SLUG,
            current_version: LH_APP_VERSION,
            latest_version: latestVersion,
            tag_name: rel.tag_name,
            release_name: String(rel.name || rel.tag_name),
            release_notes: limitStr(rel.body || '', 2500),
            published_at: String(rel.published_at || ''),
            html_url: String(rel.html_url || `https://github.com/${UPSTREAM_SLUG}/releases`),
            zip_asset_name: zipAsset ? String(zipAsset.name) : '',
            zip_asset_size: zipAsset ? Number(zipAsset.size || 0) : 0,
            has_checksum: Boolean(shaAsset),
            has_update: compareVersions(latestVersion, LH_APP_VERSION) > 0,
        };
    }

    // 上游尚未发布正式 Release 时，回退查询 main 分支最新提交
    if (relRes.status === 404) {
        const commitRes = await fetchGithubJson(`${GITHUB_API_BASE}/repos/${UPSTREAM_SLUG}/commits/main`, { headers });
        if (commitRes.ok && commitRes.data?.sha) {
            const c = commitRes.data;
            const sha = String(c.sha || '');
            return {
                source: 'main-branch',
                upstream_repo: UPSTREAM_SLUG,
                current_version: LH_APP_VERSION,
                latest_version: null,
                tag_name: '',
                release_name: 'main 分支最新开发提交（暂无正式 Release）',
                release_notes: limitStr(c.commit?.message || '', 800),
                published_at: String(c.commit?.committer?.date || c.commit?.author?.date || ''),
                html_url: String(c.html_url || `https://github.com/${UPSTREAM_SLUG}`),
                commit_sha: sha,
                commit_short: sha.slice(0, 7),
                has_checksum: false,
                has_update: false,
            };
        }
    }

    if (relRes.status === 403 || relRes.status === 429) {
        const fallback = await checkRemoteFallbackWithoutApi();
        if (fallback) {
            return fallback;
        }
        throw new Error('GitHub API 请求达到限额，请稍后再试或配置 GITHUB_UPDATE_TOKEN。');
    }
    throw new Error(`检查上游更新失败：${relRes.message}`);
}

export async function handleUpdater(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const action = (url.searchParams.get('action') || '').trim();
    const method = req.method.toUpperCase();

    const repoInfo = normalizeConfiguredRepo(env.GITHUB_REPO);
    const token = String(env.GITHUB_UPDATE_TOKEN || '').trim();
    const deployWorkflow = normalizeWorkflowFile(env.GITHUB_DEPLOY_WORKFLOW);

    if (action === 'status') {
        if (method !== 'GET') return jsonResponse({ success: false, message: 'Method not allowed.' }, 405);
        const auth = await requireAdmin(req, env);
        if (!auth.ok) return auth.response;
        return jsonResponse({
            success: true,
            data: {
                runtime: 'cloudflare',
                current_version: LH_APP_VERSION,
                upstream_repo: UPSTREAM_SLUG,
                github_repo: repoInfo.slug,
                github_repo_valid: repoInfo.valid,
                has_github_token: Boolean(token),
                deploy_workflow: deployWorkflow,
                cf_one_click_ready: Boolean(repoInfo.slug && repoInfo.valid && token),
                web_updater_enabled: false,
                writable_ok: false,
                zip_extension_ok: false,
                can_rollback: false,
                backups: [],
            },
        });
    }

    if (action === 'check') {
        if (method !== 'GET') return jsonResponse({ success: false, message: 'Method not allowed.' }, 405);
        const auth = await requireAdmin(req, env);
        if (!auth.ok) return auth.response;
        try {
            const info = await checkRemoteUpstream(token || undefined);
            return jsonResponse({ success: true, data: info });
        } catch (err) {
            return jsonResponse({ success: false, message: (err as Error).message || '检查更新失败。' }, 502);
        }
    }

    if (action === 'deploy_status') {
        if (method !== 'GET') return jsonResponse({ success: false, message: 'Method not allowed.' }, 405);
        const auth = await requireAdmin(req, env);
        if (!auth.ok) return auth.response;
        if (!repoInfo.slug || !repoInfo.valid || !token) {
            return jsonResponse({
                success: true,
                data: { configured: false, runs: [] },
            });
        }
        try {
            const runsUrl = `${GITHUB_API_BASE}/repos/${repoInfo.slug}/actions/workflows/${encodeURIComponent(deployWorkflow)}/runs?per_page=5`;
            const res = await fetchGithubJson(runsUrl, { headers: buildGithubHeaders(token) });
            if (!res.ok) {
                return jsonResponse({
                    success: false,
                    message: `获取部署工作流状态失败：${res.message}`,
                }, 502);
            }
            const runs = Array.isArray(res.data?.workflow_runs)
                ? res.data.workflow_runs.map((r: any) => ({
                    id: r.id,
                    status: String(r.status || ''),
                    conclusion: r.conclusion ? String(r.conclusion) : '',
                    event: String(r.event || ''),
                    head_sha: String(r.head_sha || '').slice(0, 7),
                    created_at: String(r.created_at || ''),
                    updated_at: String(r.updated_at || ''),
                    html_url: String(r.html_url || ''),
                }))
                : [];
            return jsonResponse({
                success: true,
                data: {
                    configured: true,
                    github_repo: repoInfo.slug,
                    deploy_workflow: deployWorkflow,
                    actions_url: `https://github.com/${repoInfo.slug}/actions`,
                    runs,
                },
            });
        } catch (err) {
            return jsonResponse({ success: false, message: (err as Error).message || '查询部署状态失败。' }, 502);
        }
    }

    if (action === 'trigger_cf_update') {
        if (method !== 'POST') return jsonResponse({ success: false, message: 'Method not allowed.' }, 405);
        let body: Record<string, unknown> = {};
        try {
            body = await readJsonBody(req, 16 * 1024);
        } catch (err) {
            const status = err instanceof BodyReadError ? err.status : 400;
            return jsonResponse({ success: false, message: (err as Error).message }, status);
        }

        const auth = await requireAdminWrite(req, env, String(body.csrf_token || ''));
        if (!auth.ok) return auth.response;

        const ip = getClientIpAddress(req);
        const allowed = await checkRateLimit(env.DB, 'cf_updater', auth.session.username, 5, 300);
        if (!allowed) {
            return jsonResponse({ success: false, message: '触发更新过于频繁，请 5 分钟后再试。' }, 429);
        }

        const currentPassword = String(body.current_password || '');
        if (!currentPassword) {
            return jsonResponse({ success: false, message: '请输入当前管理员密码进行身份确认。' }, 401);
        }
        const admin = await readKind<AdminConfig | null>(env.DB, 'admin', null);
        if (!admin || !(await verifyPassword(currentPassword, admin.password_hash))) {
            await logOperation(env, ip, auth.session.username, 'cf_update', '触发 Cloudflare 云端更新失败：管理员密码错误', 'failed');
            return jsonResponse({ success: false, message: '当前管理员密码错误。' }, 401);
        }

        if (!repoInfo.slug || !repoInfo.valid || !token) {
            return jsonResponse({
                success: false,
                message: '尚未配置 GITHUB_REPO 或 GITHUB_UPDATE_TOKEN，无法在后台一键同步触发更新。请参考《Cloudflare 部署指南》配置环境变量，或直接在 GitHub 仓库点击 Sync fork。',
            }, 422);
        }

        const headers = {
            ...buildGithubHeaders(token),
            'Content-Type': 'application/json',
        };

        let mergeStatus = 'skipped_same_repo';
        let mergeMessage = '当前配置为上游主仓库，已跳过 Fork 同步步骤。';
        let dispatchPayload: Record<string, unknown> = { ref: 'main' };

        if (repoInfo.slug.toLowerCase() !== UPSTREAM_SLUG.toLowerCase()) {
            const repoMeta = await fetchGithubJson(`${GITHUB_API_BASE}/repos/${repoInfo.slug}`, {
                headers: buildGithubHeaders(token),
            });
            if (!repoMeta.ok) {
                await logOperation(env, ip, auth.session.username, 'cf_update', `读取仓库信息失败(${repoMeta.status})：${repoMeta.message}`, 'failed');
                return jsonResponse({
                    success: false,
                    message: repoMeta.status === 404
                        ? `未找到 GitHub 仓库 ${repoInfo.slug}，请检查 GITHUB_REPO 拼写或 Token 仓库授权范围。`
                        : `读取仓库 ${repoInfo.slug} 信息失败（HTTP ${repoMeta.status}）：${repoMeta.message}`,
                }, 502);
            }

            if (Boolean(repoMeta.data?.fork)) {
                const mergeRes = await fetchGithubJson(`${GITHUB_API_BASE}/repos/${repoInfo.slug}/merge-upstream`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ branch: 'main' }),
                });
                if (mergeRes.ok) {
                    mergeStatus = String(mergeRes.data?.merge_type || 'merged');
                    mergeMessage = String(mergeRes.data?.message || '已将上游 main 分支同步到你的 Fork 仓库。');
                } else if (mergeRes.status === 409) {
                    await logOperation(env, ip, auth.session.username, 'cf_update', `合并上游发生冲突：${repoInfo.slug}`, 'failed');
                    return jsonResponse({
                        success: false,
                        message: '你的 Fork 仓库存在与上游冲突的修改，无法自动快进合并，请前往 GitHub 仓库页面手动解决后点 Sync fork。',
                    }, 409);
                } else {
                    await logOperation(env, ip, auth.session.username, 'cf_update', `merge-upstream 失败(${mergeRes.status})：${mergeRes.message}`, 'failed');
                    return jsonResponse({
                        success: false,
                        message: `同步上游 Fork 失败（HTTP ${mergeRes.status}）：${mergeRes.message}`,
                    }, 502);
                }
            } else {
                // Deploy to Cloudflare 按钮生成的独立仓库副本（非 GitHub Fork），通过工作流输入参数在 Runner 内快进同步上游
                mergeStatus = 'standalone_sync_requested';
                mergeMessage = '检测到独立仓库副本，已请求部署工作流自动拉取上游最新 main 提交并重部署。';
                dispatchPayload = { ref: 'main', inputs: { sync_upstream: true } };
            }
        }

        const dispatchUrl = `${GITHUB_API_BASE}/repos/${repoInfo.slug}/actions/workflows/${encodeURIComponent(deployWorkflow)}/dispatches`;
        let dispRes = await fetchGithubJson(dispatchUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(dispatchPayload),
        });

        // 兼容旧版未定义 sync_upstream 输入参数的工作流
        if (!dispRes.ok && dispRes.status === 422 && dispatchPayload.inputs) {
            dispRes = await fetchGithubJson(dispatchUrl, {
                method: 'POST',
                headers,
                body: JSON.stringify({ ref: 'main' }),
            });
            if (dispRes.ok || dispRes.status === 204) {
                mergeStatus = 'standalone_redeploy_only';
                mergeMessage = '检测到独立仓库的工作流仍为旧版，本次仅触发重新部署；请同步最新 .github/workflows/deploy-cloudflare.yml 以开启全自动拉取上游更新。';
            }
        }

        if (!dispRes.ok && dispRes.status !== 204) {
            let hint = `触发部署工作流失败（HTTP ${dispRes.status}）：${dispRes.message}`;
            if (dispRes.status === 404) {
                hint = `仓库 ${repoInfo.slug} 中未找到工作流 ${deployWorkflow}，请确认已将最新版 .github/workflows/${deployWorkflow} 同步到你的仓库并开启 Actions。`;
            } else if (dispRes.status === 403 || dispRes.status === 401) {
                hint = 'GITHUB_UPDATE_TOKEN 无效或权限不足，请确认已授予 Actions (Write) 与 Contents (Write) 权限。';
            }
            await logOperation(env, ip, auth.session.username, 'cf_update', hint, 'failed');
            return jsonResponse({ success: false, message: hint }, 502);
        }

        const successMsg = mergeStatus === 'standalone_redeploy_only'
            ? mergeMessage
            : (mergeStatus === 'standalone_sync_requested'
                ? '已触发独立仓库副本的上游同步与 Cloudflare 自动部署工作流，通常 1–2 分钟内完成生效。'
                : '已触发 GitHub 同步与 Cloudflare 自动构建部署，通常 1–2 分钟内完成生效。');

        await logOperation(env, ip, auth.session.username, 'cf_update', `已同步 ${repoInfo.slug} (${mergeStatus}) 并触发工作流 ${deployWorkflow}`, 'ok');
        return jsonResponse({
            success: true,
            message: successMsg,
            data: {
                github_repo: repoInfo.slug,
                deploy_workflow: deployWorkflow,
                merge_status: mergeStatus,
                merge_message: mergeMessage,
                actions_url: `https://github.com/${repoInfo.slug}/actions`,
            },
        });
    }

    return jsonResponse({ success: false, message: '不支持的更新器操作。' }, 400);
}

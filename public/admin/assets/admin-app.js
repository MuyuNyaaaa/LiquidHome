(function () {
    'use strict';

    const csrfMeta = document.querySelector('meta[name="csrf-token"]');
    const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') || '' : '';

    const state = {
        content: null,
        posts: [],
        albums: [],
        carousel: null,
        wall: [],
        messages: [],
        guest: [],
        favorability: [],
        tracks: [],
        netease: null,
        history: [],
        backups: [],
        logs: [],
        bgFile: null,
        qrTimer: null,
    };

    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[ch]));
    }

    function toast(message, isErr = false) {
        const wrap = $('#lhToastWrap');
        if (!wrap) return;
        const el = document.createElement('div');
        el.className = 'lh-toast' + (isErr ? ' is-err' : '');
        el.textContent = message;
        wrap.appendChild(el);
        setTimeout(() => { el.remove(); }, 3200);
    }

    async function request(url, options = {}) {
        const opts = Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options);
        const headers = Object.assign({}, opts.headers || {});
        if (opts.method && opts.method.toUpperCase() !== 'GET') {
            headers['X-CSRF-Token'] = csrfToken;
        }
        if (opts.json !== undefined) {
            headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(opts.json);
            delete opts.json;
        }
        opts.headers = headers;

        const res = await fetch(url, opts);
        let data;
        try {
            data = await res.json();
        } catch (e) {
            throw new Error('服务器响应格式无效（HTTP ' + res.status + '）');
        }
        if (!res.ok || !data || data.success === false) {
            throw new Error((data && data.message) || ('请求失败（HTTP ' + res.status + '）'));
        }
        return data;
    }

    function openModal(title, htmlContent) {
        $('#lhModalTitle').textContent = title;
        const body = $('#lhModalBody');
        body.innerHTML = htmlContent;
        $('#lhModalBackdrop').hidden = false;
        return body;
    }

    function closeModal() {
        $('#lhModalBackdrop').hidden = true;
        $('#lhModalBody').innerHTML = '';
    }

    function mediaPreviewUrl(relOrAbs) {
        const s = String(relOrAbs || '').trim();
        if (!s) return '';
        if (/^https?:\/\//i.test(s)) return s;
        return '../' + s.replace(/^\/+/, '');
    }

    // ---------- 主题切换与导航 ----------
    function initChrome() {
        $('#schemeBtn').addEventListener('click', () => {
            const root = document.documentElement;
            const next = root.getAttribute('data-g-scheme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-g-scheme', next);
            try { localStorage.setItem('gScheme', next); } catch (e) {}
        });

        const sidebar = $('#lhSidebar');
        $('#mobileMenuBtn').addEventListener('click', () => {
            sidebar.classList.toggle('is-open');
        });

        const titles = {
            overview: '概览与统计',
            site: '站点与外观',
            posts: '帖子管理',
            photos: '照片墙管理',
            interactions: '互动与好感度',
            media: '音乐与状态联动',
            smtp: '邮件通知',
            security: '数据与安全',
        };

        $('#lhNav').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-section]');
            if (!btn) return;
            const sec = btn.getAttribute('data-section');
            $$('.lh-nav-item').forEach((n) => n.classList.toggle('is-active', n === btn));
            $$('[data-pane]').forEach((p) => { p.hidden = p.getAttribute('data-pane') !== sec; });
            $('#topbarTitle').textContent = titles[sec] || '管理控制台';
            sidebar.classList.remove('is-open');
            loadSection(sec);
        });

        $$('[data-subtabs]').forEach((bar) => {
            bar.addEventListener('click', (e) => {
                const tab = e.target.closest('[data-subtab]');
                if (!tab) return;
                const target = tab.getAttribute('data-subtab');
                const section = bar.closest('.lh-section');
                $$('[data-subtab]', bar).forEach((t) => t.classList.toggle('is-active', t === tab));
                $$('[data-subpane]', section).forEach((p) => {
                    p.hidden = p.getAttribute('data-subpane') !== target;
                });
            });
        });

        $('#lhModalClose').addEventListener('click', closeModal);
        $('#lhModalBackdrop').addEventListener('click', (e) => {
            if (e.target === $('#lhModalBackdrop')) closeModal();
        });
    }

    async function loadSection(sec) {
        try {
            if (sec === 'overview') await loadOverview();
            else if (sec === 'site') await loadSiteAndCarousel();
            else if (sec === 'posts') await loadPosts();
            else if (sec === 'photos') await loadPhotos();
            else if (sec === 'interactions') await loadInteractions();
            else if (sec === 'media') await loadMediaAndStatus();
            else if (sec === 'smtp') await loadSmtp();
            else if (sec === 'security') await loadSecurity();
        } catch (err) {
            toast(err.message, true);
        }
    }

    // ---------- 1. 概览 ----------
    async function loadOverview() {
        const res = await request('api.php?action=get_overview');
        const d = res.data;
        $('#statToday').textContent = `${d.today_pv} / ${d.today_uv}`;
        $('#statTotal').textContent = `累计 PV ${d.total_pv} · UV ${d.total_uv}`;
        $('#statPosts').textContent = `${d.counts.posts} 篇`;
        $('#statAlbums').textContent = `相册 ${d.counts.albums} 组`;
        $('#statWall').textContent = String(d.counts.pending_wall);
        const unreadAll = d.counts.unread_msg + d.counts.unread_guest;
        $('#statUnread').textContent = `${d.counts.unread_msg} / ${d.counts.unread_guest}`;

        const badge = $('#badgeInteract');
        const totalTodo = d.counts.pending_wall + unreadAll;
        badge.textContent = String(totalTodo);
        badge.hidden = totalTodo <= 0;

        const series = d.series_14d || [];
        const maxPv = Math.max(1, ...series.map((s) => s.pv));
        const chart = $('#pvChart');
        if (!series.length) {
            chart.innerHTML = '<div class="lh-empty" style="width:100%;">暂无访客统计数据</div>';
        } else {
            chart.innerHTML = series.map((s) => {
                const pct = Math.max(6, Math.round((s.pv / maxPv) * 100));
                return `<div class="lh-chart-col" title="${esc(s.date)}：PV ${s.pv} / UV ${s.uv}">
                    <div class="lh-chart-bar" style="height:${pct}%"></div>
                    <span class="lh-chart-lbl">${esc(s.date.slice(5))}</span>
                </div>`;
            }).join('');
        }

        const env = d.env || {};
        const driverLabels = { mysql: 'MySQL / MariaDB', sqlite: 'SQLite 3', file: '本地隔离 JSON 文件' };
        const items = [
            ['PHP 版本', env.php_version || '--', true],
            ['存储引擎', driverLabels[env.storage_driver] || env.storage_driver || '本地文件', true],
            ['数据隔离 (storage/)', env.storage_isolated ? '已隔离于 Web 根外' : '警告：在 Web 根内', !!env.storage_isolated],
            ['storage/ 可写', env.storage_writable ? '正常' : '不可写', !!env.storage_writable],
            ['uploads/ 可写', env.uploads_writable ? '正常' : '不可写', !!env.uploads_writable],
            ['GD 缩略图扩展', env.gd_enabled ? (env.webp_enabled ? '支持 WebP' : '支持 PNG') : '未开启', !!env.gd_enabled],
            ['OpenSSL 扩展', env.openssl_enabled ? '正常' : '未开启', !!env.openssl_enabled],
            ['Mbstring / Fileinfo', (env.mbstring_enabled && env.fileinfo_enabled) ? '正常' : '部分缺失', !!(env.mbstring_enabled && env.fileinfo_enabled)],
            ['VRChat Bridge', d.vrc_secret_configured ? '已配置密钥' : '未配置密钥', true],
        ];
        $('#envChecks').innerHTML = items.map(([label, val, ok]) =>
            `<div class="lh-env-item"><span>${esc(label)}</span><span class="lh-badge ${ok ? 'lh-badge-ok' : 'lh-badge-warn'}">${esc(val)}</span></div>`
        ).join('');
    }

    // ---------- 2. 站点与外观 ----------
    async function loadSiteAndCarousel() {
        const [contentRes, carRes] = await Promise.all([
            request('api.php?action=get_admin_content'),
            request('home-carousel.php'),
        ]);
        const c = contentRes.data;
        state.content = c;
        state.carousel = carRes.data;

        $('#sbSiteName').textContent = c.site_name || 'LiquidHome';
        if (c.avatar) {
            const av = mediaPreviewUrl(c.avatar);
            $('#sbAvatar').src = av;
            $('#avatarPreview').src = av;
        }

        $('#cSiteName').value = c.site_name || '';
        $('#cTitlePrefix').value = c.title_prefix || '';
        $('#cTitle').value = c.title || '';
        $('#cSubtitlePrefix').value = c.subtitle_prefix || '';
        $('#cSubtitleName').value = c.subtitle_name || '';
        $('#cPixelText').value = c.pixel_text || '';
        $('#cIntro').value = c.intro || '';
        $('#cIcpText').value = c.icp_text || '';
        $('#cIcpUrl').value = c.icp_url || '';
        $('#cAnnounceEnabled').checked = !!(c.announcement && c.announcement.enabled);
        $('#cAnnounceText').value = (c.announcement && c.announcement.text) || '';
        $('#cAnnounceLink').value = (c.announcement && c.announcement.link) || '';
        $('#cPostsEnabled').checked = c.posts_enabled !== false;
        $('#cLinkConfirm').checked = c.project_link_confirm !== false;
        if ($('#cVrcPublic')) $('#cVrcPublic').checked = c.vrc_public !== false;
        if ($('#cFavPublic')) $('#cFavPublic').checked = c.favorability_enabled !== false;

        $('#cAccentColor').value = /^#[0-9a-f]{6}$/i.test(c.accent_color || '') ? c.accent_color : '#d92b55';
        $('#bgMode').value = c.bg_mode === 'image' ? 'image' : 'default';
        $('#bgImageUrl').value = c.bg_image || '';
        $('#bgBlur').value = c.bg_blur ?? 8;
        $('#bgBlurVal').textContent = $('#bgBlur').value;
        $('#bgOpacity').value = c.bg_opacity ?? 72;
        $('#bgOpacityVal').textContent = $('#bgOpacity').value;

        $('#ctQq').value = (c.contact && c.contact.qq) || '';
        $('#ctWechat').value = (c.contact && c.contact.wechat) || '';
        $('#ctEmail').value = (c.contact && c.contact.email) || '';
        $('#ctGithub').value = (c.contact && c.contact.github) || '';
        renderProjects(c.projects || []);

        const settings = carRes.data.settings;
        const catalog = carRes.data.catalog;
        $('#carEnabled').checked = !!settings.enabled;
        $('#carSource').value = settings.source === 'albums' ? 'albums' : 'all';
        $('#carInterval').value = settings.interval || 6;
        $('#carOrder').value = settings.order === 'random' ? 'random' : 'wall';
        $('#carAlbumPickWrap').hidden = $('#carSource').value !== 'albums';
        const picked = new Set(settings.album_ids || []);
        $('#carAlbumChecks').innerHTML = (catalog.albums || []).length
            ? catalog.albums.map((a) => `<label class="lh-switch"><input type="checkbox" class="car-album-cb" value="${esc(a.id)}" ${picked.has(a.id) ? 'checked' : ''}><span>${esc(a.title)} (${a.count})</span></label>`).join('')
            : '<span style="color:var(--g-text-2);font-size:13px;">请先在「照片墙管理」中添加相册</span>';
    }

    function renderProjects(list) {
        const wrap = $('#projectsList');
        if (!list.length) {
            wrap.innerHTML = '<div class="lh-empty">暂无友链卡片，点击右上角添加</div>';
            return;
        }
        wrap.innerHTML = list.map((p, i) => `
            <div class="lh-item" data-proj-idx="${i}">
                <div class="lh-item-body lh-grid-2">
                    <input class="lh-input proj-title" placeholder="名称" value="${esc(p.title)}">
                    <input class="lh-input proj-link" placeholder="https://..." value="${esc(p.link)}">
                    <input class="lh-input proj-desc" placeholder="简短描述" value="${esc(p.desc)}">
                    <input class="lh-input proj-icon" placeholder="图标标识 (github/bilibili/link...)" value="${esc(p.icon || 'link')}">
                </div>
                <button type="button" class="lh-btn lh-btn-sm lh-btn-danger proj-del">删除</button>
            </div>
        `).join('');
    }

    function bindSiteEvents() {
        $('#bgBlur').addEventListener('input', () => { $('#bgBlurVal').textContent = $('#bgBlur').value; });
        $('#bgOpacity').addEventListener('input', () => { $('#bgOpacityVal').textContent = $('#bgOpacity').value; });
        $('#carSource').addEventListener('change', () => {
            $('#carAlbumPickWrap').hidden = $('#carSource').value !== 'albums';
        });

        $('#saveSiteBaseBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=save_content', {
                    method: 'POST',
                    json: {
                        site_name: $('#cSiteName').value.trim(),
                        title_prefix: $('#cTitlePrefix').value.trim(),
                        title: $('#cTitle').value.trim(),
                        subtitle_prefix: $('#cSubtitlePrefix').value.trim(),
                        subtitle_name: $('#cSubtitleName').value.trim(),
                        pixel_text: $('#cPixelText').value.trim(),
                        intro: $('#cIntro').value,
                        icp_text: $('#cIcpText').value.trim(),
                        icp_url: $('#cIcpUrl').value.trim(),
                        posts_enabled: $('#cPostsEnabled').checked,
                        project_link_confirm: $('#cLinkConfirm').checked,
                        vrc_public: $('#cVrcPublic') ? $('#cVrcPublic').checked : true,
                        favorability_enabled: $('#cFavPublic') ? $('#cFavPublic').checked : true,
                        announcement: {
                            enabled: $('#cAnnounceEnabled').checked,
                            text: $('#cAnnounceText').value.trim(),
                            link: $('#cAnnounceLink').value.trim(),
                        },
                    },
                });
                toast('站点基础信息已保存');
                await loadSiteAndCarousel();
            } catch (e) { toast(e.message, true); }
        });

        $('#uploadAvatarBtn').addEventListener('click', () => $('#avatarFile').click());
        $('#avatarFile').addEventListener('change', async () => {
            const file = $('#avatarFile').files[0];
            if (!file) return;
            const fd = new FormData();
            fd.append('avatar', file);
            fd.append('csrf_token', csrfToken);
            try {
                const res = await request('api.php?action=upload_avatar', { method: 'POST', body: fd });
                const av = mediaPreviewUrl(res.data.avatar);
                $('#avatarPreview').src = av;
                $('#sbAvatar').src = av;
                toast('头像已更新');
            } catch (e) { toast(e.message, true); }
            $('#avatarFile').value = '';
        });

        $('#resetAvatarBtn').addEventListener('click', async () => {
            try {
                const res = await request('api.php?action=delete_avatar', { method: 'POST', json: {} });
                const av = mediaPreviewUrl(res.data.avatar);
                $('#avatarPreview').src = av;
                $('#sbAvatar').src = av;
                toast('已恢复默认头像');
            } catch (e) { toast(e.message, true); }
        });

        $('#pickBgFileBtn').addEventListener('click', () => $('#bgFile').click());
        $('#bgFile').addEventListener('change', () => {
            state.bgFile = $('#bgFile').files[0] || null;
            $('#bgFileName').textContent = state.bgFile ? state.bgFile.name : '';
            if (state.bgFile) $('#bgMode').value = 'image';
        });

        $('#saveBgBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=save_content', {
                    method: 'POST',
                    json: { accent_color: $('#cAccentColor').value },
                });
                const fd = new FormData();
                fd.append('csrf_token', csrfToken);
                fd.append('mode', $('#bgMode').value);
                fd.append('blur', $('#bgBlur').value);
                fd.append('opacity', $('#bgOpacity').value);
                if (state.bgFile) fd.append('image', state.bgFile);
                else fd.append('image_url', $('#bgImageUrl').value.trim());

                const res = await request('save-background.php', { method: 'POST', body: fd });
                state.bgFile = null;
                $('#bgFileName').textContent = '';
                $('#bgImageUrl').value = res.data.bg_image || '';
                toast('背景与主题色已保存');
            } catch (e) { toast(e.message, true); }
        });

        $('#resetBgBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=delete_bg', { method: 'POST', json: {} });
                $('#bgMode').value = 'default';
                $('#bgImageUrl').value = '';
                toast('已切回默认流动渐变背景');
            } catch (e) { toast(e.message, true); }
        });

        $('#addProjectBtn').addEventListener('click', () => {
            const current = collectProjects();
            current.push({ title: '', desc: '', icon: 'link', link: 'https://' });
            renderProjects(current);
        });
        $('#projectsList').addEventListener('click', (e) => {
            if (!e.target.classList.contains('proj-del')) return;
            e.target.closest('[data-proj-idx]').remove();
        });
        $('#saveProjectsBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=save_content', {
                    method: 'POST',
                    json: {
                        projects: collectProjects(),
                        contact: {
                            qq: $('#ctQq').value.trim(),
                            wechat: $('#ctWechat').value.trim(),
                            email: $('#ctEmail').value.trim(),
                            github: $('#ctGithub').value.trim(),
                        },
                    },
                });
                toast('友链与联系方式已保存');
            } catch (e) { toast(e.message, true); }
        });

        $('#saveCarouselBtn').addEventListener('click', async () => {
            try {
                const albumIds = $$('.car-album-cb:checked').map((el) => el.value);
                await request('home-carousel.php', {
                    method: 'POST',
                    json: {
                        enabled: $('#carEnabled').checked,
                        source: $('#carSource').value,
                        interval: parseInt($('#carInterval').value, 10) || 6,
                        order: $('#carOrder').value,
                        album_ids: albumIds,
                        node_keys: [],
                        photo_keys: [],
                    },
                });
                toast('首页轮播设置已保存');
            } catch (e) { toast(e.message, true); }
        });
    }

    function collectProjects() {
        return $$('[data-proj-idx]', $('#projectsList')).map((row) => ({
            title: $('.proj-title', row).value.trim(),
            link: $('.proj-link', row).value.trim(),
            desc: $('.proj-desc', row).value.trim(),
            icon: $('.proj-icon', row).value.trim() || 'link',
        })).filter((p) => p.title && p.link);
    }

    // ---------- 3. 帖子管理 ----------
    async function loadPosts() {
        const res = await request('api.php?action=get_all_posts');
        state.posts = res.data || [];
        renderPosts();
    }

    function renderPosts() {
        const q = ($('#postSearchInput').value || '').trim().toLowerCase();
        const filtered = state.posts.filter((p) => {
            if (!q) return true;
            return (p.title || '').toLowerCase().includes(q) || (p.tags || []).join(',').toLowerCase().includes(q);
        });
        const wrap = $('#postsList');
        if (!filtered.length) {
            wrap.innerHTML = '<div class="lh-empty">暂无匹配的帖子</div>';
            return;
        }
        wrap.innerHTML = filtered.map((p) => `
            <div class="lh-item" data-post-id="${esc(p.id)}">
                <label class="lh-row" style="align-items:flex-start;">
                    <input type="checkbox" class="post-cb" value="${esc(p.id)}" style="margin-top:4px;">
                    <div class="lh-item-body">
                        <div class="lh-item-title">
                            ${p.pinned ? '<span class="lh-badge lh-badge-accent">置顶</span> ' : ''}
                            ${p.published ? '<span class="lh-badge lh-badge-ok">已发布</span>' : '<span class="lh-badge lh-badge-warn">草稿</span>'}
                            ${esc(p.title)}
                        </div>
                        <div class="lh-item-meta">
                            <span>${esc(p.created_at || '')}</span>
                            ${(p.tags || []).length ? `<span>标签：${esc(p.tags.join(' / '))}</span>` : ''}
                            ${p.scheduled_at ? `<span>定时：${esc(p.scheduled_at)}</span>` : ''}
                        </div>
                    </div>
                </label>
                <div class="lh-item-actions">
                    <button type="button" class="lh-btn lh-btn-sm post-pin">${p.pinned ? '取消置顶' : '置顶'}</button>
                    <button type="button" class="lh-btn lh-btn-sm post-edit">编辑</button>
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger post-del">删除</button>
                </div>
            </div>
        `).join('');
    }

    function openPostEditor(post = null) {
        const p = post || { id: '', title: '', subtitle: '', content: '', cover: '', tags: [], published: true, pinned: false, scheduled_at: '', novel_mode: false, chars_per_page: 1800 };
        const body = openModal(p.id ? '编辑帖子' : '撰写新帖子', `
            <div class="lh-field"><label>标题</label><input class="lh-input" id="epTitle" value="${esc(p.title)}"></div>
            <div class="lh-field"><label>摘要 / 副标题</label><input class="lh-input" id="epSub" value="${esc(p.subtitle || '')}"></div>
            <div class="lh-grid-2">
                <div class="lh-field"><label>标签（英文逗号分隔）</label><input class="lh-input" id="epTags" value="${esc((p.tags || []).join(', '))}"></div>
                <div class="lh-field"><label>定时发布时间（可选，如 2026-12-31 20:00）</label><input class="lh-input" id="epSched" value="${esc(p.scheduled_at || '')}"></div>
            </div>
            <div class="lh-field">
                <label>封面图地址（可填链接或上传）</label>
                <div class="lh-row">
                    <input class="lh-input" id="epCover" value="${esc(p.cover || '')}" style="flex:1;">
                    <input type="file" id="epCoverFile" accept="image/jpeg,image/png,image/gif,image/webp" hidden>
                    <button type="button" class="lh-btn lh-btn-sm" id="epUploadCoverBtn">上传封面</button>
                </div>
            </div>
            <div class="lh-field"><label>正文内容（支持安全 HTML 排版标签）</label><textarea class="lh-textarea" id="epContent" rows="10">${esc(p.content || '')}</textarea></div>
            <div class="lh-row" style="margin-bottom:14px;flex-wrap:wrap;gap:14px;">
                <label class="lh-switch"><input type="checkbox" id="epPub" ${p.published ? 'checked' : ''}><span>公开发布</span></label>
                <label class="lh-switch"><input type="checkbox" id="epPin" ${p.pinned ? 'checked' : ''}><span>置顶</span></label>
                <label class="lh-switch"><input type="checkbox" id="epNovel" ${p.novel_mode ? 'checked' : ''}><span>小说分页模式</span></label>
                <label class="lh-row" style="gap:6px;font-size:13px;"><span>每页字数</span><input class="lh-input" type="number" id="epChars" min="300" max="10000" step="100" value="${esc(p.chars_per_page || 1800)}" style="width:96px;"></label>
            </div>
            <div class="lh-row" style="justify-content:flex-end;">
                <button type="button" class="lh-btn lh-btn-primary" id="epSaveBtn">保存帖子</button>
            </div>
        `);

        $('#epUploadCoverBtn', body).addEventListener('click', () => $('#epCoverFile', body).click());
        $('#epCoverFile', body).addEventListener('change', async () => {
            const file = $('#epCoverFile', body).files[0];
            if (!file) return;
            const fd = new FormData();
            fd.append('cover', file);
            fd.append('csrf_token', csrfToken);
            try {
                const res = await request('api.php?action=upload_post_cover', { method: 'POST', body: fd });
                $('#epCover', body).value = res.data.url;
                toast('封面已上传');
            } catch (e) { toast(e.message, true); }
        });

        $('#epSaveBtn', body).addEventListener('click', async () => {
            try {
                await request('api.php?action=save_post', {
                    method: 'POST',
                    json: {
                        id: p.id,
                        title: $('#epTitle', body).value.trim(),
                        subtitle: $('#epSub', body).value.trim(),
                        cover: $('#epCover', body).value.trim(),
                        content: $('#epContent', body).value,
                        tags: $('#epTags', body).value.split(',').map((s) => s.trim()).filter(Boolean),
                        scheduled_at: $('#epSched', body).value.trim(),
                        published: $('#epPub', body).checked,
                        pinned: $('#epPin', body).checked,
                        novel_mode: $('#epNovel', body).checked,
                        chars_per_page: Math.max(300, Math.min(10000, Number($('#epChars', body).value) || 1800)),
                    },
                });
                closeModal();
                toast('帖子已保存');
                await loadPosts();
            } catch (e) { toast(e.message, true); }
        });
    }

    function bindPostEvents() {
        $('#postSearchInput').addEventListener('input', renderPosts);
        $('#newPostBtn').addEventListener('click', () => openPostEditor());

        $('#postsList').addEventListener('click', async (e) => {
            const item = e.target.closest('[data-post-id]');
            if (!item) return;
            const id = item.getAttribute('data-post-id');
            const post = state.posts.find((p) => p.id === id);
            try {
                if (e.target.classList.contains('post-edit') && post) {
                    openPostEditor(post);
                } else if (e.target.classList.contains('post-pin')) {
                    await request('api.php?action=toggle_pin', { method: 'POST', json: { id } });
                    await loadPosts();
                } else if (e.target.classList.contains('post-del')) {
                    if (!confirm('确定要删除这篇帖子吗？')) return;
                    await request('api.php?action=delete_post', { method: 'POST', json: { id } });
                    toast('帖子已删除');
                    await loadPosts();
                }
            } catch (err) { toast(err.message, true); }
        });

        const getSelectedIds = () => $$('.post-cb:checked', $('#postsList')).map((cb) => cb.value);
        $('#batchPublishBtn').addEventListener('click', async () => {
            const ids = getSelectedIds();
            if (!ids.length) return toast('请先勾选帖子', true);
            try {
                await request('api.php?action=batch_update_posts_status', { method: 'POST', json: { ids, published: true } });
                toast('已批量发布');
                await loadPosts();
            } catch (err) { toast(err.message, true); }
        });
        $('#batchDraftBtn').addEventListener('click', async () => {
            const ids = getSelectedIds();
            if (!ids.length) return toast('请先勾选帖子', true);
            try {
                await request('api.php?action=batch_update_posts_status', { method: 'POST', json: { ids, published: false } });
                toast('已批量设为草稿');
                await loadPosts();
            } catch (err) { toast(err.message, true); }
        });
        $('#batchDeletePostBtn').addEventListener('click', async () => {
            const ids = getSelectedIds();
            if (!ids.length || !confirm(`确定删除选中的 ${ids.length} 篇帖子吗？`)) return;
            try {
                await request('api.php?action=batch_delete_posts', { method: 'POST', json: { ids } });
                toast('已批量删除');
                await loadPosts();
            } catch (err) { toast(err.message, true); }
        });
    }

    // ---------- 4. 照片墙 ----------
    async function loadPhotos() {
        const res = await request('photo-wall.php');
        state.albums = Array.isArray(res.data) ? res.data : [];
        renderAlbums();
    }

    function renderAlbums() {
        const wrap = $('#albumsWrap');
        if (!state.albums.length) {
            wrap.innerHTML = '<div class="lh-empty">暂无相册，点击「+ 新建相册」开始创建</div>';
            return;
        }
        wrap.innerHTML = state.albums.map((album, ai) => `
            <div class="lh-card" data-album-idx="${ai}">
                <div class="lh-row" style="justify-content:space-between;margin-bottom:12px;">
                    <div class="lh-grid-3" style="flex:1;">
                        <input class="lh-input alb-title" placeholder="相册标题" value="${esc(album.title)}">
                        <input class="lh-input alb-date" placeholder="日期（如 2026.12）" value="${esc(album.date || '')}">
                        <input class="lh-input alb-desc" placeholder="相册简介" value="${esc(album.description || '')}">
                    </div>
                    <div class="lh-row">
                        <input type="file" class="alb-upload-input" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden>
                        <button type="button" class="lh-btn lh-btn-sm alb-upload-btn">+ 上传照片</button>
                        <button type="button" class="lh-btn lh-btn-sm lh-btn-danger alb-del-btn">删除相册</button>
                    </div>
                </div>
                <div class="lh-photo-grid">
                    ${(album.photos || []).map((ph, pi) => `
                        <div class="lh-photo-tile" data-photo-idx="${pi}">
                            <img src="${esc(mediaPreviewUrl(ph.thumbnail || ph.url))}" alt="${esc(ph.caption || '')}">
                            <input class="lh-input ph-caption" placeholder="照片说明" value="${esc(ph.caption || '')}">
                            <button type="button" class="lh-btn lh-btn-sm lh-btn-danger ph-del-btn">移除</button>
                        </div>
                    `).join('')}
                </div>
                <div class="lh-timeline-list" style="margin-top:14px;border-top:1px solid var(--lh-border);padding-top:12px;">
                    <div class="lh-row" style="justify-content:space-between;margin-bottom:8px;">
                        <span class="lh-muted" style="font-size:12px;">时间线节点（${(album.timeline || []).length} 个）</span>
                        <button type="button" class="lh-btn lh-btn-sm alb-add-node">+ 添加时间线节点</button>
                    </div>
                    ${(album.timeline || []).map((node, ni) => `
                        <div class="lh-card" style="padding:12px;margin-bottom:10px;background:rgba(255,255,255,.03);" data-node-idx="${ni}">
                            <div class="lh-row" style="justify-content:space-between;margin-bottom:8px;">
                                <div class="lh-grid-3" style="flex:1;">
                                    <input class="lh-input node-title" placeholder="节点标题（如 Day 1）" value="${esc(node.title || '')}">
                                    <input class="lh-input node-date" placeholder="节点日期" value="${esc(node.date || '')}">
                                    <input class="lh-input node-desc" placeholder="节点描述" value="${esc(node.description || '')}">
                                </div>
                                <div class="lh-row">
                                    <input type="file" class="node-upload-input" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden>
                                    <button type="button" class="lh-btn lh-btn-sm node-upload-btn">+ 传图到此节点</button>
                                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger node-del-btn">删节点</button>
                                </div>
                            </div>
                            <div class="lh-photo-grid">
                                ${(node.photos || []).map((ph, pi) => `
                                    <div class="lh-photo-tile" data-node-photo-idx="${pi}">
                                        <img src="${esc(mediaPreviewUrl(ph.thumbnail || ph.url))}" alt="${esc(ph.caption || '')}">
                                        <input class="lh-input node-ph-caption" placeholder="照片说明" value="${esc(ph.caption || '')}">
                                        <button type="button" class="lh-btn lh-btn-sm lh-btn-danger node-ph-del-btn">移除</button>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `).join('');
    }

    function bindPhotoEvents() {
        $('#newAlbumBtn').addEventListener('click', () => {
            state.albums.unshift({ id: '', title: '新相册', date: '', description: '', photos: [], timeline: [] });
            renderAlbums();
        });

        $('#albumsWrap').addEventListener('click', (e) => {
            const albCard = e.target.closest('[data-album-idx]');
            if (!albCard) return;
            const ai = parseInt(albCard.getAttribute('data-album-idx'), 10);
            if (e.target.classList.contains('alb-del-btn')) {
                if (!confirm('确定删除整个相册？')) return;
                state.albums.splice(ai, 1);
                renderAlbums();
            } else if (e.target.classList.contains('alb-upload-btn')) {
                $('.alb-upload-input', albCard).click();
            } else if (e.target.classList.contains('ph-del-btn')) {
                const pi = parseInt(e.target.closest('[data-photo-idx]').getAttribute('data-photo-idx'), 10);
                state.albums[ai].photos.splice(pi, 1);
                renderAlbums();
            } else if (e.target.classList.contains('alb-add-node')) {
                state.albums[ai].timeline = state.albums[ai].timeline || [];
                state.albums[ai].timeline.push({ id: '', title: '新节点', date: '', description: '', photos: [] });
                renderAlbums();
            } else if (e.target.classList.contains('node-del-btn')) {
                const ni = parseInt(e.target.closest('[data-node-idx]').getAttribute('data-node-idx'), 10);
                state.albums[ai].timeline.splice(ni, 1);
                renderAlbums();
            } else if (e.target.classList.contains('node-upload-btn')) {
                const nodeCard = e.target.closest('[data-node-idx]');
                $('.node-upload-input', nodeCard).click();
            } else if (e.target.classList.contains('node-ph-del-btn')) {
                const nodeCard = e.target.closest('[data-node-idx]');
                const ni = parseInt(nodeCard.getAttribute('data-node-idx'), 10);
                const pi = parseInt(e.target.closest('[data-node-photo-idx]').getAttribute('data-node-photo-idx'), 10);
                state.albums[ai].timeline[ni].photos.splice(pi, 1);
                renderAlbums();
            }
        });

        $('#albumsWrap').addEventListener('input', (e) => {
            const albCard = e.target.closest('[data-album-idx]');
            if (!albCard) return;
            const ai = parseInt(albCard.getAttribute('data-album-idx'), 10);
            if (e.target.classList.contains('alb-title')) state.albums[ai].title = e.target.value;
            if (e.target.classList.contains('alb-date')) state.albums[ai].date = e.target.value;
            if (e.target.classList.contains('alb-desc')) state.albums[ai].description = e.target.value;
            if (e.target.classList.contains('ph-caption')) {
                const pi = parseInt(e.target.closest('[data-photo-idx]').getAttribute('data-photo-idx'), 10);
                state.albums[ai].photos[pi].caption = e.target.value;
            }
            const nodeCard = e.target.closest('[data-node-idx]');
            if (nodeCard) {
                const ni = parseInt(nodeCard.getAttribute('data-node-idx'), 10);
                const node = state.albums[ai].timeline[ni];
                if (e.target.classList.contains('node-title')) node.title = e.target.value;
                if (e.target.classList.contains('node-date')) node.date = e.target.value;
                if (e.target.classList.contains('node-desc')) node.description = e.target.value;
                if (e.target.classList.contains('node-ph-caption')) {
                    const pi = parseInt(e.target.closest('[data-node-photo-idx]').getAttribute('data-node-photo-idx'), 10);
                    node.photos[pi].caption = e.target.value;
                }
            }
        });

        $('#albumsWrap').addEventListener('change', async (e) => {
            const isAlb = e.target.classList.contains('alb-upload-input');
            const isNode = e.target.classList.contains('node-upload-input');
            if (!isAlb && !isNode) return;
            const albCard = e.target.closest('[data-album-idx]');
            const ai = parseInt(albCard.getAttribute('data-album-idx'), 10);
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            const fd = new FormData();
            fd.append('action', 'upload');
            fd.append('csrf_token', csrfToken);
            files.slice(0, 8).forEach((f) => fd.append('images[]', f));
            try {
                const res = await request('photo-wall.php', { method: 'POST', body: fd });
                if (isNode) {
                    const nodeCard = e.target.closest('[data-node-idx]');
                    const ni = parseInt(nodeCard.getAttribute('data-node-idx'), 10);
                    state.albums[ai].timeline[ni].photos = (state.albums[ai].timeline[ni].photos || []).concat(res.data || []);
                } else {
                    state.albums[ai].photos = (state.albums[ai].photos || []).concat(res.data || []);
                }
                renderAlbums();
                toast(`已上传 ${res.data.length} 张照片，请点击「保存全部相册更改」生效`);
            } catch (err) { toast(err.message, true); }
            e.target.value = '';
        });

        $('#saveAlbumsBtn').addEventListener('click', async () => {
            try {
                const res = await request('photo-wall.php', { method: 'POST', json: { albums: state.albums } });
                state.albums = res.data;
                renderAlbums();
                toast('照片墙已保存');
            } catch (err) { toast(err.message, true); }
        });
    }

    // ---------- 5. 互动与好感度 ----------
    async function loadInteractions() {
        const [wRes, mRes, gRes, fRes] = await Promise.all([
            request('community.php?action=admin'),
            request('api.php?action=get_messages'),
            request('guest-messages.php?action=list'),
            request('favorability.php?action=list'),
        ]);
        state.wall = wRes.data || [];
        state.messages = mRes.data || [];
        state.guest = gRes.data || [];
        state.favorability = fRes.data || [];

        renderWall();
        renderMessages();
        renderGuest();
        renderFavorability();
    }

    function renderWall() {
        const filter = $('#wallFilter').value;
        const list = state.wall.filter((item) => {
            if (filter === 'all') return true;
            if (filter === 'private') return item.visibility === 'private' && !item.deleted;
            return !item.deleted && item.status === filter && (filter !== 'approved' || item.visibility === 'public');
        });
        const wrap = $('#wallList');
        if (!list.length) { wrap.innerHTML = '<div class="lh-empty">当前筛选条件下暂无留言</div>'; return; }
        wrap.innerHTML = list.map((item) => `
            <div class="lh-item" data-wall-id="${esc(item.id)}">
                <div class="lh-item-body">
                    <div class="lh-item-title">
                        ${esc(item.name || '匿名访客')}
                        <span class="lh-badge">${item.visibility === 'public' ? '公开' : '私密'}</span>
                        <span class="lh-badge">${esc(item.status)}</span>
                        ${item.pinned ? '<span class="lh-badge lh-badge-accent">置顶</span>' : ''}
                    </div>
                    <p style="margin:6px 0;white-space:pre-wrap;">${esc(item.message)}</p>
                    <div class="lh-item-meta"><span>${esc(item.time)}</span>${item.reply ? `<span>站长回复：${esc(item.reply)}</span>` : ''}</div>
                </div>
                <div class="lh-item-actions">
                    ${item.visibility === 'public' && item.status !== 'approved' ? '<button type="button" class="lh-btn lh-btn-sm lh-btn-primary wall-approve">通过公开</button>' : ''}
                    ${item.status !== 'rejected' ? '<button type="button" class="lh-btn lh-btn-sm wall-reject">隐藏</button>' : ''}
                    <button type="button" class="lh-btn lh-btn-sm wall-pin">${item.pinned ? '取消置顶' : '置顶'}</button>
                    <button type="button" class="lh-btn lh-btn-sm wall-reply">回复</button>
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger wall-del">移除</button>
                </div>
            </div>
        `).join('');
    }

    function renderMessages() {
        const wrap = $('#messagesList');
        if (!state.messages.length) { wrap.innerHTML = '<div class="lh-empty">暂无联系页私信</div>'; return; }
        wrap.innerHTML = state.messages.map((m) => {
            const msgImgUrl = (m.image && /^msg_[a-f0-9]+\.(?:jpe?g|png|gif|webp)$/i.test(m.image))
                ? 'private-media.php?file=' + encodeURIComponent(m.image)
                : '';
            return `
            <div class="lh-item" data-msg-id="${esc(m.id)}">
                <div class="lh-item-body">
                    <div class="lh-item-title">${esc(m.name || '匿名')} ${m.read ? '' : '<span class="lh-badge lh-badge-accent">未读</span>'}</div>
                    <p style="margin:6px 0;white-space:pre-wrap;">${esc(m.message)}</p>
                    ${msgImgUrl ? `<div style="margin:8px 0;"><a href="${esc(msgImgUrl)}" target="_blank" rel="noopener noreferrer"><img src="${esc(msgImgUrl)}" alt="私信附件图片" style="max-width:180px;max-height:140px;border-radius:10px;border:1px solid var(--lh-border);object-fit:cover;"></a></div>` : ''}
                    <div class="lh-item-meta"><span>联系方式：${esc(m.contact || '无')}</span><span>${esc(m.time || '')}</span></div>
                    ${m.reply ? `<div class="lh-alert lh-alert-ok" style="margin-top:8px;margin-bottom:0;">已回复：${esc(m.reply)}</div>` : ''}
                </div>
                <div class="lh-item-actions">
                    ${!m.read ? '<button type="button" class="lh-btn lh-btn-sm msg-read">已读</button>' : ''}
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-primary msg-reply">回复</button>
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger msg-del">删除</button>
                </div>
            </div>
        `;
        }).join('');
    }

    function renderGuest() {
        const wrap = $('#guestList');
        if (!state.guest.length) { wrap.innerHTML = '<div class="lh-empty">暂无右下角访客留言</div>'; return; }
        wrap.innerHTML = state.guest.map((g) => `
            <div class="lh-item" data-guest-id="${esc(g.id)}">
                <div class="lh-item-body">
                    <div class="lh-item-title">${g.read ? '' : '<span class="lh-badge lh-badge-accent">未读</span> '}${esc(g.time || '')}</div>
                    <p style="margin:6px 0;white-space:pre-wrap;">${esc(g.message)}</p>
                </div>
                <div class="lh-item-actions">
                    ${!g.read ? '<button type="button" class="lh-btn lh-btn-sm guest-read">标记已读</button>' : ''}
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger guest-del">删除</button>
                </div>
            </div>
        `).join('');
    }

    function renderFavorability() {
        const wrap = $('#favList');
        if (!state.favorability.length) { wrap.innerHTML = '<div class="lh-empty">暂无好感度记录</div>'; return; }
        wrap.innerHTML = state.favorability.map((f) => `
            <div class="lh-item" data-fav-user="${esc(f.username)}">
                <div class="lh-item-body">
                    <div class="lh-item-title">${esc(f.username)} · <span class="lh-badge lh-badge-accent">${f.score < 0 ? '未知' : f.score + ' 分'}</span></div>
                    <div class="lh-item-meta"><span>更新时间：${esc(f.update_date || '')}</span></div>
                </div>
                <div class="lh-item-actions">
                    <button type="button" class="lh-btn lh-btn-sm fav-edit">编辑</button>
                    <button type="button" class="lh-btn lh-btn-sm lh-btn-danger fav-del">删除</button>
                </div>
            </div>
        `).join('');
    }

    function bindInteractionEvents() {
        $('#wallFilter').addEventListener('change', renderWall);
        $('#wallList').addEventListener('click', async (e) => {
            const row = e.target.closest('[data-wall-id]');
            if (!row) return;
            const id = row.getAttribute('data-wall-id');
            try {
                if (e.target.classList.contains('wall-approve')) {
                    await request('community.php?action=moderate', { method: 'POST', json: { id, status: 'approved' } });
                } else if (e.target.classList.contains('wall-reject')) {
                    await request('community.php?action=moderate', { method: 'POST', json: { id, status: 'rejected' } });
                } else if (e.target.classList.contains('wall-pin')) {
                    const current = state.wall.find((w) => w.id === id);
                    await request('community.php?action=moderate', { method: 'POST', json: { id, pinned: !(current && current.pinned) } });
                } else if (e.target.classList.contains('wall-del')) {
                    await request('community.php?action=moderate', { method: 'POST', json: { id, deleted: true } });
                } else if (e.target.classList.contains('wall-reply')) {
                    const reply = prompt('输入站长回复内容：');
                    if (reply === null) return;
                    await request('community.php?action=moderate', { method: 'POST', json: { id, reply } });
                } else {
                    return;
                }
                toast('留言状态已更新');
                await loadInteractions();
            } catch (err) { toast(err.message, true); }
        });

        $('#messagesList').addEventListener('click', async (e) => {
            const row = e.target.closest('[data-msg-id]');
            if (!row) return;
            const id = row.getAttribute('data-msg-id');
            try {
                if (e.target.classList.contains('msg-read')) {
                    await request('api.php?action=mark_read', { method: 'POST', json: { id } });
                    await loadInteractions();
                } else if (e.target.classList.contains('msg-del')) {
                    if (!confirm('确定删除该消息？')) return;
                    await request('api.php?action=delete_message', { method: 'POST', json: { id } });
                    await loadInteractions();
                } else if (e.target.classList.contains('msg-reply')) {
                    const body = openModal('回复联系消息', `
                        <div class="lh-field"><label>回复内容</label><textarea class="lh-textarea" id="mrText" rows="5"></textarea></div>
                        <div class="lh-row" style="margin-bottom:14px;">
                            <label class="lh-switch"><input type="checkbox" id="mrMail" checked><span>若对方留了邮箱则发送邮件通知</span></label>
                            <label class="lh-switch"><input type="checkbox" id="mrPub"><span>公开展示在联系页回复区</span></label>
                        </div>
                        <button type="button" class="lh-btn lh-btn-primary" id="mrSendBtn">提交回复</button>
                    `);
                    $('#mrSendBtn', body).addEventListener('click', async () => {
                        try {
                            const res = await request('api.php?action=reply_message', {
                                method: 'POST',
                                json: { id, reply: $('#mrText', body).value, send_email: $('#mrMail', body).checked, public_reply: $('#mrPub', body).checked },
                            });
                            closeModal();
                            toast(res.message);
                            await loadInteractions();
                        } catch (err) { toast(err.message, true); }
                    });
                }
            } catch (err) { toast(err.message, true); }
        });

        $('#guestList').addEventListener('click', async (e) => {
            const row = e.target.closest('[data-guest-id]');
            if (!row) return;
            const id = row.getAttribute('data-guest-id');
            try {
                if (e.target.classList.contains('guest-read')) {
                    await request('guest-messages.php?action=read', { method: 'POST', json: { id } });
                } else if (e.target.classList.contains('guest-del')) {
                    if (!confirm('确定删除这条访客留言？')) return;
                    await request('guest-messages.php?action=delete', { method: 'POST', json: { id } });
                } else { return; }
                toast('已更新');
                await loadInteractions();
            } catch (err) { toast(err.message, true); }
        });

        const openFavModal = (rec = null) => {
            const r = rec || { username: '', score: 60, update_date: new Date().toISOString().slice(0, 10) };
            const body = openModal(rec ? '编辑好感度' : '新增好感度记录', `
                <div class="lh-field"><label>用户名</label><input class="lh-input" id="favUser" value="${esc(r.username)}"></div>
                <div class="lh-grid-2">
                    <div class="lh-field"><label>好感度（0–100，填 -1 表示未知）</label><input class="lh-input" id="favScore" type="number" min="-1" max="100" value="${esc(r.score)}"></div>
                    <div class="lh-field"><label>更新日期</label><input class="lh-input" id="favDate" value="${esc(r.update_date || '')}"></div>
                </div>
                <button type="button" class="lh-btn lh-btn-primary" id="favSaveBtn">保存记录</button>
            `);
            $('#favSaveBtn', body).addEventListener('click', async () => {
                try {
                    await request('favorability.php?action=save', {
                        method: 'POST',
                        json: {
                            original_username: rec ? rec.username : '',
                            username: $('#favUser', body).value.trim(),
                            score: parseInt($('#favScore', body).value, 10),
                            update_date: $('#favDate', body).value.trim(),
                        },
                    });
                    closeModal();
                    toast('好感度记录已保存');
                    await loadInteractions();
                } catch (err) { toast(err.message, true); }
            });
        };

        $('#addFavBtn').addEventListener('click', () => openFavModal());
        $('#favList').addEventListener('click', async (e) => {
            const row = e.target.closest('[data-fav-user]');
            if (!row) return;
            const username = row.getAttribute('data-fav-user');
            const rec = state.favorability.find((f) => f.username === username);
            try {
                if (e.target.classList.contains('fav-edit') && rec) openFavModal(rec);
                else if (e.target.classList.contains('fav-del')) {
                    if (!confirm(`确定删除 ${username} 的记录？`)) return;
                    await request('favorability.php?action=delete', { method: 'POST', json: { username } });
                    toast('记录已删除');
                    await loadInteractions();
                }
            } catch (err) { toast(err.message, true); }
        });
    }

    // ---------- 6. 音乐与状态联动 ----------
    async function loadMediaAndStatus() {
        const [contentRes, musicRes, ncRes, vrcRes] = await Promise.all([
            request('api.php?action=get_admin_content'),
            request('music-library.php'),
            request('netease.php'),
            request('vrc-status.php'),
        ]);
        state.content = contentRes.data;
        state.tracks = musicRes.data || [];
        state.netease = ncRes.data;

        const mp = (state.content && state.content.music_player) || {};
        $('#mpEnabled').checked = mp.enabled !== false;
        $('#mpMode').value = mp.mode || 'list';
        renderPlaylist(mp.playlist || []);
        renderLyricsSelect();
        renderNetease(ncRes.data);

        const v = vrcRes.data;
        $('#vrcCurrentStatus').textContent = v.configured
            ? `已配置 · 同步状态：${v.sync_state} · 显示名称：${(v.profile && v.profile.display_name) || '暂无'}`
            : '当前未检测到 VRChat Bridge 推送记录。';
    }

    function renderPlaylist(list) {
        const wrap = $('#playlistWrap');
        if (!list.length) {
            wrap.innerHTML = '<div class="lh-empty">暂无本地歌曲，点击「+ 添加歌曲」填写音频直链即可</div>';
            return;
        }
        wrap.innerHTML = list.map((s, i) => `
            <div class="lh-item" data-track-idx="${i}">
                <div class="lh-item-body lh-grid-2">
                    <input class="lh-input tr-name" placeholder="歌名" value="${esc(s.name)}">
                    <input class="lh-input tr-artist" placeholder="歌手" value="${esc(s.artist)}">
                    <input class="lh-input tr-url" placeholder="音频 URL (https:// 或 uploads/...)" value="${esc(s.url)}">
                    <input class="lh-input tr-cover" placeholder="封面 URL（可选）" value="${esc(s.cover || '')}">
                </div>
                <button type="button" class="lh-btn lh-btn-sm lh-btn-danger tr-del">移除</button>
            </div>
        `).join('');
    }

    function renderLyricsSelect() {
        const sel = $('#lyricsSongSelect');
        if (!state.tracks.length) {
            sel.innerHTML = '<option value="">请先添加并保存歌曲</option>';
            $('#lyricsText').value = '';
            return;
        }
        sel.innerHTML = state.tracks.map((t) => `<option value="${esc(t.url)}">${esc(t.name)} - ${esc(t.artist)}</option>`).join('');
        $('#lyricsText').value = state.tracks[0].lyrics || '';
    }

    function renderNetease(nc) {
        $('#ncEndpoint').value = nc.endpoint || '';
        $('#ncStatusBox').textContent = nc.connected
            ? `已绑定账号：${nc.profile.name}（共 ${nc.catalog.length} 个歌单）`
            : '尚未绑定网易云账号';
        $('#ncEnabled').checked = !!nc.enabled;
        const selected = new Set(nc.selected || []);
        const wrap = $('#ncCatalogList');
        if (!(nc.catalog || []).length) {
            wrap.innerHTML = '<div class="lh-empty">绑定账号后点击「刷新歌单」加载歌单列表</div>';
            return;
        }
        wrap.innerHTML = nc.catalog.map((pl) => `
            <label class="lh-item" style="cursor:${pl.private ? 'not-allowed' : 'pointer'};opacity:${pl.private ? '.65' : '1'};">
                <span class="lh-row"><input type="checkbox" class="nc-pl-cb" value="${esc(pl.id)}" ${pl.private ? 'disabled' : ''} ${(selected.has(pl.id) && !pl.private) ? 'checked' : ''}><strong>${esc(pl.name)}</strong>${pl.private ? '<span class="lh-badge lh-badge-warn">私密歌单·已保护</span>' : ''}</span>
                <span class="lh-badge">${pl.count} 首</span>
            </label>
        `).join('');
    }

    function bindMediaEvents() {
        $('#addTrackBtn').addEventListener('click', () => {
            const list = $$('[data-track-idx]', $('#playlistWrap')).map((r) => ({
                name: $('.tr-name', r).value.trim(),
                artist: $('.tr-artist', r).value.trim(),
                url: $('.tr-url', r).value.trim(),
                cover: $('.tr-cover', r).value.trim(),
            }));
            list.push({ name: '', artist: '', url: '', cover: '' });
            renderPlaylist(list);
        });
        $('#playlistWrap').addEventListener('click', (e) => {
            if (e.target.classList.contains('tr-del')) e.target.closest('[data-track-idx]').remove();
        });
        $('#savePlaylistBtn').addEventListener('click', async () => {
            const playlist = $$('[data-track-idx]', $('#playlistWrap')).map((r) => ({
                name: $('.tr-name', r).value.trim() || '未知歌曲',
                artist: $('.tr-artist', r).value.trim() || '未知歌手',
                url: $('.tr-url', r).value.trim(),
                cover: $('.tr-cover', r).value.trim(),
            })).filter((s) => s.url);
            try {
                await request('api.php?action=save_content', {
                    method: 'POST',
                    json: { music_player: { enabled: $('#mpEnabled').checked, mode: $('#mpMode').value, playlist } },
                });
                toast('本地歌单已保存');
                await loadMediaAndStatus();
            } catch (e) { toast(e.message, true); }
        });

        $('#lyricsSongSelect').addEventListener('change', () => {
            const found = state.tracks.find((t) => t.url === $('#lyricsSongSelect').value);
            $('#lyricsText').value = found ? (found.lyrics || '') : '';
        });
        $('#importLrcBtn').addEventListener('click', () => $('#lrcFile').click());
        $('#lrcFile').addEventListener('change', async () => {
            const f = $('#lrcFile').files[0];
            if (!f) return;
            $('#lyricsText').value = await f.text();
            $('#lrcFile').value = '';
        });
        $('#saveLyricsBtn').addEventListener('click', async () => {
            try {
                await request('music-library.php', {
                    method: 'POST',
                    json: { url: $('#lyricsSongSelect').value, lyrics: $('#lyricsText').value },
                });
                toast('歌词已保存');
            } catch (e) { toast(e.message, true); }
        });

        $('#ncSaveEndpointBtn').addEventListener('click', async () => {
            try {
                const res = await request('netease.php', { method: 'POST', json: { action: 'service', endpoint: $('#ncEndpoint').value.trim() } });
                renderNetease(res.data);
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
        $('#ncQrBtn').addEventListener('click', async () => {
            try {
                clearInterval(state.qrTimer);
                const res = await request('netease.php', { method: 'POST', json: { action: 'qr_start' } });
                $('#ncQrWrap').hidden = false;
                $('#ncQrImg').src = res.data.image;
                $('#ncQrState').textContent = res.message;
                state.qrTimer = setInterval(async () => {
                    try {
                        const chk = await request('netease.php', { method: 'POST', json: { action: 'qr_check' } });
                        $('#ncQrState').textContent = chk.message;
                        if (chk.data.status === 'connected') {
                            clearInterval(state.qrTimer);
                            $('#ncQrWrap').hidden = true;
                            renderNetease(chk.data.settings);
                            toast('网易云账号绑定成功');
                        } else if (chk.data.status === 'expired') {
                            clearInterval(state.qrTimer);
                        }
                    } catch (err) { clearInterval(state.qrTimer); }
                }, 2500);
            } catch (e) { toast(e.message, true); }
        });
        $('#ncRefreshBtn').addEventListener('click', async () => {
            try {
                const res = await request('netease.php', { method: 'POST', json: { action: 'refresh' } });
                renderNetease(res.data);
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
        $('#ncDisconnectBtn').addEventListener('click', async () => {
            if (!confirm('确认解除网易云绑定？')) return;
            try {
                const res = await request('netease.php', { method: 'POST', json: { action: 'disconnect' } });
                renderNetease(res.data);
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
        $('#ncPublishBtn').addEventListener('click', async () => {
            try {
                const selected = $$('.nc-pl-cb:checked').map((cb) => cb.value);
                const res = await request('netease.php', { method: 'POST', json: { action: 'publish', enabled: $('#ncEnabled').checked, selected } });
                renderNetease(res.data);
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });

        $('#genVrcSecretBtn').addEventListener('click', () => {
            const arr = new Uint8Array(32);
            crypto.getRandomValues(arr);
            $('#vrcSecretInput').value = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
        });
        $('#saveVrcSecretBtn').addEventListener('click', async () => {
            try {
                const res = await request('api.php?action=save_vrc_secret', { method: 'POST', json: { secret: $('#vrcSecretInput').value.trim() } });
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
    }

    // ---------- 7. SMTP ----------
    async function loadSmtp() {
        const res = await request('api.php?action=get_smtp');
        const s = res.data;
        $('#smtpEnabled').checked = !!s.enabled;
        $('#smtpHost').value = s.host || '';
        $('#smtpPort').value = s.port || 465;
        $('#smtpEnc').value = s.encryption || 'ssl';
        $('#smtpUser').value = s.username || '';
        $('#smtpPass').value = '';
        $('#smtpPass').placeholder = s.has_password ? '已保存（留空则保持不变）' : '输入授权码或密码';
        $('#smtpFromName').value = s.from_name || '';
        $('#smtpFromEmail').value = s.from_email || '';
    }

    function bindSmtpEvents() {
        $('#saveSmtpBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=save_smtp', {
                    method: 'POST',
                    json: {
                        enabled: $('#smtpEnabled').checked,
                        host: $('#smtpHost').value.trim(),
                        port: parseInt($('#smtpPort').value, 10) || 465,
                        encryption: $('#smtpEnc').value,
                        username: $('#smtpUser').value.trim(),
                        password: $('#smtpPass').value,
                        from_name: $('#smtpFromName').value.trim(),
                        from_email: $('#smtpFromEmail').value.trim(),
                    },
                });
                toast('SMTP 配置已保存');
                await loadSmtp();
            } catch (e) { toast(e.message, true); }
        });
        $('#testSmtpBtn').addEventListener('click', async () => {
            try {
                const res = await request('api.php?action=test_smtp', { method: 'POST', json: { to: $('#smtpTestTo').value.trim() } });
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
    }

    // ---------- 8. 数据与安全 ----------
    async function loadSecurity() {
        const [hRes, bRes, lRes] = await Promise.all([
            request('content-history.php?action=list'),
            request('api.php?action=list_backups'),
            request('api.php?action=get_operation_logs'),
        ]);
        state.history = hRes.data || [];
        state.backups = bRes.data || [];
        state.logs = lRes.data || [];

        $('#historyList').innerHTML = state.history.length
            ? state.history.map((h) => `
                <div class="lh-item" data-ver-id="${esc(h.id)}">
                    <div class="lh-item-body">
                        <div class="lh-item-title">${esc(h.kind)} · ${esc(h.label)}</div>
                        <div class="lh-item-meta"><span>${esc(h.created_at)}</span><span>${(h.bytes / 1024).toFixed(1)} KB</span></div>
                    </div>
                    <div class="lh-item-actions">
                        <a class="lh-btn lh-btn-sm" href="content-history.php?action=download&id=${encodeURIComponent(h.id)}">下载</a>
                        <button type="button" class="lh-btn lh-btn-sm lh-btn-primary ver-restore">恢复此版本</button>
                    </div>
                </div>
            `).join('')
            : '<div class="lh-empty">暂无历史快照</div>';

        $('#backupsList').innerHTML = state.backups.length
            ? state.backups.map((b) => `
                <div class="lh-item" data-bk-file="${esc(b.filename)}">
                    <div class="lh-item-body">
                        <div class="lh-item-title">${esc(b.filename)}</div>
                        <div class="lh-item-meta"><span>${esc(b.created_at)}</span><span>${(b.size / 1024).toFixed(1)} KB</span></div>
                    </div>
                    <div class="lh-item-actions">
                        <a class="lh-btn lh-btn-sm" href="api.php?action=download_backup&file=${encodeURIComponent(b.filename)}">下载</a>
                        <button type="button" class="lh-btn lh-btn-sm lh-btn-primary bk-restore">从此备份恢复</button>
                        <button type="button" class="lh-btn lh-btn-sm lh-btn-danger bk-del">删除</button>
                    </div>
                </div>
            `).join('')
            : '<div class="lh-empty">暂无整站备份</div>';

        $('#logsList').innerHTML = state.logs.length
            ? state.logs.slice(0, 100).map((l) => `
                <div class="lh-item">
                    <div class="lh-item-body">
                        <div class="lh-item-title">
                            <span class="lh-badge ${l.result === 'failed' ? 'lh-badge-danger' : 'lh-badge-ok'}">${esc(l.action)}</span>
                            ${esc(l.detail)}
                        </div>
                        <div class="lh-item-meta"><span>${esc(l.time)}</span><span>操作者：${esc(l.user)}</span><span>IP：${esc(l.ip)}</span></div>
                    </div>
                </div>
            `).join('')
            : '<div class="lh-empty">暂无操作日志</div>';
    }

    function bindSecurityEvents() {
        $('#checkpointBtn').addEventListener('click', async () => {
            try {
                const res = await request('content-history.php?action=checkpoint', { method: 'POST', json: {} });
                toast(res.message);
                await loadSecurity();
            } catch (e) { toast(e.message, true); }
        });
        $('#historyList').addEventListener('click', async (e) => {
            if (!e.target.classList.contains('ver-restore')) return;
            const id = e.target.closest('[data-ver-id]').getAttribute('data-ver-id');
            if (!confirm('确认恢复此历史版本？当前内容将自动另存一份快照。')) return;
            try {
                const res = await request('content-history.php?action=restore', { method: 'POST', json: { id } });
                toast(res.message);
                await loadSecurity();
            } catch (err) { toast(err.message, true); }
        });

        $('#createBackupBtn').addEventListener('click', async () => {
            try {
                await request('api.php?action=export_backup', { method: 'POST', json: {} });
                toast('整站备份已生成');
                await loadSecurity();
            } catch (e) { toast(e.message, true); }
        });
        $('#uploadRestoreBtn').addEventListener('click', () => $('#restoreFileInput').click());
        $('#restoreFileInput').addEventListener('change', async () => {
            const f = $('#restoreFileInput').files[0];
            if (!f || !confirm('确认使用上传的 JSON 备份文件覆盖当前站点数据？')) return;
            const fd = new FormData();
            fd.append('backup', f);
            fd.append('csrf_token', csrfToken);
            try {
                const res = await request('api.php?action=restore_backup', { method: 'POST', body: fd });
                toast(res.message);
                await loadSecurity();
            } catch (e) { toast(e.message, true); }
            $('#restoreFileInput').value = '';
        });
        $('#backupsList').addEventListener('click', async (e) => {
            const row = e.target.closest('[data-bk-file]');
            if (!row) return;
            const file = row.getAttribute('data-bk-file');
            try {
                if (e.target.classList.contains('bk-restore')) {
                    if (!confirm('确认从该备份恢复数据？')) return;
                    const fd = new FormData();
                    fd.append('file', file);
                    fd.append('csrf_token', csrfToken);
                    const res = await request('api.php?action=restore_backup', { method: 'POST', body: fd });
                    toast(res.message);
                    await loadSecurity();
                } else if (e.target.classList.contains('bk-del')) {
                    if (!confirm('确定删除该备份文件？')) return;
                    await request('api.php?action=delete_backup', { method: 'POST', json: { file } });
                    toast('备份已删除');
                    await loadSecurity();
                }
            } catch (err) { toast(err.message, true); }
        });

        $('#clearLogsBtn').addEventListener('click', async () => {
            if (!confirm('确认清空全部操作审计日志？')) return;
            try {
                await request('api.php?action=clear_operation_logs', { method: 'POST', json: {} });
                toast('操作日志已清空');
                await loadSecurity();
            } catch (e) { toast(e.message, true); }
        });

        $('#changePassBtn').addEventListener('click', async () => {
            const oldPassword = $('#oldPassInput').value;
            const newPassword = $('#newPassInput').value;
            const confirmPass = $('#confirmPassInput').value;
            if (newPassword !== confirmPass) return toast('两次输入的新密码不一致', true);
            try {
                const res = await request('api.php?action=change_password', {
                    method: 'POST',
                    json: { old_password: oldPassword, new_password: newPassword },
                });
                $('#oldPassInput').value = '';
                $('#newPassInput').value = '';
                $('#confirmPassInput').value = '';
                toast(res.message);
            } catch (e) { toast(e.message, true); }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        initChrome();
        bindSiteEvents();
        bindPostEvents();
        bindPhotoEvents();
        bindInteractionEvents();
        bindMediaEvents();
        bindSmtpEvents();
        bindSecurityEvents();
        loadOverview().catch((e) => toast(e.message, true));
    });
})();

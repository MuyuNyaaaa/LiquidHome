(function () {
    if (window.__pageContentReady) return;
    window.__pageContentReady = true;
    var replyTimer = null;

    function api(action, options) {
        return window.SiteUX.fetchJson('admin/api.php?action=' + action, options);
    }

    function coverUrl(value) {
        var raw = String(value || '').trim();
        if (!raw) return '';
        if (raw.indexOf('post_covers/') === 0) raw = 'uploads/' + raw;
        if (window.SiteLibrary && window.SiteLibrary.safeUrl) {
            return window.SiteLibrary.safeUrl(raw, true);
        }
        if (/^(?:uploads|assets)\//i.test(raw) && raw.indexOf('..') === -1 && !/^uploads\/.*\.svg$/i.test(raw)) return raw;
        if (/^admin\/post-media\.php\?file=(?:cover|pimg)_[a-f0-9]+\.(?:jpe?g|png|gif|webp)$/i.test(raw)) return raw;
        return /^https?:\/\//i.test(raw) ? raw : '';
    }

    function openPost(post) {
        if (window.PostTools) { window.PostTools.open(post); return; }
        var lightbox = document.getElementById('pagePostLightbox');
        if (!lightbox) {
            lightbox = document.createElement('div');
            lightbox.id = 'pagePostLightbox';
            lightbox.className = 'page-post-lightbox';
            lightbox.setAttribute('aria-hidden', 'true');
            lightbox.innerHTML = '<article class="page-post-dialog" role="dialog" aria-modal="true" aria-labelledby="pagePostTitle"><header class="page-post-header"><h2 class="page-post-title" id="pagePostTitle"></h2><button class="page-post-close" type="button" aria-label="关闭帖子">×</button></header><div class="page-post-body"></div></article>';
            document.body.appendChild(lightbox);
            lightbox.addEventListener('click', function (event) {
                if (event.target === lightbox || event.target.closest('.page-post-close')) closePost();
            });
        }
        lightbox.querySelector('.page-post-title').textContent = post.title || '无标题';
        var rawBody = post.content || '<p>暂无正文</p>';
        lightbox.querySelector('.page-post-body').innerHTML = (window.SiteLibrary && window.SiteLibrary.safeHtml) ? window.SiteLibrary.safeHtml(rawBody) : rawBody.replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; });
        lightbox.classList.add('is-open');
        window.SiteUX.openDialog(lightbox, closePost);
    }

    function closePost() {
        var lightbox = document.getElementById('pagePostLightbox');
        if (lightbox) lightbox.classList.remove('is-open');
        if (lightbox) window.SiteUX.closeDialog(lightbox);
    }

    function readingStats(html) {
        var plain = window.SiteLibrary ? window.SiteLibrary.text(html) : '';
        var chars = Array.from(plain.replace(/\s+/g, '')).length;
        return { plain: plain, chars: chars, minutes: Math.max(1, Math.ceil(chars / 350)) };
    }
    function firstImageInHtml(html) {
        if (!html) return '';
        var doc = new DOMParser().parseFromString(String(html), 'text/html');
        var img = doc.querySelector('img[src]');
        if (!img) return '';
        return window.SiteLibrary ? window.SiteLibrary.safeUrl(img.getAttribute('src'), true) : '';
    }
    function postTypeText(t) {
        if (t === 'moment') return '轻动态';
        if (t === 'note') return '笔记';
        return '文章';
    }

    function renderPosts(container, posts) {
        container.textContent = '';
        if (!posts.length) {
            container.innerHTML = '<div class="posts-empty"><span>暂无帖子内容</span></div>';
            return;
        }
        posts.forEach(function (post, index) {
            var stats = readingStats(post.content);
            var ptype = post.post_type === 'moment' || post.post_type === 'note' ? post.post_type : 'article';
            var item = document.createElement('article');
            item.className = 'post-item social-post-card archive-post-card' + (ptype === 'moment' ? ' is-moment-card' : '');
            item.style.setProperty('--post-index', index);
            item.setAttribute('data-search', ((post.title || '') + ' ' + (post.subtitle || '') + ' ' + (post.category || '') + ' ' + ((post.tags || []).join(' ')) + ' ' + stats.plain).toLowerCase());
            item.dataset.postId = String(post.id);
            item.dataset.postTags = JSON.stringify(Array.isArray(post.tags) ? post.tags : []);
            item.dataset.postCategory = String(post.category || '');
            item.dataset.postType = ptype;
            item.tabIndex = 0;
            item.setAttribute('role', 'button');
            item.setAttribute('aria-label', '查看帖子：' + (post.title || '无标题'));
            var cover = coverUrl(post.cover) || (ptype === 'moment' ? firstImageInHtml(post.content) : '');
            var media = document.createElement('div');
            media.className = 'archive-post-media';
            if (cover) {
                var image = document.createElement('img');
                image.className = 'post-cover social-post-cover';
                image.src = cover;
                image.alt = post.title || '帖子封面';
                image.loading = 'lazy';
                image.decoding = 'async';
                media.appendChild(image);
            } else {
                var name = String(post.title || '帖').trim() || '帖';
                var mark = (name.match(/^[A-Za-z0-9]{1,2}/) || [Array.from(name)[0]])[0];
                var pairs = [['#a99cf2', '#8fc8f4'], ['#f59ab5', '#b79cf5'], ['#8ed0c0', '#8fb6f5'], ['#f5b58f', '#f08fb0'], ['#9aa9f5', '#c79cf0']];
                var sum = 0;
                for (var c = 0; c < name.length; c++) sum = (sum * 31 + name.charCodeAt(c)) % 9973;
                var pair = pairs[sum % pairs.length];
                var cover2 = document.createElement('div');
                cover2.className = 'archive-post-placeholder g-cover';
                cover2.style.setProperty('--c1', pair[0]);
                cover2.style.setProperty('--c2', pair[1]);
                var letter = document.createElement('b');
                letter.setAttribute('aria-hidden', 'true');
                letter.textContent = mark;
                cover2.appendChild(letter);
                media.appendChild(cover2);
            }
            var date = document.createElement('time');
            date.className = 'archive-post-date';
            date.textContent = post.created_at ? String(post.created_at).slice(0, 10) : '';
            media.appendChild(date);
            if (post.pinned) {
                var pinned = document.createElement('span');
                pinned.className = 'post-pinned';
                pinned.textContent = '置顶';
                media.appendChild(pinned);
            }
            item.appendChild(media);
            var content = document.createElement('div');
            content.className = 'post-content social-post-content archive-post-content';
            var metaBar = document.createElement('div');
            metaBar.className = 'archive-post-meta';
            if (post.category) {
                var catSpan = document.createElement('span');
                catSpan.className = 'archive-post-cat';
                catSpan.textContent = post.category;
                metaBar.appendChild(catSpan);
            }
            if (ptype !== 'article') {
                var typeSpan = document.createElement('span');
                typeSpan.className = 'archive-post-type is-' + ptype;
                typeSpan.textContent = postTypeText(ptype);
                metaBar.appendChild(typeSpan);
            }
            var readSpan = document.createElement('span');
            readSpan.className = 'archive-post-read';
            readSpan.textContent = (stats.chars > 0 ? stats.chars + ' 字 · ' : '') + '约 ' + stats.minutes + ' 分钟';
            metaBar.appendChild(readSpan);
            content.appendChild(metaBar);

            var title = document.createElement('h3');
            title.className = 'post-title';
            title.textContent = post.title || '无标题';
            content.appendChild(title);
            var excerptText = String(post.subtitle || '').trim();
            if (!excerptText) {
                var chars = Array.from(stats.plain);
                var maxSlice = ptype === 'moment' ? 160 : 96;
                excerptText = chars.slice(0, maxSlice).join('') + (chars.length > maxSlice ? '…' : '');
            }
            if (!excerptText) excerptText = '点击查看完整内容';
            var subtitle = document.createElement('p');
            subtitle.className = 'post-subtitle' + (ptype === 'moment' ? ' is-moment-excerpt' : '');
            subtitle.textContent = excerptText;
            content.appendChild(subtitle);

            var foot = document.createElement('div');
            foot.className = 'archive-post-foot';
            var tags = document.createElement('div');
            tags.className = 'archive-post-tags';
            var tagValues = Array.isArray(post.tags) && post.tags.length ? post.tags : ['随记'];
            tagValues.slice(0, 4).forEach(function (tagValue) {
                var tag = document.createElement('span');
                tag.textContent = '#' + tagValue;
                tags.appendChild(tag);
            });
            foot.appendChild(tags);
            if (window.SiteLibrary && window.SiteLibrary.postUrl) {
                var permalink = document.createElement('a');
                permalink.className = 'archive-post-open';
                permalink.href = window.SiteLibrary.postUrl(post.id);
                permalink.textContent = '全文 ↗';
                permalink.setAttribute('aria-label', '在独立页面阅读：' + (post.title || '帖子'));
                permalink.addEventListener('click', function (ev) { ev.stopPropagation(); });
                foot.appendChild(permalink);
            }
            content.appendChild(foot);
            item.appendChild(content);
            function activate() { openPost(post); }
            item.addEventListener('click', activate);
            item.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } });
            container.appendChild(item);
        });
    }

    function loadPosts() {
        var container = document.getElementById('postsGrid');
        if (!container || container.dataset.postsLoaded === '1' || container.dataset.postsLoading === '1') return;
        container.dataset.postsLoading = '1';
        container.setAttribute('aria-busy', 'true');
        window.SiteUX.fetchJson('admin/public-content.php?action=posts').then(function (result) {
            var posts = result && result.success && Array.isArray(result.data) ? result.data : [];
            posts.sort(function (a, b) {
                if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
                var aTime = Date.parse(String(a.created_at || '').replace(' ', 'T')) || 0;
                var bTime = Date.parse(String(b.created_at || '').replace(' ', 'T')) || 0;
                return bTime - aTime;
            });
            window.__lhPostsCache = posts;
            renderPosts(container, posts);
            container.dataset.postsLoaded = '1';
            initPostFilters(posts);
            if (container.isConnected) filterPosts();
        }).catch(function () {
            container.innerHTML = '<div class="load-error"><p>帖子暂时没有加载成功。</p><button type="button">重新加载</button></div>';
            container.querySelector('button').addEventListener('click', loadPosts);
        }).finally(function () {
            delete container.dataset.postsLoading;
            container.removeAttribute('aria-busy');
        });
    }

    function initPostViews() {
        var container = document.getElementById('postsGrid');
        var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-post-view]'));
        if (!container || !buttons.length || container.dataset.viewsReady === '1') return;
        container.dataset.viewsReady = '1';
        var preferredView = window.SiteUX.readPreference('postView') === 'grid' ? 'grid' : 'timeline';

        function setView(view) {
            if (window.innerWidth < 768) view = 'grid';
            container.setAttribute('data-view', view);
            buttons.forEach(function (button) {
                var active = button.getAttribute('data-post-view') === view;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', String(active));
            });
        }

        buttons.forEach(function (button) {
            button.addEventListener('click', function () {
                preferredView = button.getAttribute('data-post-view');
                window.SiteUX.savePreference('postView', preferredView);
                setView(preferredView);
            });
        });
        window.addEventListener('resize', function () {
            if (container.isConnected) setView(preferredView);
        });
        setView(preferredView);
    }

    function filterPosts() {
        var input = document.getElementById('postSearch');
        var container = document.getElementById('postsGrid');
        var count = document.getElementById('postCount');
        if (!input || !container) return;
        var query = input.value.trim().toLowerCase();
        var tag = document.getElementById('postTagFilter');
        var cat = document.getElementById('postCategoryFilter');
        var typeBar = document.getElementById('postTypeFilter');
        var saved = document.getElementById('postBookmarkFilter');
        var tagValue = tag ? tag.value : '';
        var catValue = cat ? cat.value : '';
        var typeBtn = typeBar ? typeBar.querySelector('[aria-pressed="true"]') : null;
        var typeValue = typeBtn ? typeBtn.getAttribute('data-post-type-filter') : '';
        var onlySaved = saved && saved.getAttribute('aria-pressed') === 'true';
        var cards = Array.prototype.slice.call(container.querySelectorAll('.archive-post-card'));
        var visible = 0;
        cards.forEach(function (card) {
            var matched = (!query || (card.getAttribute('data-search') || '').indexOf(query) !== -1) &&
                (!tagValue || JSON.parse(card.dataset.postTags || '[]').includes(tagValue)) &&
                (!catValue || (card.dataset.postCategory || '') === catValue) &&
                (!typeValue || (card.dataset.postType || 'article') === typeValue) &&
                (!onlySaved || window.SiteLibrary.bookmarked(card.dataset.postId));
            card.hidden = !matched;
            if (matched) visible += 1;
        });
        if (count) count.textContent = visible;
        var empty = document.getElementById('postSearchEmpty');
        if (empty) {
            empty.hidden = (!query && !tagValue && !catValue && !typeValue && !onlySaved) || visible > 0 || container.dataset.postsLoaded !== '1';
            var message = empty.querySelector('p');
            if (message) message.textContent = onlySaved ? '当前条件下没有收藏的帖子，可以打开帖子后点击收藏。' : '没有找到匹配的帖子，试试其他关键词、分类或标签。';
        }
    }
    function initPostFilters(posts) {
        var search = document.querySelector('.archive-search');
        if (!search || document.getElementById('postTagFilter')) return;
        var filters = document.createElement('div'); filters.className = 'post-extra-filters';
        var cats = Array.from(new Set(posts.map(function (p) { return String(p.category || '').trim(); }).filter(Boolean))).sort();
        filters.innerHTML =
            '<div class="post-type-pills" id="postTypeFilter" role="group" aria-label="按内容形态筛选">' +
                '<button type="button" data-post-type-filter="" aria-pressed="true">全部</button>' +
                '<button type="button" data-post-type-filter="article" aria-pressed="false">长文</button>' +
                '<button type="button" data-post-type-filter="moment" aria-pressed="false">轻动态</button>' +
                '<button type="button" data-post-type-filter="note" aria-pressed="false">笔记</button>' +
            '</div>' +
            (cats.length ? '<select id="postCategoryFilter" aria-label="按文章分类筛选"><option value="">全部分类</option></select>' : '') +
            '<select id="postTagFilter" aria-label="按帖子标签筛选"><option value="">所有标签</option></select>' +
            '<button id="postBookmarkFilter" type="button" aria-pressed="false">只看收藏</button>' +
            '<span class="feature-status">收藏保存在当前浏览器</span>';
        search.after(filters);
        var catSelect = filters.querySelector('#postCategoryFilter');
        if (catSelect) {
            cats.forEach(function (c) {
                var opt = document.createElement('option'); opt.value = c; opt.textContent = c; catSelect.appendChild(opt);
            });
            catSelect.addEventListener('change', filterPosts);
        }
        var select = filters.querySelector('#postTagFilter');
        Array.from(new Set(posts.flatMap(function (post) { return Array.isArray(post.tags) ? post.tags : []; }))).sort().forEach(function (tag) {
            var option = document.createElement('option'); option.value = tag; option.textContent = '#' + tag; select.appendChild(option);
        });
        select.addEventListener('change', filterPosts);
        filters.querySelectorAll('[data-post-type-filter]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                filters.querySelectorAll('[data-post-type-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
                filterPosts();
            });
        });
        filters.querySelector('#postBookmarkFilter').addEventListener('click', function (event) {
            var button = event.currentTarget; button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true')); filterPosts();
        });
    }
    document.addEventListener('sitebookmarkchange', filterPosts);
    function initPostSearch() {
        var input = document.getElementById('postSearch');
        if (!input || input.dataset.searchReady === '1') return;
        input.dataset.searchReady = '1';
        input.addEventListener('input', filterPosts);
        var clear = document.getElementById('postSearchClear');
        if (clear) clear.addEventListener('click', function () {
            input.value = '';
            var tag = document.getElementById('postTagFilter'); if (tag) tag.value = '';
            var cat = document.getElementById('postCategoryFilter'); if (cat) cat.value = '';
            var typeBar = document.getElementById('postTypeFilter');
            if (typeBar) typeBar.querySelectorAll('[data-post-type-filter]').forEach(function (b, idx) { b.setAttribute('aria-pressed', String(idx === 0)); });
            var saved = document.getElementById('postBookmarkFilter'); if (saved) saved.setAttribute('aria-pressed', 'false');
            filterPosts(); input.focus();
        });
    }

    function fileAsDataUrl(file) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function initMessageForm() {
        var form = document.getElementById('emailReplyForm');
        var fileInput = document.getElementById('emailImageFile');
        var upload = document.getElementById('emailImageUpload');
        var placeholder = document.getElementById('emailImagePlaceholder');
        var preview = document.getElementById('emailImagePreview');
        var previewImage = document.getElementById('emailImagePreviewImg');
        var remove = document.getElementById('emailImageRemove');
        var status = document.getElementById('messageStatus');
        var selectedFile = null;
        if (!form || form.dataset.messageReady === '1') return;
        form.dataset.messageReady = '1';
        var draftKey = 'contactMessageDraft';
        var draftOptKey = 'contactDraftEnabled';
        var draftOptIn = document.getElementById('draftOptIn');
        var draftStatus = document.getElementById('draftStatus');
        var draftClear = document.getElementById('draftClear');
        var draftTimer;
        try {
            if (draftOptIn) draftOptIn.checked = localStorage.getItem(draftOptKey) === '1';
        } catch (error) {}
        function isDraftEnabled() {
            return !!(draftOptIn && draftOptIn.checked);
        }
        function saveDraft() {
            clearTimeout(draftTimer);
            try {
                if (!isDraftEnabled()) {
                    localStorage.removeItem(draftKey);
                    if (draftStatus) draftStatus.textContent = '默认不保存本地草稿 · 可勾选暂存';
                    return;
                }
                var draft = { name: form.elements.name.value, email: form.elements.from.value, message: form.elements.message.value };
                if (draft.name || draft.email || draft.message) localStorage.setItem(draftKey, JSON.stringify(draft));
                else localStorage.removeItem(draftKey);
                if (draftStatus) draftStatus.textContent = draft.name || draft.email || draft.message ? '草稿已暂存在此浏览器 · 发送后自动清除' : '已开启本地草稿暂存（不含图片）';
            } catch (error) { if (draftStatus) draftStatus.textContent = '此浏览器无法保存草稿'; }
        }
        if (draftOptIn) {
            draftOptIn.addEventListener('change', function () {
                try {
                    if (draftOptIn.checked) localStorage.setItem(draftOptKey, '1');
                    else { localStorage.removeItem(draftOptKey); localStorage.removeItem(draftKey); }
                } catch (e) {}
                saveDraft();
            });
        }
        try {
            if (isDraftEnabled()) {
                var draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
                if (draft && typeof draft === 'object') {
                    [['name', 'name'], ['from', 'email'], ['message', 'message']].forEach(function (pair) {
                        if (typeof draft[pair[1]] === 'string') form.elements[pair[0]].value = draft[pair[1]].slice(0, form.elements[pair[0]].maxLength);
                    });
                    if (draftStatus) draftStatus.textContent = '已恢复上次未发送的草稿 · 图片需重新选择';
                }
            } else {
                localStorage.removeItem(draftKey);
            }
        } catch (error) {}
        form.addEventListener('input', function () { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); });
        document.addEventListener('globalpagebeforechange', function () { if (form.isConnected) saveDraft(); });
        window.addEventListener('pagehide', saveDraft);
        if (draftClear) draftClear.addEventListener('click', function () { form.elements.name.value = ''; form.elements.from.value = ''; form.elements.message.value = ''; saveDraft(); });

        if (upload && fileInput) {
            upload.addEventListener('click', function (event) { if (event.target !== fileInput && !event.target.closest('.email-image-remove')) fileInput.click(); });
            upload.addEventListener('keydown', function (event) { if (event.target === upload && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); fileInput.click(); } });
        }
        if (fileInput) fileInput.addEventListener('change', function () {
            var file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (file.size > 2 * 1024 * 1024 || !/^image\/(jpeg|png|gif|webp)$/.test(file.type)) { status.textContent = '请选择不超过 2MB 的 JPG、PNG、GIF 或 WebP 图片。'; fileInput.value = ''; return; }
            selectedFile = file;
            fileAsDataUrl(file).then(function (url) {
                if (selectedFile !== file) return;
                previewImage.src = url; preview.hidden = false; placeholder.style.display = 'none';
                status.textContent = '图片已添加，发送留言时会一并上传。';
                if (remove) remove.focus();
            }).catch(function () { selectedFile = null; status.textContent = '图片读取失败，请重新选择。'; });
        });
        if (remove) remove.addEventListener('click', function (event) {
            event.stopPropagation(); selectedFile = null; fileInput.value = ''; preview.hidden = true; previewImage.removeAttribute('src'); placeholder.style.display = '';
        });

        form.addEventListener('submit', function (event) {
            event.preventDefault();
            var button = form.querySelector('.email-submit');
            if (button.disabled) return;
            var payload = { name: form.elements.name.value.trim(), email: form.elements.from.value.trim(), message: form.elements.message.value.trim() };
            if (!payload.name || !payload.email || !payload.message) return;
            button.disabled = true;
            button.textContent = '发送中...';
            (selectedFile ? fileAsDataUrl(selectedFile) : Promise.resolve('')).then(function (image) {
                if (image) payload.image = image;
                return api('save_message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            }).then(function (result) {
                if (!result || !result.success) throw new Error(result && result.message || '发送失败');
                form.reset(); selectedFile = null; preview.hidden = true; placeholder.style.display = ''; previewImage.removeAttribute('src');
                saveDraft();
                status.textContent = result.message || '留言发送成功';
            }).catch(function (error) { status.textContent = error.message || '发送失败，请稍后重试'; }).then(function () { button.disabled = false; button.textContent = '发送留言'; });
        });
    }

    function formatTime(value) {
        var date = new Date(String(value || '').replace(' ', 'T'));
        if (isNaN(date.getTime())) return '';
        return date.toLocaleDateString('zh-CN');
    }

    function renderReplies(container, replies) {
        container.textContent = '';
        if (!replies.length) { container.innerHTML = '<div class="replies-empty"><p>暂无回复内容</p></div>'; return; }
        replies.forEach(function (reply) {
            var item = document.createElement('article');
            item.className = 'reply-item';
            var header = document.createElement('div');
            header.className = 'reply-header';
            var avatar = document.createElement('div');
            avatar.className = 'reply-avatar';
            avatar.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/></svg>';
            var meta = document.createElement('div');
            meta.className = 'reply-meta';
            var name = document.createElement('div'); name.className = 'reply-name'; name.textContent = reply.name || '匿名';
            var time = document.createElement('div'); time.className = 'reply-time'; time.textContent = formatTime(reply.reply_time) + (reply.email_masked ? ' · ' + reply.email_masked : '');
            meta.appendChild(name); meta.appendChild(time); header.appendChild(avatar); header.appendChild(meta);
            var badge = document.createElement('span'); badge.className = 'reply-badge'; badge.textContent = '已回复'; header.appendChild(badge); item.appendChild(header);
            var content = document.createElement('div'); content.className = 'reply-content';
            if (reply.message_preview) {
                var user = document.createElement('div'); user.className = 'reply-user'; user.textContent = '用户：' + reply.message_preview;
                content.appendChild(user);
            }
            var admin = document.createElement('div'); admin.className = 'reply-admin'; admin.textContent = '站长回复：' + (reply.reply_preview || '');
            content.appendChild(admin); item.appendChild(content); container.appendChild(item);
        });
    }

    function loadReplies() {
        var container = document.getElementById('repliesList');
        clearTimeout(replyTimer);
        if (!container || document.hidden || container.dataset.repliesLoading === '1') return;
        container.dataset.repliesLoading = '1';
        api('get_replies').then(function (result) { renderReplies(container, Array.isArray(result.data) ? result.data : []); }).catch(function () {
            container.innerHTML = '<div class="load-error"><p>回复暂时无法读取。</p><button type="button">重新加载</button></div>';
            container.querySelector('button').addEventListener('click', loadReplies);
        }).finally(function () {
            delete container.dataset.repliesLoading;
            if (container.isConnected && !document.hidden) replyTimer = window.setTimeout(loadReplies, 30000);
        });
    }

    function initContacts() {
        var contact = window.__globalSiteContent && window.__globalSiteContent.contact;
        var visibleCount = 0;
        if (contact) document.querySelectorAll('[data-contact]').forEach(function (row) {
            var type = row.getAttribute('data-contact');
            var enabled = contact['show_' + type] !== false;
            var value = enabled && typeof contact[type] === 'string' ? contact[type].trim() : '';
            row.hidden = !enabled || !value;
            if (!row.hidden) visibleCount++;
            var text = row.querySelector('[data-contact-value]');
            var button = row.querySelector('[data-contact-copy]');
            if (text) text.textContent = value || '暂未提供';
            if (button) { button.setAttribute('data-contact-copy', value); button.disabled = !value; }
            if (text && text.tagName === 'A') {
                if (type === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) text.href = 'mailto:' + value;
                else if (type === 'github') {
                    var ghHandle = value.trim().replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/^@/, '').replace(/\/+$/, '');
                    if (/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(ghHandle)) text.href = 'https://github.com/' + ghHandle;
                    else text.removeAttribute('href');
                }
                else text.removeAttribute('href');
            }
        });
        var commsCol = document.getElementById('commsContact');
        var divider = document.querySelector('.comms-divider');
        if (commsCol && contact) commsCol.hidden = visibleCount === 0;
        if (divider && contact) divider.hidden = visibleCount === 0;
        document.querySelectorAll('[data-contact-copy]').forEach(function (button) {
            if (button.dataset.copyReady === '1') return;
            button.dataset.copyReady = '1';
            button.addEventListener('click', function () {
                var value = button.getAttribute('data-contact-copy');
                var status = document.getElementById('contactCopyStatus');
                if (!navigator.clipboard || !window.isSecureContext) {
                    if (status) status.textContent = '请长按或选中文字进行复制。';
                    return;
                }
                navigator.clipboard.writeText(value).then(function () {
                    if (status) status.textContent = '已复制：' + value;
                    button.textContent = '已复制';
                    setTimeout(function () { button.textContent = '复制'; }, 1800);
                }).catch(function () { if (status) status.textContent = '复制未完成，请选中文字进行复制。'; });
            });
        });
    }

    function init() {
        initPostViews();
        loadPosts();
        initPostSearch();
        initMessageForm();
        initContacts();
        loadReplies();
    }
    document.addEventListener('globalpagebeforechange', function () { clearTimeout(replyTimer); });
    document.addEventListener('sitecontentready', initContacts);
    document.addEventListener('visibilitychange', function () { if (document.hidden) clearTimeout(replyTimer); else loadReplies(); });
    document.addEventListener('globalpagechange', function () { init(); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

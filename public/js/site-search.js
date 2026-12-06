(function () {
    'use strict';
    if (window.__siteSearchReady) return;
    window.__siteSearchReady = true;
    var documents = [];
    var dialog;
    var loaded = false;
    var type = 'all';
    var selectedTag = '';
    var loading = false;
    function build(data) {
        var output = [];
        (data.posts || []).forEach(function (post) {
            output.push({ type: 'post', title: post.title || '无标题', body: window.SiteLibrary.text(post.content),
                description: post.subtitle || '', tags: Array.isArray(post.tags) ? post.tags : [], url: window.SiteLibrary.postUrl(post.id) });
        });
        (data.albums || []).forEach(function (album) {
            var url = 'photowall.html?album=' + encodeURIComponent(album.id);
            var nodes = Array.isArray(album.timeline) ? album.timeline : [];
            output.push({ type: 'album', title: album.title || '相册', body: [album.description, album.date].concat(nodes.map(function (node) {
                return [node.title, node.description, node.date].join(' ');
            })).join(' '), tags: [], url: url });
            var photos = nodes.reduce(function (all, node) {
                return all.concat((node.photos || []).map(function (photo) { return { photo: photo, node: node }; }));
            }, []).concat((album.photos || []).map(function (photo) { return { photo: photo, node: {} }; }));
            photos.forEach(function (entry, index) {
                var caption = String(entry.photo.caption || '').trim();
                if (/^(photo_[a-f0-9]+|[a-f0-9]{24,}|\d{8,})$/i.test(caption)) caption = '';
                output.push({ type: 'photo', title: caption || album.title + ' · 第 ' + (index + 1) + ' 张',
                    body: [album.title, caption, entry.node.title, entry.node.description, entry.node.date].join(' '),
                    tags: [], url: url + '&photo=' + index });
            });
        });
        return output;
    }
    function close() {
        if (!dialog) return;
        dialog.classList.remove('is-open');
        window.SiteUX.closeDialog(dialog);
    }
    function snippet(item, query) {
        var source = item.description || item.body;
        var first = query.trim().split(/\s+/)[0] || '';
        var start = first ? source.toLowerCase().indexOf(first.toLowerCase()) : 0;
        start = Math.max(0, start - 36);
        return (start ? '…' : '') + source.slice(start, start + 130) + (source.length > start + 130 ? '…' : '');
    }
    function render() {
        if (!dialog) return;
        var input = dialog.querySelector('input');
        var query = input.value.trim();
        var words = query.toLowerCase().split(/\s+/).filter(Boolean);
        var results = dialog.querySelector('.site-search-results');
        results.textContent = '';
        var matches = documents.filter(function (item) {
            var haystack = [item.title, item.body, item.description].concat(item.tags).join(' ').toLowerCase();
            return (type === 'all' || item.type === type) && (!selectedTag || item.tags.includes(selectedTag)) &&
                words.every(function (word) { return haystack.includes(word); });
        }).sort(function (a, b) {
            return Number(b.title.toLowerCase().includes(query.toLowerCase())) - Number(a.title.toLowerCase().includes(query.toLowerCase()));
        });
        dialog.querySelector('.site-search-count').textContent = loaded ? '找到 ' + matches.length + ' 项内容' : '正在读取公开内容…';
        if (!loaded) return;
        if (!matches.length) { results.innerHTML = '<p class="feature-empty">没有找到内容，试试其他关键词或标签。</p>'; return; }
        matches.slice(0, 80).forEach(function (item) {
            var link = document.createElement('a'); link.href = item.url; link.className = 'site-search-result';
            var badge = document.createElement('span'); badge.className = 'result-type';
            badge.textContent = { post: '帖子', album: '相册', photo: '照片' }[item.type];
            var title = document.createElement('strong'); window.SiteLibrary.highlight(title, item.title, query);
            var description = document.createElement('p'); window.SiteLibrary.highlight(description, snippet(item, query), query);
            link.append(badge, title, description); results.appendChild(link);
        });
        if (matches.length > 80) {
            var hint = document.createElement('p'); hint.className = 'feature-empty'; hint.textContent = '先展示前 80 项，输入更多关键词可以缩小范围。'; results.appendChild(hint);
        }
    }
    function loadIndex() {
        if (loaded || loading) return;
        loading = true;
        window.SiteLibrary.load().then(function (data) {
            documents = build(data); loaded = true;
            var select = dialog.querySelector('select');
            var tags = Array.from(new Set(documents.flatMap(function (item) { return item.tags; }))).sort();
            tags.forEach(function (tag) { var option = document.createElement('option'); option.value = tag; option.textContent = '#' + tag; select.appendChild(option); });
            render();
        }).catch(function (error) {
            var results = dialog.querySelector('.site-search-results'); results.textContent = '';
            var message = document.createElement('p'); message.textContent = error.message;
            var retry = document.createElement('button'); retry.className = 'feature-button'; retry.textContent = '重新加载'; retry.addEventListener('click', loadIndex);
            results.append(message, retry); dialog.querySelector('.site-search-count').textContent = '读取失败';
        }).finally(function () { loading = false; });
    }
    function open() {
        if (!dialog) {
            dialog = document.createElement('div'); dialog.className = 'feature-overlay';
            dialog.innerHTML = '<section class="feature-dialog site-search-dialog" role="dialog" aria-modal="true" aria-labelledby="siteSearchTitle">' +
                '<header class="feature-dialog-head"><h2 id="siteSearchTitle">搜索整个网站</h2><button type="button" class="feature-close" aria-label="关闭全站搜索">×</button></header>' +
                '<label class="site-search-input"><span class="sr-only">搜索关键词</span><input type="search" placeholder="搜索帖子正文、标签、相册或照片…" autocomplete="off"></label>' +
                '<div class="feature-filters"><button type="button" data-type="all" aria-pressed="true">全部</button><button type="button" data-type="post" aria-pressed="false">帖子</button><button type="button" data-type="album" aria-pressed="false">相册</button><button type="button" data-type="photo" aria-pressed="false">照片</button><select aria-label="筛选帖子标签"><option value="">所有标签</option></select></div>' +
                '<p class="site-search-count" role="status" aria-live="polite"></p><div class="site-search-results"></div></section>';
            document.body.appendChild(dialog);
            dialog.querySelector('input').addEventListener('input', render);
            dialog.querySelector('select').addEventListener('change', function (event) { selectedTag = event.target.value; render(); });
            dialog.addEventListener('click', function (event) {
                if (event.target === dialog || event.target.closest('.feature-close')) close();
                var filter = event.target.closest('[data-type]');
                if (filter) {
                    type = filter.dataset.type;
                    var tags = dialog.querySelector('select');
                    tags.disabled = type === 'album' || type === 'photo';
                    if (tags.disabled) { selectedTag = ''; tags.value = ''; }
                    dialog.querySelectorAll('[data-type]').forEach(function (button) { button.setAttribute('aria-pressed', String(button === filter)); });
                    render();
                }
            });
        }
        dialog.classList.add('is-open');
        window.SiteUX.openDialog(dialog, close, dialog.querySelector('input'));
        render(); loadIndex();
    }
    function init() {
        var nav = document.querySelector('.xh-top-nav-inner');
        if (!nav || document.getElementById('siteSearchToggle')) return;
        var button = document.createElement('button'); button.id = 'siteSearchToggle'; button.type = 'button';
        button.className = 'site-search-toggle'; button.title = '全站搜索（Ctrl / ⌘ + K）';
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><span>搜索</span>';
        button.addEventListener('click', open);
        nav.insertBefore(button, document.getElementById('audioVisualizerToggle') || document.getElementById('topNavToggle'));
    }
    document.addEventListener('keydown', function (event) {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
    });
    document.addEventListener('globalpagebeforechange', close);
    document.addEventListener('globalpagechange', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

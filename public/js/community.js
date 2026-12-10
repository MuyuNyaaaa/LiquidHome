(function () {
    'use strict';
    if (window.__communityReady) return;
    window.__communityReady = true;
    function init() {
        var form = document.getElementById('wallForm');
        if (!form) return;
        if (form.dataset.ready === '1') {
            if (typeof form.__wallReload === 'function') form.__wallReload();
            return;
        }
        form.dataset.ready = '1';
        var feed = document.getElementById('wallFeed');
        var status = document.getElementById('wallStatus');
        var token = '';
        var items = [];
        var loading = false;
        var draft = window.SiteLibrary.read('siteWallDraft', null);
        if (draft && typeof draft === 'object' && draft.public === true) {
            form.elements.name.value = String(draft.name || '').slice(0, 50);
            form.elements.message.value = String(draft.message || '').slice(0, 1000);
            form.elements.public.checked = true;
        }
        function saveDraft() {
            if (!form.elements.public.checked) {
                try { localStorage.removeItem('siteWallDraft'); } catch (e) {}
                return;
            }
            window.SiteLibrary.write('siteWallDraft', { name: form.elements.name.value, message: form.elements.message.value, public: true });
        }
        form.addEventListener('input', saveDraft);
        form.elements.public.addEventListener('change', saveDraft);
        function request(action, body) {
            return window.SiteUX.fetchJson('admin/community.php?action=' + action, body ? {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wall-Token': token }, body: JSON.stringify(body)
            } : undefined);
        }
        function card(item) {
            var element = document.createElement('article'); element.className = 'wall-card feature-surface'; element.dataset.wallId = item.id;
            var head = document.createElement('header'); head.className = 'wall-card-head';
            var name = document.createElement('strong'); name.textContent = item.name;
            if (item.pinned) { var pin = document.createElement('span'); pin.className = 'wall-pin'; pin.textContent = '置顶'; name.appendChild(pin); }
            var date = document.createElement('time'); date.dateTime = item.time;
            var parsed = new Date(item.time); date.textContent = isNaN(parsed) ? '' : parsed.toLocaleDateString('zh-CN');
            head.append(name, date);
            var message = document.createElement('p'); message.className = 'wall-message'; message.textContent = item.message;
            element.append(head, message);
            if (item.reply) {
                var reply = document.createElement('div'); reply.className = 'wall-reply';
                var replyTitle = document.createElement('strong'); replyTitle.textContent = '站长回复';
                var replyBody = document.createElement('p'); replyBody.textContent = item.reply; reply.append(replyTitle, replyBody); element.appendChild(reply);
            }
            var reactions = document.createElement('div'); reactions.className = 'wall-reactions';
            var rxMap = item.reactions || {};
            [['heart', '♡', '喜欢'], ['hug', '☻', '抱抱'], ['sparkles', '✦', '赞']].forEach(function (entry) {
                var button = document.createElement('button'); button.type = 'button'; button.dataset.emoji = entry[0];
                button.setAttribute('aria-label', entry[2] + '（' + Number(rxMap[entry[0]] || 0) + '）'); button.setAttribute('aria-pressed', String((item.my_reactions || []).includes(entry[0])));
                button.textContent = entry[1] + ' ' + Number(rxMap[entry[0]] || 0); reactions.appendChild(button);
            });
            element.appendChild(reactions); return element;
        }
        function render() {
            feed.textContent = '';
            if (!items.length) { feed.innerHTML = '<p class="feature-empty feature-surface">墙上还没有公开留言。写下第一句话吧。</p>'; return; }
            items.forEach(function (item) { feed.appendChild(card(item)); });
        }
        function load() {
            if (loading) return;
            loading = true;
            feed.setAttribute('aria-busy', 'true');
            request('list').then(function (result) { token = result.token || ''; items = result.data || []; render(); })
                .catch(function (error) {
                    feed.textContent = '';
                    var message = document.createElement('p'); message.className = 'feature-empty'; message.textContent = error.message;
                    var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'feature-button'; retry.textContent = '重新加载'; retry.addEventListener('click', load);
                    feed.append(message, retry);
                }).finally(function () { loading = false; feed.removeAttribute('aria-busy'); });
        }
        form.addEventListener('submit', function (event) {
            event.preventDefault();
            if (!token) { status.textContent = '正在连接留言墙，请稍后再试。'; load(); return; }
            var submit = form.querySelector('[type="submit"]'); submit.disabled = true;
            status.textContent = '正在发送…';
            request('submit', { name: form.elements.name.value.trim(), message: form.elements.message.value.trim(),
                public: form.elements.public.checked, website: form.elements.website.value })
                .then(function (result) {
                    form.elements.message.value = ''; saveDraft(); status.textContent = result.message;
                }).catch(function (error) { status.textContent = error.message; })
                .finally(function () { submit.disabled = false; });
        });
        feed.addEventListener('click', function (event) {
            var button = event.target.closest('[data-emoji]');
            if (!button) return;
            var element = button.closest('[data-wall-id]');
            var index = items.findIndex(function (item) { return item.id === element.dataset.wallId; });
            if (index < 0) return;
            element.querySelectorAll('button').forEach(function (control) { control.disabled = true; });
            request('react', { id: element.dataset.wallId, emoji: button.dataset.emoji }).then(function (result) {
                items[index] = result.data;
                var replacement = card(result.data); element.replaceWith(replacement);
                var replacementButton = replacement.querySelector('[data-emoji="' + button.dataset.emoji + '"]');
                if (replacementButton) replacementButton.focus({ preventScroll: true });
            }).catch(function (error) {
                status.textContent = error.message; element.querySelectorAll('button').forEach(function (control) { control.disabled = false; });
            });
        });
        document.getElementById('wallRefresh').addEventListener('click', load);
        form.__wallReload = load;
        // 后台改完回到这个页面（含浏览器前进/后退缓存、切回标签页）时重新拉最新留言
        if (!window.__wallVisibilityBound) {
            window.__wallVisibilityBound = true;
            window.addEventListener('pageshow', function (event) {
                if (!event.persisted) return;
                var f = document.getElementById('wallForm');
                if (f && typeof f.__wallReload === 'function') f.__wallReload();
            });
            document.addEventListener('visibilitychange', function () {
                if (document.hidden) return;
                var f = document.getElementById('wallForm');
                if (f && typeof f.__wallReload === 'function') f.__wallReload();
            });
        }
        load();
    }
    document.addEventListener('globalpagechange', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

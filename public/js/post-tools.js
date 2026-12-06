(function () {
    'use strict';
    if (window.PostTools) return;
    var dialog;
    var flushReading = null;
    function close() {
        if (flushReading) { flushReading(); flushReading = null; }
        if (!dialog) return;
        dialog.classList.remove('is-open'); window.SiteUX.closeDialog(dialog);
    }
    function drawWrapped(ctx, value, x, y, width, height, maxLines) {
        var chars = Array.from(String(value || ''));
        var line = ''; var lines = 0;
        for (var i = 0; i < chars.length; i++) {
            if (ctx.measureText(line + chars[i]).width > width && line) {
                ctx.fillText(line, x, y + lines * height); lines++; line = '';
                if (lines >= maxLines - 1) {
                    line = chars.slice(i).join('');
                    while (line && ctx.measureText(line + '…').width > width) line = line.slice(0, -1);
                    ctx.fillText(line + '…', x, y + lines * height); return;
                }
            }
            line += chars[i];
        }
        if (line) ctx.fillText(line, x, y + lines * height);
    }
    function shareCard(post) {
        return Promise.resolve(document.fonts && document.fonts.ready).then(function () {
            var canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 630;
            var ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('浏览器无法生成分享卡片。');
            var background = ctx.createLinearGradient(0, 0, 1200, 630);
            background.addColorStop(0, '#8a5b7f'); background.addColorStop(1, '#2d213c');
            ctx.fillStyle = background; ctx.fillRect(0, 0, 1200, 630);
            ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(46, 46, 1108, 538);
            ctx.strokeStyle = 'rgba(239,189,255,.25)'; ctx.strokeRect(46, 46, 1108, 538);
            ctx.font = '24px sans-serif'; ctx.fillStyle = '#efbdff'; ctx.fillText(((window.__globalSiteContent && window.__globalSiteContent.site_name) || 'LiquidHome') + ' · 帖子与动态', 82, 108);
            ctx.fillStyle = '#fff'; ctx.font = 'bold 52px sans-serif';
            drawWrapped(ctx, post.title || '无标题', 82, 194, 1020, 72, 3);
            ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = '25px sans-serif';
            drawWrapped(ctx, post.subtitle || window.SiteLibrary.text(post.content), 82, 420, 1020, 38, 2);
            ctx.fillStyle = '#efbdff'; ctx.font = '20px sans-serif';
            drawWrapped(ctx, window.SiteLibrary.postUrl(post.id), 82, 552, 1020, 24, 1);
            return new Promise(function (resolve, reject) {
                canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('分享卡片生成失败。')); }, 'image/png');
            });
        }).then(function (blob) { window.SiteLibrary.download(blob, '帖子分享卡-' + String(post.id).replace(/[^a-z0-9_-]/gi, '') + '.png'); });
    }
    function render(post, parent, scrollElement) {
        parent.textContent = '';
        var tools = document.createElement('div'); tools.className = 'post-tools';
        var bookmark = document.createElement('button'); bookmark.type = 'button';
        function syncBookmark() {
            var saved = window.SiteLibrary.bookmarked(post.id);
            bookmark.textContent = saved ? '已收藏' : '收藏帖子'; bookmark.setAttribute('aria-pressed', String(saved));
        }
        bookmark.addEventListener('click', function () { window.SiteLibrary.toggleBookmark(post.id); syncBookmark(); });
        syncBookmark();
        var copy = document.createElement('button'); copy.type = 'button'; copy.textContent = '复制链接';
        var image = document.createElement('button'); image.type = 'button'; image.textContent = '生成分享卡';
        var resume = document.createElement('button'); resume.type = 'button';
        var saved = window.SiteLibrary.progress(post.id);
        resume.textContent = saved.ratio >= .98 ? '已读完 · 从头阅读' : '继续上次阅读';
        resume.hidden = saved.ratio < .01;
        var status = document.createElement('p'); status.className = 'post-tool-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
        tools.append(bookmark, copy, image, resume, status);
        var line = document.createElement('div'); line.className = 'post-reading-line';
        var label = document.createElement('span'); label.textContent = '阅读位置自动保存在此浏览器';
        var meter = document.createElement('progress'); meter.max = 1; meter.value = 0; meter.setAttribute('aria-label', '帖子阅读进度');
        line.append(label, meter);
        var content = document.createElement('div'); content.className = 'post-reader-content';
        var sanitizedHtml = window.SiteLibrary.safeHtml(post.content || '<p>暂无正文</p>');
        var pager = null;
        if (post.novel_mode) {
            var charsLimit = Math.max(300, Math.min(10000, Number(post.chars_per_page) || 1800));
            var tmpWrap = document.createElement('div');
            tmpWrap.innerHTML = sanitizedHtml;
            var blocks = Array.from(tmpWrap.childNodes).filter(function (n) {
                return n.nodeType !== 3 || n.textContent.trim();
            });
            var pages = [];
            var currentNodes = [];
            var currentLen = 0;
            blocks.forEach(function (node) {
                var len = (node.textContent || '').trim().length;
                if (currentNodes.length && currentLen + len > charsLimit) {
                    pages.push(currentNodes);
                    currentNodes = [];
                    currentLen = 0;
                }
                currentNodes.push(node.cloneNode(true));
                currentLen += len;
            });
            if (currentNodes.length) pages.push(currentNodes);
            if (pages.length > 1) {
                var pageIndex = 0;
                pager = document.createElement('div'); pager.className = 'post-reader-pager';
                var prevPage = document.createElement('button'); prevPage.type = 'button'; prevPage.textContent = '上一页';
                var pageInfo = document.createElement('span'); pageInfo.className = 'post-reader-page-info';
                var nextPage = document.createElement('button'); nextPage.type = 'button'; nextPage.textContent = '下一页';
                pager.append(prevPage, pageInfo, nextPage);
                function renderNovelPage(idx, scrollTop) {
                    pageIndex = Math.max(0, Math.min(pages.length - 1, idx));
                    content.textContent = '';
                    pages[pageIndex].forEach(function (n) { content.appendChild(n.cloneNode(true)); });
                    pageInfo.textContent = '第 ' + (pageIndex + 1) + ' / ' + pages.length + ' 页';
                    prevPage.disabled = pageIndex <= 0;
                    nextPage.disabled = pageIndex >= pages.length - 1;
                    if (scrollTop) {
                        if (scrollElement) scrollElement.scrollTop = 0;
                        else content.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                }
                prevPage.addEventListener('click', function () { renderNovelPage(pageIndex - 1, true); });
                nextPage.addEventListener('click', function () { renderNovelPage(pageIndex + 1, true); });
                renderNovelPage(0, false);
            } else {
                content.innerHTML = sanitizedHtml;
            }
        } else {
            content.innerHTML = sanitizedHtml;
        }
        parent.append(tools, line, content);
        if (pager) parent.append(pager);
        copy.addEventListener('click', function () {
            window.SiteLibrary.copy(window.SiteLibrary.postUrl(post.id)).then(function () { status.textContent = '帖子链接已复制'; })
                .catch(function (error) { status.textContent = error.message + ' ' + window.SiteLibrary.postUrl(post.id); });
        });
        image.addEventListener('click', function () {
            image.disabled = true; status.textContent = '正在生成分享卡…';
            shareCard(post).then(function () { status.textContent = '分享卡已生成'; })
                .catch(function (error) { status.textContent = error.message; }).finally(function () { image.disabled = false; });
        });
        var scroller = scrollElement || window;
        var timer = null;
        var moved = false;
        function currentRatio() {
            if (scrollElement) {
                var max = scrollElement.scrollHeight - scrollElement.clientHeight;
                return max > 0 ? Math.max(0, Math.min(1, scrollElement.scrollTop / max)) : 1;
            }
            var top = content.getBoundingClientRect().top + window.scrollY;
            var max = Math.max(0, content.offsetHeight - window.innerHeight);
            return max > 0 ? Math.max(0, Math.min(1, (window.scrollY - top) / max)) : 1;
        }
        function save() {
            if (!parent.isConnected) return;
            clearTimeout(timer);
            var ratio = currentRatio(); meter.value = ratio;
            label.textContent = '阅读进度 ' + Math.round(ratio * 100) + '% · 保存在此浏览器';
            if (moved || saved.ratio < .01) window.SiteLibrary.progress(post.id, ratio);
        }
        function onScroll() { moved = true; clearTimeout(timer); timer = setTimeout(save, 250); meter.value = currentRatio(); }
        scroller.addEventListener('scroll', onScroll, { passive: true });
        function cleanup() { save(); scroller.removeEventListener('scroll', onScroll); clearTimeout(timer); }
        resume.addEventListener('click', function () {
            var ratio = saved.ratio >= .98 ? 0 : saved.ratio;
            if (scrollElement) scrollElement.scrollTo({ top: ratio * (scrollElement.scrollHeight - scrollElement.clientHeight), behavior: 'instant' });
            else {
                var top = content.getBoundingClientRect().top + window.scrollY;
                window.scrollTo({ top: top + ratio * Math.max(0, content.offsetHeight - window.innerHeight), behavior: 'instant' });
            }
            moved = true; resume.hidden = true; save();
        });
        return cleanup;
    }
    function open(post) {
        if (flushReading) { flushReading(); flushReading = null; }
        if (!dialog) {
            dialog = document.createElement('div'); dialog.id = 'pagePostLightbox'; dialog.className = 'page-post-lightbox';
            dialog.innerHTML = '<article class="page-post-dialog" role="dialog" aria-modal="true" aria-labelledby="pagePostTitle"><header class="page-post-header"><h2 class="page-post-title" id="pagePostTitle"></h2><button class="page-post-close" type="button" aria-label="关闭帖子">×</button></header><div class="page-post-body"></div></article>';
            document.body.appendChild(dialog);
            dialog.addEventListener('click', function (event) { if (event.target === dialog || event.target.closest('.page-post-close')) close(); });
        }
        dialog.querySelector('.page-post-title').textContent = post.title || '无标题';
        var scroller = dialog.querySelector('.page-post-dialog'); scroller.scrollTop = 0;
        flushReading = render(post, dialog.querySelector('.page-post-body'), scroller);
        dialog.classList.add('is-open'); window.SiteUX.openDialog(dialog, close, dialog.querySelector('.page-post-close'));
    }
    function initStandalone() {
        var parent = document.getElementById('standalonePostContent');
        if (!parent || parent.dataset.loading === '1') return;
        parent.dataset.loading = '1';
        var id = parent.dataset.postId;
        window.SiteUX.fetchJson('admin/public-content.php?action=post&id=' + encodeURIComponent(id)).then(function (result) {
            if (!parent.isConnected) return;
            var cleanup = render(result.data, parent);
            var before = function () {
                cleanup(); document.removeEventListener('globalpagebeforechange', before);
                window.removeEventListener('pagehide', cleanup);
            };
            document.addEventListener('globalpagebeforechange', before);
            window.addEventListener('pagehide', cleanup, { once: true });
        }).catch(function (error) {
            if (!parent.isConnected) return;
            parent.textContent = ''; var message = document.createElement('p'); message.className = 'feature-empty'; message.textContent = error.message;
            var retry = document.createElement('button'); retry.className = 'feature-button'; retry.textContent = '重新加载';
            retry.addEventListener('click', initStandalone); parent.append(message, retry);
        }).finally(function () { delete parent.dataset.loading; });
    }
    window.PostTools = { open: open, close: close, render: render };
    document.addEventListener('globalpagebeforechange', close);
    document.addEventListener('globalpagechange', initStandalone);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initStandalone); else initStandalone();
})();

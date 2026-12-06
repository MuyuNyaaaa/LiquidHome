(function () {
    'use strict';
    if (window.__globalNavReady) return;
    window.__globalNavReady = true;
    var pageCache = new Map();
    var loadedScripts = new Map();
    var currentUrl = new URL(window.location.href);
    var navigationId = 0;
    var pendingController = null;
    var routes = ['index.html', 'posts.html', 'photowall.html', 'favorability.html', 'contact.html', 'community.html', 'post.php'];

    function getRoot(doc) { return doc.querySelector('.page-shell, .container'); }
    function pageKey(url) {
        var value = new URL(url, location.href);
        return value.pathname.replace(/\/$/, '/index.html') + value.search;
    }
    function record(doc) {
        var description = doc.querySelector('meta[name="description"]');
        return { root: getRoot(doc), title: doc.title, className: doc.body.className, description: description ? description.content : '', scroll: 0, document: doc };
    }
    function updateActiveLink(url) {
        var current = url.pathname.split('/').pop() || 'index.html';
        if (current === 'post.php') current = 'posts.html';
        document.querySelectorAll('.xh-nav-link').forEach(function (link) {
            var active = (new URL(link.href).pathname.split('/').pop() || 'index.html') === current;
            link.classList.toggle('is-active', active);
            if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
        });
    }
    Array.prototype.forEach.call(document.querySelectorAll('script[src]'), function (script) {
        loadedScripts.set(new URL(script.src).pathname, Promise.resolve());
    });

    function ensureStyles(doc) {
        var pending = [];
        doc.querySelectorAll('link[rel="stylesheet"][href]').forEach(function (source) {
            var href = new URL(source.getAttribute('href'), currentUrl).href;
            var exists = Array.prototype.some.call(document.querySelectorAll('link[rel="stylesheet"][href]'), function (link) { return link.href === href; });
            if (exists) return;
            pending.push(new Promise(function (resolve, reject) {
                var link = document.createElement('link');
                var timer = setTimeout(function () { link.remove(); reject(new Error('Stylesheet timed out')); }, 15000);
                link.rel = 'stylesheet'; link.href = href;
                link.onload = function () { clearTimeout(timer); resolve(); };
                link.onerror = function () { clearTimeout(timer); link.remove(); reject(new Error('Stylesheet failed')); };
                document.head.appendChild(link);
            }));
        });
        return Promise.all(pending);
    }
    function ensureScripts(doc) {
        var sources = Array.prototype.filter.call(doc.querySelectorAll('script[src]'), function (source) {
            return /\/(?:photo-thumbnails|pages|page-content|favorability|friend-link-icons|main|vrc-status|glass-effects|home-carousel)\.js$/.test(new URL(source.getAttribute('src'), currentUrl).pathname);
        });
        return sources.reduce(function (chain, source) {
            return chain.then(function () {
                var url = new URL(source.getAttribute('src'), currentUrl);
                if (loadedScripts.has(url.pathname)) return loadedScripts.get(url.pathname);
                var pending = new Promise(function (resolve, reject) {
                    var script = document.createElement('script');
                    var timer = setTimeout(function () { reject(new Error('Script timed out')); }, 15000);
                    script.src = url.href;
                    script.onload = function () { clearTimeout(timer); resolve(); };
                    script.onerror = function () { clearTimeout(timer); loadedScripts.delete(url.pathname); reject(new Error('Script failed')); };
                    document.body.appendChild(script);
                });
                loadedScripts.set(url.pathname, pending);
                return pending;
            });
        }, Promise.resolve());
    }
    function showPage(target, next, pushState) {
        var previous = pageCache.get(pageKey(currentUrl));
        if (previous) previous.scroll = window.scrollY;
        document.dispatchEvent(new CustomEvent('globalpagebeforechange'));
        var root = getRoot(document);
        if (!root || !next.root) throw new Error('Missing page');
        if (root !== next.root) root.replaceWith(next.root);
        document.body.className = next.className;
        document.title = next.title;
        var description = document.querySelector('meta[name="description"]');
        if (description) description.content = next.description;
        if (pushState) history.pushState({ globalNavigation: true }, '', target.href);
        currentUrl = target;
        updateActiveLink(target);
        document.getElementById('topNav').classList.remove('is-open');
        document.getElementById('topNavToggle').setAttribute('aria-expanded', 'false');
    }
    async function navigate(href, pushState) {
        var target = new URL(href, location.href);
        var id = ++navigationId;
        if (pendingController) pendingController.abort();
        if (pageKey(target) === pageKey(currentUrl)) {
            document.getElementById('topNav').removeAttribute('aria-busy');
            pendingController = null;
            if (target.hash) {
                var anchor = document.getElementById(decodeURIComponent(target.hash.slice(1)));
                if (anchor) anchor.scrollIntoView();
            }
            return;
        }
        var nav = document.getElementById('topNav');
        nav.setAttribute('aria-busy', 'true');
        var timer;
        try {
            var next = pageCache.get(pageKey(target));
            if (!next) {
                var controller = new AbortController();
                pendingController = controller;
                timer = setTimeout(function () { controller.abort(); }, 15000);
                var response = await fetch(target.href, { headers: { 'X-Requested-With': 'GlobalNavigation' }, signal: controller.signal });
                if (!response.ok) throw new Error('Navigation failed');
                var doc = new DOMParser().parseFromString(await response.text(), 'text/html');
                next = record(doc);
                if (!next.root) throw new Error('Missing page');
                await ensureStyles(doc);
                if (id !== navigationId) return;
                pageCache.set(pageKey(target), next);
            }
            if (id !== navigationId) return;
            var swap = function () {
                showPage(target, next, pushState);
                if (!target.hash) window.scrollTo({ top: pushState ? 0 : next.scroll, behavior: 'instant' });
            };
            // Cross-fade between pages when the browser supports View Transitions (js/glass.js).
            if (window.SiteTransition) await window.SiteTransition(swap); else swap();
            await ensureScripts(next.document);
            if (id !== navigationId) return;
            document.dispatchEvent(new CustomEvent('globalpagechange', { detail: { url: target.href } }));
            var anchor = target.hash && document.getElementById(decodeURIComponent(target.hash.slice(1)));
            if (anchor) anchor.scrollIntoView();
            else window.scrollTo({ top: pushState ? 0 : next.scroll, behavior: 'instant' });
            if (pushState) next.root.focus({ preventScroll: true });
        } catch (error) {
            if (id === navigationId) window.location.assign(target.href);
        } finally {
            clearTimeout(timer);
            if (id === navigationId) { pendingController = null; nav.removeAttribute('aria-busy'); }
        }
    }
    document.addEventListener('click', function (event) {
        var link = event.target.closest && event.target.closest('a.xh-nav-link, a.xh-nav-brand, a[data-global-navigation]');
        if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === '_blank') return;
        var url = new URL(link.href);
        if (url.origin !== location.origin || routes.indexOf(url.pathname.split('/').pop() || 'index.html') === -1) return;
        event.preventDefault();
        navigate(url.href, true);
    });
    window.addEventListener('popstate', function () { navigate(location.href, false); });
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    var initial = record(document);
    // Keep the initial page requirements separate from its changing live document.
    initial.document = document.cloneNode(true);
    pageCache.set(pageKey(currentUrl), initial);
    updateActiveLink(currentUrl);
})();

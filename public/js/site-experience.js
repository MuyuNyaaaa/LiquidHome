(function () {
    'use strict';
    if (window.SiteUX) return;
    var activeDialog = null;
    var systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function readPreference(key) {
        try { return localStorage.getItem(key); } catch (error) { return null; }
    }
    function savePreference(key, value) {
        try { localStorage.setItem(key, value); } catch (error) {}
    }
    var visualizerEnabled = readPreference('siteAudioVisualizer') !== '0';
    function reducedMotion() {
        return systemMotion.matches;
    }
    function syncMotion() {
        var reduced = reducedMotion();
        document.documentElement.classList.toggle('reduce-effects', reduced);
        document.dispatchEvent(new CustomEvent('siteeffectschange', { detail: { reduced: reduced } }));
    }
    function audioVisualizerEnabled() {
        return visualizerEnabled;
    }
    function syncAudioVisualizer() {
        var enabled = audioVisualizerEnabled();
        var button = document.getElementById('audioVisualizerToggle');
        if (button) {
            button.setAttribute('aria-pressed', String(enabled));
            button.textContent = '音阶开关';
            button.title = enabled ? '背景音阶已开启，点击关闭' : '背景音阶已关闭，点击开启';
        }
        document.dispatchEvent(new CustomEvent('siteaudiovisualizerchange', { detail: { enabled: enabled } }));
    }
    function fetchJson(url, options) {
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, 15000);
        return fetch(url, Object.assign({ cache: 'no-store' }, options || {}, { signal: controller.signal }))
            .then(function (response) {
                return response.json().then(function (result) {
                    if (!response.ok || !result || result.success === false) {
                        throw new Error(result && result.message || '读取失败，请稍后重试。');
                    }
                    return result;
                });
            }).catch(function (error) {
                if (error.name === 'AbortError') throw new Error('请求超时，请检查网络后重试。');
                throw error;
            }).finally(function () { clearTimeout(timer); });
    }
    function closeDialog(dialog) {
        if (!activeDialog || activeDialog.element !== dialog) return;
        var state = activeDialog;
        activeDialog = null;
        state.siblings.forEach(function (entry) { entry.element.inert = entry.inert; });
        document.body.style.overflow = state.overflow;
        dialog.setAttribute('aria-hidden', 'true');
        if (state.focus && state.focus.isConnected) state.focus.focus({ preventScroll: true });
    }
    function openDialog(dialog, onClose, initialFocus) {
        if (activeDialog) activeDialog.onClose();
        var previousFocus = document.activeElement;
        var siblings = [];
        var branch = dialog;
        while (branch && branch.parentElement) {
            Array.prototype.forEach.call(branch.parentElement.children, function (element) {
                if (element !== branch && !/^(SCRIPT|STYLE|LINK)$/.test(element.tagName)) {
                    siblings.push({ element: element, inert: element.inert });
                    element.inert = true;
                }
            });
            branch = branch.parentElement;
            if (branch === document.body) break;
        }
        activeDialog = { element: dialog, onClose: onClose, siblings: siblings, focus: previousFocus, overflow: document.body.style.overflow };
        dialog.removeAttribute('aria-hidden');
        document.body.style.overflow = 'hidden';
        var focus = initialFocus || dialog.querySelector('button, a[href], input, [tabindex]');
        if (focus) {
            dialog.getBoundingClientRect();
            focus.focus({ preventScroll: true });
            setTimeout(function () {
                if (activeDialog && activeDialog.element === dialog && !dialog.contains(document.activeElement)) focus.focus({ preventScroll: true });
            }, 0);
        }
    }
    document.addEventListener('keydown', function (event) {
        if (!activeDialog) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            activeDialog.onClose();
            return;
        }
        if (event.key !== 'Tab') return;
        var elements = Array.prototype.filter.call(activeDialog.element.querySelectorAll('button, a[href], input, textarea, select, [tabindex="0"]'), function (element) {
            return !element.disabled && !element.hidden && element.getClientRects().length;
        });
        if (!elements.length) { event.preventDefault(); return; }
        var first = elements[0];
        var last = elements[elements.length - 1];
        if (event.shiftKey && (document.activeElement === first || !activeDialog.element.contains(document.activeElement))) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !activeDialog.element.contains(document.activeElement))) {
            event.preventDefault(); first.focus();
        }
    });
    document.addEventListener('globalpagebeforechange', function () { if (activeDialog) activeDialog.onClose(); });

    function init() {
        var nav = document.querySelector('.xh-top-nav-inner');
        if (nav && !document.getElementById('audioVisualizerToggle')) {
            var button = document.createElement('button');
            button.id = 'audioVisualizerToggle';
            button.type = 'button';
            button.className = 'audio-visualizer-toggle';
            button.addEventListener('click', function () {
                visualizerEnabled = !visualizerEnabled;
                savePreference('siteAudioVisualizer', visualizerEnabled ? '1' : '0');
                syncAudioVisualizer();
            });
            nav.insertBefore(button, document.getElementById('topNavToggle'));
        }
        if (!document.getElementById('backToTop')) {
            var back = document.createElement('button');
            back.id = 'backToTop';
            back.type = 'button';
            back.className = 'back-to-top';
            back.setAttribute('aria-label', '返回顶部');
            back.title = '返回顶部';
            back.textContent = '↑';
            back.hidden = true;
            back.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'instant' : 'smooth' }); });
            document.body.appendChild(back);
            var pending = false;
            window.addEventListener('scroll', function () {
                if (pending) return;
                pending = true;
                requestAnimationFrame(function () { back.hidden = window.scrollY < 400; pending = false; });
            }, { passive: true });
        }
        var root = document.querySelector('.page-shell, .container');
        if (root) { root.id = root.id || 'pageContent'; root.setAttribute('tabindex', '-1'); }
        var skip = document.getElementById('skipLink');
        if (skip && root) skip.href = '#' + root.id;
        syncMotion();
        syncAudioVisualizer();
    }
    window.SiteUX = { fetchJson: fetchJson, openDialog: openDialog, closeDialog: closeDialog, reducedMotion: reducedMotion, audioVisualizerEnabled: audioVisualizerEnabled, readPreference: readPreference, savePreference: savePreference };
    syncMotion();
    systemMotion.addEventListener('change', syncMotion);
    document.addEventListener('globalpagechange', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

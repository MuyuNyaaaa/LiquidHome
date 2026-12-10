/*
 * AI 翻译增强（站点自定义）
 * - 后端接入 AI 时：把页面上仍是中文的文字交给 AI 翻译成当前语言
 * - 后端未接入时：不做任何事，保留 i18n.js 的原有词典翻译
 * - 自定义 UI 文案使用固定翻译，不走 AI
 */
(function () {
    'use strict';
    if (window.__aiI18nReady) return;
    window.__aiI18nReady = true;

    var FIXED = {
        '确认后查看': { en: 'Confirm to view', ja: '確認して表示' },
        '需确认': { en: 'Needs confirmation', ja: '要確認' },
        '确认查看': { en: 'Confirm', ja: '確認する' },
        '先不看': { en: 'Not now', ja: 'あとで' },
        '这本相册需要确认后才能查看里面的照片。': {
            en: 'This album can only be viewed after confirmation.',
            ja: 'このアルバムは確認後に表示されます。'
        },
        '相册简介 / 确认说明': { en: 'Album description / confirm note', ja: 'アルバム説明 / 確認文' },
        '相册简介': { en: 'Album description', ja: 'アルバム説明' },
        '查看前需要确认': { en: 'Confirm before viewing', ja: '表示前に確認' },
        '确认说明': { en: 'Confirm note', ja: '確認文' }
    };

    var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, OPTION: 1, SVG: 1 };
    var CJK = /[\u4e00-\u9fa5]/;
    var orig = new WeakMap();
    var cache = {};
    var langCacheKey = '';
    var aiEnabled = null;
    var timer = 0;
    var running = false;

    function lang() {
        return (window.SiteI18n && window.SiteI18n.getLang()) || document.documentElement.lang || 'zh-CN';
    }

    function readCache(l) {
        try {
            cache = JSON.parse(localStorage.getItem('aiI18nCache:' + l) || '{}') || {};
        } catch (e) { cache = {}; }
        langCacheKey = l;
    }

    function writeCache() {
        try {
            var keys = Object.keys(cache);
            if (keys.length > 800) {
                keys.slice(0, keys.length - 800).forEach(function (k) { delete cache[k]; });
            }
            localStorage.setItem('aiI18nCache:' + langCacheKey, JSON.stringify(cache));
        } catch (e) {}
    }

    function skip(parent) {
        if (!parent || SKIP_TAGS[parent.tagName]) return true;
        return !!(parent.closest && parent.closest('[data-no-translate], .g-title, .xh-nav-brand, #gWeather'));
    }

    function nodes() {
        var out = [];
        if (!document.body) return out;
        var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode: function (n) {
                if (skip(n.parentElement)) return NodeFilter.FILTER_REJECT;
                var t = (n.nodeValue || '').trim();
                if (!t || !CJK.test(t)) return NodeFilter.FILTER_REJECT;
                if (/usr_[0-9a-f-]{16,}/i.test(t) || /^@[\w.\-]{2,}$/.test(t)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        while (walker.nextNode()) out.push(walker.currentNode);
        return out;
    }

    function setText(node, value) {
        if (!orig.has(node)) orig.set(node, node.nodeValue);
        var raw = orig.get(node) || '';
        var lead = (raw.match(/^\s*/) || [''])[0];
        var trail = (raw.match(/\s*$/) || [''])[0];
        node.nodeValue = lead + value + trail;
    }

    function restore() {
        if (!document.body) return;
        var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            var n = walker.currentNode;
            if (orig.has(n)) n.nodeValue = orig.get(n);
        }
    }

    function translateBatch(texts, l) {
        return fetch('admin/ai-translate.php', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lang: l, texts: texts })
        }).then(function (r) { return r.json(); });
    }

    function apply(l) {
        if (running) return;
        running = true;
        try {
            if (l === 'zh-CN') { restore(); return; }
            if (aiEnabled === false) { restore(); return; }

            var list = nodes();
            if (!list.length) return;

            var byText = {};
            list.forEach(function (n) {
                var t = n.nodeValue.trim();
                if (!t) return;
                (byText[t] = byText[t] || []).push(n);
            });

            var need = [];
            Object.keys(byText).forEach(function (t) {
                var fixed = FIXED[t];
                if (fixed && fixed[l]) {
                    byText[t].forEach(function (n) { setText(n, fixed[l]); });
                    return;
                }
                if (cache[t]) {
                    byText[t].forEach(function (n) { setText(n, cache[t]); });
                    return;
                }
                need.push(t);
            });
            if (!need.length) return;

            var chunks = [];
            for (var i = 0; i < need.length; i += 40) chunks.push(need.slice(i, i + 40));

            chunks.forEach(function (chunk) {
                translateBatch(chunk, l).then(function (res) {
                    if (!res || res.enabled === false || !res.data) {
                        if (res && res.enabled === false) aiEnabled = false;
                        return;
                    }
                    aiEnabled = true;
                    Object.keys(res.data).forEach(function (src) {
                        cache[src] = res.data[src];
                        (byText[src] || []).forEach(function (n) { setText(n, res.data[src]); });
                    });
                    writeCache();
                }).catch(function () {});
            });
        } finally {
            running = false;
        }
    }

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(function () { apply(lang()); }, 600);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', schedule);
    } else {
        schedule();
    }
    document.addEventListener('sitelangchange', function (e) {
        readCache((e.detail && e.detail.lang) || lang());
        schedule();
    });
    document.addEventListener('globalpagechange', schedule);

    if ('MutationObserver' in window) {
        new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                if (muts[i].addedNodes && muts[i].addedNodes.length) { schedule(); return; }
            }
        }).observe(document.documentElement, { childList: true, subtree: true });
    }

    readCache(lang());
})();

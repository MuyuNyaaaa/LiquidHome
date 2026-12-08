(function () {
    'use strict';
    if (window.SiteI18n) return;

    var STORAGE_KEY = 'gLang';
    var LANGS = [
        { id: 'zh-CN', short: '中', name: '简体中文', desc: '中文界面' },
        { id: 'en', short: 'EN', name: 'English', desc: 'English' },
        { id: 'ja', short: '日', name: '日本語', desc: '日本語' }
    ];
    var VALID = { 'zh-CN': true, en: true, ja: true };

    var TEXT_MAP = {
        '首页': { en: 'Home', ja: 'ホーム' },
        '帖子': { en: 'Posts', ja: '記事' },
        '帖子与动态': { en: 'Posts & Moments', ja: '記事・つぶやき' },
        '照片墙': { en: 'Photos', ja: '写真' },
        '好感度': { en: 'Affinity', ja: '好感度' },
        '好感度查询': { en: 'Affinity', ja: '好感度' },
        '留言墙': { en: 'Guestbook', ja: '掲示板' },
        '联系': { en: 'Contact', ja: '連絡先' },
        '联系我': { en: 'Contact', ja: '連絡先' },
        '搜索': { en: 'Search', ja: '検索' },
        '搜索全站': { en: 'Search site', ja: 'サイト内検索' },
        '看照片墙': { en: 'View Photos', ja: '写真を見る' },
        '给我留言': { en: 'Leave a Note', ja: 'メッセージ' },
        '公告': { en: 'Notice', ja: 'お知らせ' },
        '关于我': { en: 'About', ja: '自己紹介' },
        '照片': { en: 'Photos', ja: '写真' },
        '最新动态': { en: 'Latest Posts', ja: '最新の記事' },
        '在别处找到我': { en: 'Links', ja: 'リンク' },
        '实时': { en: 'LIVE', ja: 'ライブ' },
        '今日在线': { en: 'Today', ja: '今日' },
        '本次在线': { en: 'Session', ja: '今回' },
        '连接中': { en: 'Connecting', ja: '接続中' },
        'VRChat 连接中…': { en: 'VRChat connecting…', ja: 'VRChat 接続中…' },
        '全部': { en: 'All', ja: 'すべて' },
        '联系方式': { en: 'Contact Info', ja: '連絡方法' },
        '邮件回复': { en: 'Send Message', ja: 'メッセージ送信' },
        '写下你想说的话，我会通过邮箱回复你': { en: 'Write a message and I will reply via email.', ja: 'メッセージを送るとメールでお返事します。' },
        '发送留言': { en: 'Send Message', ja: '送信する' },
        '最近回复': { en: 'Recent Replies', ja: '最近の返信' },
        '加载中...': { en: 'Loading...', ja: '読み込み中...' },
        '写下留言': { en: 'Write a Note', ja: 'メッセージを書く' },
        '墙上的回声': { en: 'Echoes on the Wall', ja: 'みんなのメッセージ' },
        '刷新': { en: 'Refresh', ja: '更新' },
        '返回首页': { en: 'Back Home', ja: 'ホームへ' },
        '← 返回帖子列表': { en: '← Back to Posts', ja: '← 記事一覧へ' },
        '← 返回全部帖子': { en: '← All Posts', ja: '← 記事一覧へ' },
        '隐私保护房间': { en: 'Private World', ja: 'プライベートルーム' },
        '私密空间': { en: 'Private World', ja: 'プライベート空間' },
        '正在读取…': { en: 'Loading…', ja: '読み込み中…' }
    };

    var KEY_DICT = {
        email: { 'zh-CN': '邮箱', en: 'Email', ja: 'メール' },
        wechat: { 'zh-CN': '微信', en: 'WeChat', ja: 'WeChat' },
        copy: { 'zh-CN': '复制', en: 'Copy', ja: 'コピー' },
        copied: { 'zh-CN': '已复制', en: 'Copied', ja: 'コピー済' },
        open: { 'zh-CN': '打开', en: 'Open', ja: '開く' },
        go_wall: { 'zh-CN': '去留言墙', en: 'Open Guestbook', ja: '掲示板へ' },
        wall_cta_hint: { 'zh-CN': '想说点什么？留言墙每条我都会看。', en: 'Want to say hi? Every note is read.', ja: '何か伝えたいことがあれば掲示板へどうぞ。' },
        no_posts: { 'zh-CN': '暂无已公开的动态或文章。', en: 'No public posts yet.', ja: '公開された記事はまだありません。' },
        lang_title: { 'zh-CN': '选择界面语言', en: 'Language', ja: '表示言語' },
        theme_title: { 'zh-CN': '选择界面主题', en: 'Theme Preset', ja: 'テーマ' },
        lang_switched: { 'zh-CN': '语言：简体中文', en: 'Language: English', ja: '言語：日本語' }
    };

    function readStore(k) {
        try { return localStorage.getItem(k); } catch (e) { return null; }
    }
    function writeStore(k, v) {
        try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {}
    }

    function getLang() {
        var saved = readStore(STORAGE_KEY);
        if (saved && VALID[saved]) return saved;
        var def = window.__siteDefaultLang;
        if (def && VALID[def]) return def;
        return 'zh-CN';
    }

    function t(key, fallback) {
        var row = KEY_DICT[key];
        var lang = getLang();
        if (row && row[lang]) return row[lang];
        if (row && row['zh-CN']) return row['zh-CN'];
        if (fallback && TEXT_MAP[fallback] && TEXT_MAP[fallback][lang]) return TEXT_MAP[fallback][lang];
        return fallback != null ? fallback : key;
    }

    function translateValue(raw, lang) {
        var norm = String(raw || '').trim();
        if (!norm) return null;
        var row = TEXT_MAP[norm];
        if (!row) return null;
        return lang === 'zh-CN' ? norm : (row[lang] || norm);
    }

    function applyElementText(el, lang) {
        if (!el) return;
        if (el.dataset.i18nOrig == null) {
            var cur = el.textContent.trim();
            if (TEXT_MAP[cur]) el.dataset.i18nOrig = cur;
        }
        if (el.dataset.i18nOrig != null) {
            var mapped = translateValue(el.dataset.i18nOrig, lang);
            if (mapped !== null) el.textContent = mapped;
        }
    }

    function applyDom(root) {
        var scope = root || document;
        var lang = getLang();
        if (document.documentElement) document.documentElement.lang = lang;

        var selectors = [
            '.xh-nav-link',
            '#siteSearchToggle span',
            '.g-ribbon b',
            '.g-actions a',
            '.g-card-head h2',
            '.g-card-head > a',
            '.g-head-tools > a',
            '.g-live',
            '.g-meter small',
            '.site-footer button[data-g-search]',
            '.page-title',
            '.page-lead',
            '.comms-col-title',
            '.email-subtitle',
            '.email-submit',
            '.replies-card h2',
            '.replies-loading span',
            '.wall-compose h2',
            '#wallForm button[type="submit"]',
            '#wallRefresh',
            '.post-back-pill',
            '.g-theme-popover-title[data-i18n-key]'
        ];
        selectors.forEach(function (sel) {
            scope.querySelectorAll(sel).forEach(function (el) {
                var key = el.getAttribute('data-i18n-key');
                if (key) { el.textContent = t(key, el.textContent); return; }
                applyElementText(el, lang);
            });
        });

        var meText = scope.querySelector('#gMeText');
        if (meText && meText.dataset.i18nOrig == null && TEXT_MAP[meText.textContent.trim()]) {
            meText.dataset.i18nOrig = meText.textContent.trim();
        }
        if (meText && meText.dataset.i18nOrig && meText.textContent.trim() === meText.dataset.i18nOrig) {
            applyElementText(meText, lang);
        }

        var gState = scope.querySelector('#gState');
        if (gState && gState.textContent.trim() === '连接中') applyElementText(gState, lang);

        var codeEl = scope.querySelector('.g-lang-code');
        if (codeEl) {
            var meta = LANGS.find(function (x) { return x.id === lang; });
            codeEl.textContent = meta ? meta.short : '中';
        }
        scope.querySelectorAll('.g-lang-opt').forEach(function (btn) {
            btn.classList.toggle('is-active', btn.dataset.langId === lang);
        });
    }

    function setLang(lang, persist) {
        var next = VALID[lang] ? lang : 'zh-CN';
        if (persist !== false) writeStore(STORAGE_KEY, next);
        applyDom(document);
        document.dispatchEvent(new CustomEvent('sitelangchange', { detail: { lang: next } }));
        return next;
    }

    function syncDefaultLang(defLang) {
        window.__siteDefaultLang = VALID[defLang] ? defLang : 'zh-CN';
        if (!readStore(STORAGE_KEY)) {
            applyDom(document);
            document.dispatchEvent(new CustomEvent('sitelangchange', { detail: { lang: getLang() } }));
        }
    }

    window.SiteI18n = {
        LANGS: LANGS,
        getLang: getLang,
        setLang: setLang,
        syncDefaultLang: syncDefaultLang,
        t: t,
        applyDom: applyDom
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { applyDom(document); });
    } else {
        applyDom(document);
    }
    document.addEventListener('globalpagechange', function () { applyDom(document); });
})();

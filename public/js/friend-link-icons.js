(function () {
    var icons = {
        bilibili: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 3 3 3 3-3"/><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M8 12v3M16 12v3"/></svg>',
        douyin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4v10.2a4.5 4.5 0 1 1-3.7-4.43"/><path d="M14 4c1.15 2.75 3.05 4.35 6 4.6"/></svg>',
        xianyu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12c2.1-4.4 5.25-6.6 9.45-6.6 2.7 0 4.88 1.08 6.55 3.25-1.8 5.3-5.1 8.35-9.9 9.15L4 12Z"/><circle cx="15.8" cy="9.7" r="1"/><path d="M5 17c2.1.2 4-.35 5.7-1.65"/></svg>',
        github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 22v-3.9c.04-1-.35-1.75-1.05-2.25 3.45-.4 7.05-1.7 7.05-7.75A6 6 0 0 0 19.4 4c.15-.4.65-2-.15-4 0 0-1.3-.4-4.25 1.6A14.8 14.8 0 0 0 7 1.6C4.05-.4 2.75 0 2.75 0c-.8 2-.3 3.6-.15 4A6 6 0 0 0 1 8.1c0 6.05 3.6 7.35 7.05 7.75-.55.4-.9 1-1.05 1.75-.95.45-3.35 1.25-4.85-1.4 0 0-.9-1.65-2.6-1.75"/><path d="M9 22v-3.9"/></svg>',
        gitee: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10v-1h-9v4h5a6 6 0 1 1-1.75-6.25"/></svg>',
        weibo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.5 11.5c2.3 1.15 2.65 3.4.8 5.35-2.55 2.7-8.15 3.55-12.25 1.85-3.5-1.45-4.45-4.35-2.1-6.55 1.15-1.1 2.8-1.75 4.45-2.1.75-.15 1.1-.45.8-1.25-.5-1.35.55-2.95 2.35-3.75 2.25-1 5.05-.65 5.65.85.35.9-.05 1.8-1.05 2.7"/><circle cx="10.5" cy="14.2" r="2.1"/><path d="M18.2 3.3c2.35.45 3.8 2 4.05 4.15M18.1 6c1.05.3 1.7.95 1.9 2"/></svg>',
        zhihu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h8M7 4v4.5M3 9h8M7 9c0 4-1.4 7.15-4.2 9.45M7 12l4 5"/><path d="M14 5h7v12h-4l-3 3V5Z"/></svg>',
        xiaohongshu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v6c0 4 2.3 7 7 9 4.7-2 7-5 7-9V4"/><path d="M8 8h8M8 12h8M10 4v12M14 4v12"/></svg>',
        youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.6 7.2a2.9 2.9 0 0 0-2-2C17.8 4.7 12 4.7 12 4.7s-5.8 0-7.6.5a2.9 2.9 0 0 0-2 2A30 30 0 0 0 2 12a30 30 0 0 0 .4 4.8 2.9 2.9 0 0 0 2 2c1.8.5 7.6.5 7.6.5s5.8 0 7.6-.5a2.9 2.9 0 0 0 2-2A30 30 0 0 0 22 12a30 30 0 0 0-.4-4.8Z"/><path d="m10 15.5 5-3.5-5-3.5v7Z"/></svg>',
        twitch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h17v12l-5 5h-4l-3 3v-3H4V3Z"/><path d="M8 6v9h3v2l2-2h4l2-2V6H8Z"/><path d="M12 8v4M16 8v4"/></svg>',
        discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 6.2A14 14 0 0 1 12 5.5a14 14 0 0 1 4.5.7c2 3 2.65 5.95 2.35 8.85-1.4 1.1-2.8 1.75-4.2 2.1l-1-1.35c.7-.25 1.35-.6 1.95-1.05-2.4 1.1-4.8 1.1-7.2 0 .6.45 1.25.8 1.95 1.05l-1 1.35c-1.4-.35-2.8-1-4.2-2.1-.3-2.9.35-5.85 2.35-8.85Z"/><circle cx="9.5" cy="11.5" r="1"/><circle cx="14.5" cy="11.5" r="1"/></svg>',
        qq: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 17c-1.8.7-3 2-3.3 3.5 1.8.4 3.4.2 4.7-.6 1.7.75 3.5.75 5.2 0 1.3.8 2.9 1 4.7.6-.3-1.5-1.5-2.8-3.3-3.5.8-1.45 1.2-3.15 1.2-5.1C17.2 6.9 15.1 3 12 3S6.8 6.9 6.8 11.9c0 1.95.4 3.65 1.2 5.1Z"/><path d="M8 10.5c1.2.6 2.55.9 4 .9s2.8-.3 4-.9"/></svg>',
        wechat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 15.5c-1.15.65-2.5 1-4 1-4.4 0-8-2.75-8-6.15S5.6 4.2 10 4.2s8 2.75 8 6.15c0 .55-.1 1.1-.3 1.6"/><path d="M15.5 10.5c3.6 0 6.5 2.25 6.5 5s-2.9 5-6.5 5c-.95 0-1.85-.15-2.65-.45L9.5 22l.8-2.5C9.5 18.65 9 17.65 9 16.5c0-3.3 2.9-6 6.5-6Z"/><circle cx="7.5" cy="9" r=".8"/><circle cx="12.5" cy="9" r=".8"/><circle cx="13.5" cy="15" r=".7"/><circle cx="17.5" cy="15" r=".7"/></svg>',
        telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 4-3.2 16-5.15-3.7-2.7 2.6.4-4.65L18 7.3l-9.4 5.9L4 11.7 21 4Z"/></svg>',
        steam: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="15.5" cy="8.5" r="4"/><circle cx="15.5" cy="8.5" r="1.7"/><circle cx="7" cy="17" r="3"/><path d="m9.7 15.8 3.2-3.7M2.5 13.5l2.1.9"/></svg>'
    };

    var labels = {
        bilibili: '哔哩哔哩', douyin: '抖音', xianyu: '闲鱼', github: 'GitHub', gitee: 'Gitee',
        weibo: '微博', zhihu: '知乎', xiaohongshu: '小红书', youtube: 'YouTube', twitch: 'Twitch',
        discord: 'Discord', qq: 'QQ', wechat: '微信', telegram: 'Telegram', steam: 'Steam'
    };

    function inferPlatform(url) {
        var value = String(url || '').toLowerCase();
        if (/bilibili\.com|b23\.tv/.test(value)) return 'bilibili';
        if (/douyin\.com/.test(value)) return 'douyin';
        if (/goofish\.com|2\.taobao\.com|m\.tb\.cn/.test(value)) return 'xianyu';
        if (/github\.com/.test(value)) return 'github';
        if (/gitee\.com/.test(value)) return 'gitee';
        if (/weibo\.com/.test(value)) return 'weibo';
        if (/zhihu\.com/.test(value)) return 'zhihu';
        if (/xiaohongshu\.com|xhslink\.com/.test(value)) return 'xiaohongshu';
        if (/youtube\.com|youtu\.be/.test(value)) return 'youtube';
        if (/twitch\.tv/.test(value)) return 'twitch';
        if (/discord\.com|discord\.gg/.test(value)) return 'discord';
        if (/t\.me/.test(value)) return 'telegram';
        if (/steampowered\.com|steamcommunity\.com/.test(value)) return 'steam';
        return '';
    }

    function enhanceSelect(select) {
        if (!select || select.dataset.platformIconsReady === '1') return;
        Object.keys(labels).forEach(function (value) {
            if (select.querySelector('option[value="' + value + '"]')) return;
            var option = document.createElement('option');
            option.value = value;
            option.textContent = labels[value];
            select.appendChild(option);
        });
        select.dataset.platformIconsReady = '1';
    }

    function enhanceAdmin() {
        document.querySelectorAll('select[name="proj_icon"]').forEach(enhanceSelect);
    }

    function renderFrontend() {
        var projects = [];
        try {
            projects = JSON.parse(document.documentElement.dataset.friendProjects || '[]');
        } catch (error) {}
        document.querySelectorAll('.projects-grid .project-item').forEach(function (item, index) {
            var project = projects[index] || {};
            var platform = icons[project.icon] ? project.icon : inferPlatform(project.link || item.getAttribute('href'));
            var icon = item.querySelector('.project-icon');
            if (icon && icons[platform]) {
                icon.innerHTML = icons[platform];
                item.dataset.platform = platform;
            }
        });
    }

    function loadProjects() {
        if (!document.querySelector('.projects-grid')) return;
        fetch('admin/api.php?action=get_content', { cache: 'no-store' })
            .then(function (response) { return response.ok ? response.json() : Promise.reject(); })
            .then(function (result) {
                var data = result && result.success ? result.data : result;
                var projects = data && Array.isArray(data.projects) ? data.projects : [];
                document.documentElement.dataset.friendProjects = JSON.stringify(projects);
                renderFrontend();
            })
            .catch(renderFrontend);
    }

    document.addEventListener('DOMContentLoaded', function () {
        enhanceAdmin();
        loadProjects();
        var editor = document.getElementById('projectsEditor');
        if (editor) new MutationObserver(enhanceAdmin).observe(editor, { childList: true, subtree: true });
        var grid = document.querySelector('.projects-grid');
        if (grid) new MutationObserver(renderFrontend).observe(grid, { childList: true });
    });
})();

(function () {
    'use strict';
    if (window.__favorabilityReady) return;
    window.__favorabilityReady = true;

    function initFavorability() {

    var input = document.getElementById('favorabilityUsername');
    var button = document.getElementById('favorabilityQuery');
    var result = document.getElementById('favorabilityResult');
    var form = document.getElementById('favorabilityForm');
    if (!input || !button || !result || !form || form.dataset.queryReady === '1') return;
    form.dataset.queryReady = '1';

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char];
        });
    }

    function messageIcon(type) {
        if (type === 'is-error') {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16.5h.01"/></svg>';
        }
        if (type === 'is-loading') {
            return '<span class="favorability-message-spinner"></span>';
        }
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 8.7c0 5.3-8.8 10.8-8.8 10.8S3.2 14 3.2 8.7A4.6 4.6 0 0 1 12 6.1a4.6 4.6 0 0 1 8.8 2.6Z"/><path d="M8.5 11.5h7"/></svg>';
    }

    function showMessage(message, type, title) {
        result.className = 'favorability-result ' + (type || '');
        result.innerHTML = '<div class="favorability-message"><div class="favorability-message-icon" aria-hidden="true">' + messageIcon(type) + '</div>' +
            '<span class="favorability-message-kicker">' + (type === 'is-loading' ? 'Searching' : type === 'is-error' ? 'Notice' : 'No Record') + '</span>' +
            '<h2>' + escapeHtml(title || '没有找到记录') + '</h2><p>' + escapeHtml(message) + '</p></div>';
    }

    function renderRecord(record) {
        var score = Number(record.score);
        var unknown = score === -1;
        var status = unknown ? '未知' : score >= 90 ? '特别在意' : score >= 80 ? '关系很好' : score >= 70 ? '相处愉快' : score >= 60 ? '颇有好感' : score >= 40 ? '普通朋友' : '慢慢了解';
        var note = unknown ? '已经忘掉你了喵/不知道有多少好感' : score >= 90 ? '爱你喵!!!' : score >= 80 ? '好朋友喵,相处时留下了很多开心的记忆喵' : score >= 70 ? '是会认真记住名字的朋友喵' : score >= 60 ? '熟悉感正在一点点累积' : score >= 40 ? '还记得你喵' : '即将丢失印象喵';
        var tone = unknown ? 'is-unknown' : score >= 80 ? 'is-high' : score >= 60 ? 'is-medium' : 'is-low';
        var safeScore = unknown ? 0 : Math.max(0, Math.min(100, score));
        result.className = 'favorability-result ' + tone;
        result.innerHTML = '<div class="favorability-result-top"><span><i aria-hidden="true"></i>查询完成</span><time>' + escapeHtml(record.update_date || '未标注日期') + '</time></div>' +
            '<div class="favorability-result-body">' +
                '<div class="favorability-score-ring" style="--favorability-score:' + safeScore + '" role="img" aria-label="好感度' + (unknown ? '未知' : safeScore + '分') + '">' +
                    '<div class="favorability-score-inner"><strong>' + (unknown ? '?' : escapeHtml(score)) + '</strong>' + (unknown ? '<span>UNKNOWN</span>' : '<span>/ 100</span>') + '</div>' +
                '</div>' +
                '<div class="favorability-result-copy"><span class="favorability-status">' + status + '</span><h2>' + escapeHtml(record.username) + '</h2><p>' + escapeHtml(note) + '</p></div>' +
            '</div>' +
            '<div class="favorability-meter" aria-hidden="true"><span style="width:' + safeScore + '%"></span></div>' +
            '<div class="favorability-result-foot"><span>Relation Index</span><span>' + (unknown ? 'Private' : safeScore + '%') + '</span></div>';
    }

    function query() {
        if (button.disabled) return;
        var username = input.value.trim();
        if (!username) {
            showMessage('先写下你的 VRC 名字。', 'is-error', '还差一个名字');
            input.focus();
            return;
        }
        button.disabled = true;
        button.classList.add('is-loading');
        button.setAttribute('aria-busy', 'true');
        showMessage('正在翻找这份朋友名单。', 'is-loading', '正在查询');
        window.SiteUX.fetchJson('admin/favorability.php?action=query&username=' + encodeURIComponent(username), {credentials: 'same-origin'})
            .then(function (data) {
                if (!data.found) showMessage('这个名字暂时不在后台名单里,可能是刚加的好友没同步喵', 'is-empty', '没有找到记录');
                else renderRecord(data.data);
            })
            .catch(function (error) { showMessage(error.message || '网络连接异常，请稍后重试。', 'is-error', '查询没有完成'); })
            .finally(function () {
                button.disabled = false;
                button.classList.remove('is-loading');
                button.removeAttribute('aria-busy');
            });
    }

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        query();
    });
    }
    document.addEventListener('globalpagechange', initFavorability);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFavorability); else initFavorability();
})();

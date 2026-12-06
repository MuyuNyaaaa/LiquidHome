(function () {
    'use strict';
    if (window.__sitePwaReady) return;
    window.__sitePwaReady = true;
    var registration = null;
    var updateRequested = false;
    function connection() {
        var banner = document.getElementById('pwaOffline');
        if (!banner) { banner = document.createElement('p'); banner.id = 'pwaOffline'; banner.className = 'pwa-offline'; banner.setAttribute('role', 'status'); banner.textContent = '当前离线 · 可继续查看已缓存的公开内容'; document.body.appendChild(banner); }
        banner.hidden = navigator.onLine;
    }
    function init() {
        var footer = document.querySelector('.site-footer');
        if (!footer) { connection(); return; }
        var existing = footer.parentElement.querySelector('.feature-footer-actions'); if (existing) existing.remove();
        if (!registration || !registration.waiting) { connection(); return; }
        var actions = document.createElement('div'); actions.className = 'feature-footer-actions';
        var update = document.createElement('button'); update.type = 'button'; update.className = 'feature-button'; update.id = 'pwaUpdate'; update.textContent = '更新网站';
        update.hidden = !registration || !registration.waiting;
        update.addEventListener('click', function () { if (registration && registration.waiting) { updateRequested = true; registration.waiting.postMessage({ type: 'SKIP_WAITING' }); } });
        actions.append(update); footer.before(actions); connection();
    }
    window.addEventListener('beforeinstallprompt', function (event) { event.preventDefault(); });
    window.addEventListener('online', connection); window.addEventListener('offline', connection);
    document.addEventListener('submit', function (event) {
        if (navigator.onLine || !event.target.matches('#wallForm,#emailReplyForm,#guestMessageForm')) return;
        event.preventDefault(); event.stopImmediatePropagation();
        var status = document.getElementById(event.target.id === 'wallForm' ? 'wallStatus' : event.target.id === 'emailReplyForm' ? 'messageStatus' : 'guestMessageStatus');
        if (status) status.textContent = '当前离线，请联网后发送。';
    }, true);
    function register() {
        if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
        navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).then(function (value) {
            registration = value;
            function available() { init(); }
            available();
            value.addEventListener('updatefound', function () { var worker = value.installing; worker.addEventListener('statechange', available); });
        }).catch(function () {});
        navigator.serviceWorker.addEventListener('controllerchange', function () { if (updateRequested) location.reload(); });
    }
    document.addEventListener('globalpagechange', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); register(); });
    else { init(); register(); }
})();

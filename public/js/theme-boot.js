(function (r) {
    r.classList.add('g-js');
    window.__globalEffectsLoaded = true;
    var io = r.getAttribute('data-intro-off') === '1';
    try {
        if (localStorage.getItem('gIntroOff') === '1') io = true;
    } catch (e) {}
    if (io) {
        r.classList.add('g-built', 'g-intro-off');
    } else if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        r.classList.add('g-intro');
        try {
            if (localStorage.getItem('gBuildDay') === new Date().toDateString()) r.classList.add('g-intro-quick');
        } catch (e) {}
        var giveUp = function () {
            if (!r.classList.contains('g-intro-ready') && !r.classList.contains('g-built')) {
                r.classList.remove('g-intro', 'g-js');
            }
        };
        addEventListener('load', function () { setTimeout(giveUp, 2500); });
        setTimeout(giveUp, 15000);
    }
    try {
        var d = localStorage.getItem('gScheme') === 'dark';
        r.setAttribute('data-g-scheme', d ? 'dark' : 'light');
        var th = localStorage.getItem('gSiteTheme');
        if (th && th !== 'liquid-glass') r.setAttribute('data-g-theme', th);
        var m = document.querySelector('meta[name="theme-color"]');
        if (m) m.content = d ? '#0d0c22' : '#ddd8f4';
    } catch (e) {
        r.setAttribute('data-g-scheme', 'light');
    }
})(document.documentElement);

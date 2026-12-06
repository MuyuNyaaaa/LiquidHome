(function () {
    function ensureFavorabilityLink(links) {
        if (!links) return;
        var allLinks = links.querySelectorAll('.xh-nav-link');
        var favorabilityLink = null;
        var contactLink = null;
        for (var i = 0; i < allLinks.length; i += 1) {
            var href = allLinks[i].getAttribute('href');
            if (href === 'favorability.html') favorabilityLink = allLinks[i];
            if (href === 'contact.html') contactLink = allLinks[i];
        }
        if (!favorabilityLink) {
            favorabilityLink = document.createElement('a');
            favorabilityLink.className = 'xh-nav-link';
            favorabilityLink.setAttribute('href', 'favorability.html');
        }
        favorabilityLink.textContent = '好感度查询';
        if (contactLink) links.insertBefore(favorabilityLink, contactLink);
        else links.appendChild(favorabilityLink);
    }

    function initTopNav() {
        var nav = document.getElementById('topNav');
        var toggle = document.getElementById('topNavToggle');
        var links = document.getElementById('topNavLinks');
        if (!nav || !toggle || !links) return;
        ensureFavorabilityLink(links);
        if (nav.dataset.topNavReady === 'true') return;
        nav.dataset.topNavReady = 'true';

        function closeMenu() {
            nav.classList.remove('is-open');
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('aria-label', '打开导航菜单');
        }

        toggle.addEventListener('click', function () {
            var isOpen = nav.classList.toggle('is-open');
            toggle.setAttribute('aria-expanded', String(isOpen));
            toggle.setAttribute('aria-label', isOpen ? '关闭导航菜单' : '打开导航菜单');
        });
        document.addEventListener('click', function (event) { if (!nav.contains(event.target)) closeMenu(); });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && nav.classList.contains('is-open')) { closeMenu(); toggle.focus(); }
        });
        document.addEventListener('globalpagechange', closeMenu);

        nav.addEventListener('click', function (event) {
            var link = event.target.closest && event.target.closest('.xh-nav-link');
            if (!link || !links.contains(link)) return;
            var href = link.getAttribute('href') || '';
            if (href.charAt(0) !== '#') {
                closeMenu();
                return;
            }
            var target = document.querySelector(href);
            if (target) {
                event.preventDefault();
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                history.replaceState(null, '', href);
            }
            closeMenu();
        });

        function updateNavState() {
            nav.classList.toggle('is-scrolled', window.scrollY > 18);
        }

        window.addEventListener('scroll', updateNavState, { passive: true });
        window.addEventListener('resize', function () {
            if (window.innerWidth > 720) closeMenu();
        });
        updateNavState();

    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initTopNav);
    } else {
        initTopNav();
    }
})();

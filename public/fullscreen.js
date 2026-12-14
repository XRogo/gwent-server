(function () {
    const button = document.getElementById('fullscreenButton');
    if (!button) return;

    const icon = button.querySelector('img');
    const root = document.documentElement;
    const getFullscreenElement = () =>
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement;

    function updateButton() {
        const isFullscreen = Boolean(getFullscreenElement());
        const label = isFullscreen ? 'Wyłącz pełny ekran' : 'Włącz pełny ekran';
        icon.src = isFullscreen ? '/asset/full_scren_off.webp' : '/asset/full_scren_on.webp';
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    function updatePopupOffset() {
        const isPortrait = window.matchMedia('(orientation: portrait)').matches;
        if (isPortrait || button.parentElement !== document.body) {
            button.style.bottom = '';
            return;
        }
        const toast = document.getElementById('toast');
        const cookieBanner = document.getElementById('cookieBanner');
        let obstructionBottom = 0;

        if (toast && toast.classList.contains('visible')) {
            const bottomPx = parseFloat(getComputedStyle(toast).bottom) || 16;
            obstructionBottom = Math.max(obstructionBottom, bottomPx + toast.offsetHeight);
        }
        if (cookieBanner && !cookieBanner.hidden) {
            const bottomPx = parseFloat(getComputedStyle(cookieBanner).bottom) || 16;
            obstructionBottom = Math.max(obstructionBottom, bottomPx + cookieBanner.offsetHeight);
        }

        button.style.bottom = obstructionBottom > 0 ? `${Math.ceil(obstructionBottom + 12)}px` : '';
    }

    function positionButton() {
        const orientationCard = document.querySelector('.orientation-card');
        const target = orientationCard && window.matchMedia('(orientation: portrait)').matches
            ? orientationCard
            : document.body;
        if (button.parentElement !== target) target.appendChild(button);
        updatePopupOffset();
    }

    async function toggle() {
        const isFullscreen = Boolean(getFullscreenElement());
        const action = isFullscreen
            ? document.exitFullscreen || document.webkitExitFullscreen ||
                document.mozCancelFullScreen || document.msExitFullscreen
            : root.requestFullscreen || root.webkitRequestFullscreen ||
                root.mozRequestFullScreen || root.msRequestFullscreen;

        if (!action) {
            console.error('Ta przeglądarka nie obsługuje trybu pełnoekranowego.');
            return;
        }

        try {
            await action.call(isFullscreen ? document : root);
            if (!isFullscreen && screen.orientation && screen.orientation.lock) {
                screen.orientation.lock('landscape').catch(() => {});
            }
        } catch (error) {
            console.error('Nie udało się zmienić trybu pełnoekranowego.', error);
        }
    }

    button.addEventListener('click', toggle);
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange']
        .forEach(eventName => document.addEventListener(eventName, updateButton));
    window.addEventListener('resize', positionButton);
    window.addEventListener('orientationchange', positionButton);
    const toast = document.getElementById('toast');
    const cookieBanner = document.getElementById('cookieBanner');
    if (toast || cookieBanner) {
        const observer = new MutationObserver(() => requestAnimationFrame(updatePopupOffset));
        if (toast) observer.observe(toast, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
        if (cookieBanner) observer.observe(cookieBanner, { attributes: true, attributeFilter: ['hidden'] });
        if (window.ResizeObserver) {
            const resizeObserver = new ResizeObserver(() => requestAnimationFrame(updatePopupOffset));
            if (toast) resizeObserver.observe(toast);
            if (cookieBanner) resizeObserver.observe(cookieBanner);
        }
    }
    positionButton();
    updateButton();

    window.FullscreenControl = { toggle };
})();

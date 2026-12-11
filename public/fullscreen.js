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

    function positionButton() {
        const orientationCard = document.querySelector('.orientation-card');
        const target = orientationCard && window.matchMedia('(orientation: portrait)').matches
            ? orientationCard
            : document.body;
        if (button.parentElement !== target) target.appendChild(button);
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
    positionButton();
    updateButton();

    window.FullscreenControl = { toggle };
})();

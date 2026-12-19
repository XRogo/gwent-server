(function () {
    const $ = (selector, root) => (root || document).querySelector(selector);
    const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
    const app = $('#appLayout');
    const mainContainer = $('#mainContainer');
    const optionalPanel = $('#optionalPanel');
    const selectionPanel = $('#selectionPanel');
    const state = {
        gameCode: null,
        isPlayer1: false,
        joined: false,
        myReady: false,
        opponentReady: false,
        opponentId: null,
        opponentName: null,
        opponentConnected: false,
        opponentCanEditMode: false,
        nickname: 'Ciri1234',
        account: null,
        toastTimer: null,
        activeAlert: null,
        friendRequestsCount: 0,
        friendsTab: 'friends',
        friendData: null,
        friendSearchQuery: '',
        friendSearchResults: [],
        friendSearchLoaded: false,
        friendSearchSequence: 0,
        friendActivities: new Map(),
        accountActivity: null,
        gameInvitations: new Map(),
        friendRequestToasts: new Map(),
        gameInviteToasts: new Map(),
        selectedMode: 'classic',
        viewedMode: 'classic',
        selectionTab: 'lobby'
    };
    const characterNames = [
        'Geralt', 'Yennefer', 'Ciri', 'Triss', 'Jaskier', 'Zoltan', 'Vesemir',
        'Lambert', 'Eskel', 'Foltest', 'Emhyr', 'Fringilla', 'Meve', 'Eredin',
        'Regis', 'Yarpen', 'Keira', 'Letho', 'Roche', 'Ves', 'Iorveth',
        'Radovid', 'Dettlaff', 'Barnabo', 'Baron', 'Milva'
    ];
    const storageKeys = {
        settings: ['gwent_streamer_mode', 'gwent_ignore_notifications', 'gwent_lobby_volume',
            'gwent_music_volume', 'gwent_effects_volume', 'gwent_music_muted', 'gwent_hide_avatar',
            'gwent_beta_modifiers', 'gwent_beta_time_limit']
    };
    let socket = null;
    let audioContext = null;
    let musicSource = null;
    let countdownTimer = null;
    let countdownSeconds = 0;
    let navigatingToGame = false;
    let altSwapTimer = null;
    const supportedPageLanguages = ['pl', 'en', 'es', 'de', 'fr', 'it', 'cz', 'ru', 'ua', 'br'];
    const pathLanguage = supportedPageLanguages.includes(location.pathname.split('/')[1])
        ? location.pathname.split('/')[1]
        : null;
    let currentLang = pathLanguage || localStorage.getItem('lang') || 'pl';
    if (!supportedPageLanguages.includes(currentLang)) currentLang = 'pl';
    if (pathLanguage) history.replaceState(null, '', '/');
    let translations = {};
    let localeLoadId = 0;

    function t(key, values) {
        let value = translations[key] || key;
        if (values) {
            value = value.replace(/\{(\w+)\}/g, (match, name) =>
                Object.prototype.hasOwnProperty.call(values, name) ? values[name] : match);
        }
        return value;
    }

    function applyTranslations() {
        $$('[data-locale]').forEach(element => {
            element.textContent = t(element.dataset.locale);
        });
        $$('[data-locale-alt]').forEach(element => {
            element.alt = t(element.dataset.localeAlt);
        });
        $$('[data-locale-aria]').forEach(element => {
            element.setAttribute('aria-label', t(element.dataset.localeAria));
        });
        $$('[data-locale-title]').forEach(element => {
            element.title = t(element.dataset.localeTitle);
        });
        $$('[data-locale-placeholder]').forEach(element => {
            element.placeholder = t(element.dataset.localePlaceholder);
        });
        $$('[data-locale-tip]').forEach(element => {
            element.dataset.tip = t(element.dataset.localeTip);
        });
        $$('[data-locale-hover]').forEach(element => {
            element.dataset.hover = t(element.dataset.localeHover);
        });
        $$('[data-locale-info]').forEach(element => {
            element.dataset.info = t(element.dataset.localeInfo);
        });
        if ($('#modeHoverName')) refreshModeHoverName();
        $$('[data-locale-label]').forEach(element => {
            element.dataset.label = t(element.dataset.localeLabel, { language: currentLang.toUpperCase() });
        });
        ['timeLimitValue', 'modeTimeLimitValue'].forEach(id => {
            const input = $('#' + id.replace('Value', ''));
            const output = $('#' + id);
            if (input && output) output.textContent = input.value + ' ' + t('common.seconds');
        });
        document.title = t('site.title');
        const description = t('site.description');
        const ogLocale = ({
            pl: 'pl_PL', en: 'en_US', es: 'es_ES', de: 'de_DE', fr: 'fr_FR',
            it: 'it_IT', cz: 'cs_CZ', ru: 'ru_RU', ua: 'uk_UA', br: 'pt_BR'
        })[currentLang] || 'en_US';
        const setMeta = (selector, attribute, value) => {
            const element = document.querySelector(selector);
            if (element) element.setAttribute(attribute, value);
        };
        setMeta('#metaDescription', 'content', description);
        setMeta('#metaOgTitle', 'content', t('site.title'));
        setMeta('#metaOgDescription', 'content', description);
        setMeta('#metaOgLocale', 'content', ogLocale);
        setMeta('#metaOgUrl', 'content', `https://gwent-1vs1.uk/${currentLang}`);
        setMeta('#canonicalLink', 'href', `https://gwent-1vs1.uk/${currentLang}`);
        const languageTitle = $('#languagePanelTitle');
        if (languageTitle) languageTitle.textContent = currentLang === 'pl' ? 'Język / Language' : 'Language';
    }

    function randomNickname() {
        return characterNames[Math.floor(Math.random() * characterNames.length)] +
            String(Math.floor(1000 + Math.random() * 9000));
    }

    function showToast(message) {
        if (localStorage.getItem('gwent_ignore_notifications') === 'true') return;
        if (state.friendRequestToasts.size || state.gameInviteToasts.size) return;
        const toast = $('#toast');
        toast.classList.remove('has-live-notification');
        toast.textContent = message;
        toast.classList.add('visible');
        clearTimeout(state.toastTimer);
        state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
    }

    function updateNotificationBadge() {
        const count = state.friendRequestsCount + state.gameInvitations.size;
        const badge = $('#notificationBadge');
        badge.hidden = count === 0;
        badge.textContent = count > 99 ? '99+' : String(count);
        const inviteBadge = $('#friendRequestBadge');
        inviteBadge.hidden = state.friendRequestsCount === 0;
        inviteBadge.textContent = state.friendRequestsCount > 99 ? '99+' : String(state.friendRequestsCount);
        renderAccountGameInvitations();
        renderNotificationToast();
    }

    function respondToGameInvite(invitation, accept) {
        if (!socket || !socket.connected) {
            showToast(t('toast.serverUnavailable'));
            return;
        }
        state.gameInvitations.delete(invitation.id);
        state.gameInviteToasts.delete(invitation.id);
        updateNotificationBadge();
        socket.emit('respond-game-invite', { id: invitation.id, accept });
    }

    function renderAccountGameInvitations() {
        const section = $('#accountGameInvites');
        const container = $('#accountGameInviteList');
        if (!section || !container) return;
        container.replaceChildren();
        section.hidden = state.gameInvitations.size === 0;
        Array.from(state.gameInvitations.values()).reverse().forEach(invitation => {
            const row = document.createElement('div');
            row.className = 'friend-row account-game-invite-row';
            const identity = document.createElement('div');
            identity.className = 'friend-person';
            const text = document.createElement('span');
            text.textContent = t('notifications.gameInviteFrom', { nickname: invitation.senderNickname });
            identity.appendChild(text);
            row.appendChild(identity);
            const actions = document.createElement('div');
            actions.className = 'friend-actions';
            actions.appendChild(createInvitationIconButton(true, t('notifications.joinGame'), () =>
                respondToGameInvite(invitation, true)));
            actions.appendChild(createInvitationIconButton(false, t('notifications.decline'), () =>
                respondToGameInvite(invitation, false)));
            row.appendChild(actions);
            container.appendChild(row);
        });
    }

    function createInvitationIconButton(accept, label, action, customIconSrc) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'invitation-icon-button';
        button.title = label;
        button.setAttribute('aria-label', label);
        const image = document.createElement('img');
        image.src = customIconSrc || (accept ? 'asset/konto_accept.webp' : 'asset/konto_not_accpet.webp');
        image.alt = '';
        button.appendChild(image);
        button.addEventListener('click', action);
        return button;
    }

    async function respondToFriendRequest(requesterId, accept) {
        const url = accept
            ? `/api/friends/requests/${encodeURIComponent(requesterId)}`
            : `/api/friends/${encodeURIComponent(requesterId)}`;
        try {
            await apiRequest(url, accept
                ? { method: 'PATCH', body: JSON.stringify({ action: 'accept' }) }
                : { method: 'DELETE' });
            state.friendRequestToasts.delete(String(requesterId));
            await loadFriends();
            renderNotificationToast();
        } catch (error) {
            showToast(error.message);
        }
    }

    function renderNotificationToast() {
        const toast = $('#toast');
        const now = Date.now();
        for (const [id, request] of state.friendRequestToasts) {
            if (request.expiresAt <= now) state.friendRequestToasts.delete(id);
        }
        for (const [id, invitation] of state.gameInviteToasts) {
            if (invitation.expiresAt <= now) state.gameInviteToasts.delete(id);
        }
        const items = [
            ...Array.from(state.friendRequestToasts.values()).map(item => ({ type: 'friend', ...item })),
            ...Array.from(state.gameInviteToasts.values()).map(item => ({ type: 'game', ...item }))
        ];
        if (!items.length || localStorage.getItem('gwent_ignore_notifications') === 'true') {
            if (!toast.classList.contains('has-live-notification')) return;
            clearTimeout(state.notificationToastTimer);
            toast.replaceChildren();
            toast.classList.remove('visible', 'has-live-notification');
            return;
        }
        clearTimeout(state.toastTimer);
        clearTimeout(state.notificationToastTimer);
        toast.replaceChildren();
        items.forEach(item => {
            const row = document.createElement('div');
            row.className = `invitation-toast-row${item.type === 'friend' ? ' friend-request-toast-row' : ''}`;
            const message = document.createElement('span');
            const nickname = item.type === 'friend' ? item.nickname : item.senderNickname;
            message.textContent = t(item.type === 'friend'
                ? 'friends.requestReceived'
                : 'notifications.gameInviteFrom', { nickname });
            row.appendChild(message);
            if (item.type === 'friend') {
                row.appendChild(createInvitationIconButton(true, t('friends.accept'), () =>
                    respondToFriendRequest(item.userId, true), 'asset/konto_not_plus.webp'));
                row.appendChild(createInvitationIconButton(false, t('notifications.decline'), () =>
                    respondToFriendRequest(item.userId, false), 'asset/konto_minus.webp'));
            } else {
                row.appendChild(createInvitationIconButton(true, t('notifications.joinGame'), () =>
                    respondToGameInvite(item, true)));
                row.appendChild(createInvitationIconButton(false, t('notifications.decline'), () =>
                    respondToGameInvite(item, false)));
            }
            toast.appendChild(row);
        });
        toast.classList.add('visible', 'has-live-notification');
        const nextExpiry = Math.min(...items.map(item => item.expiresAt));
        state.notificationToastTimer = setTimeout(renderNotificationToast, Math.max(0, nextExpiry - Date.now()));
    }

    function renderAlertText(element, text) {
        element.replaceChildren();
        let color = null;
        let position = 0;
        const pattern = /\{#([0-9a-fA-F]{6})\}/g;
        let match;
        while ((match = pattern.exec(String(text || ''))) !== null) {
            if (match.index > position) {
                const span = document.createElement('span');
                span.textContent = text.slice(position, match.index);
                if (color) span.style.color = '#' + color;
                element.appendChild(span);
            }
            color = match[1];
            position = match.index + match[0].length;
        }
        if (position < String(text || '').length) {
            const span = document.createElement('span');
            span.textContent = text.slice(position);
            if (color) span.style.color = '#' + color;
            element.appendChild(span);
        }
    }

    function openAlertModal(markSeen) {
        const alert = state.activeAlert;
        if (!alert) return;
        $('#activeSiteAlert').hidden = false;
        if (alert) {
            renderAlertText($('#alertTitle'), alert.title);
            renderAlertText($('#alertInformation'), alert.information);
        }
        $('#alertModal').hidden = false;
        $('#alertClose').focus();
        if (markSeen && alert) localStorage.setItem('gwent_seen_alert_' + alert.id, 'true');
    }

    function closeAlertModal() {
        if (state.activeAlert) {
            localStorage.setItem('gwent_seen_alert_' + state.activeAlert.id, 'true');
        }
        $('#alertModal').hidden = true;
    }

    function applyActiveAlert(alert, showAutomatically) {
        const expired = Boolean(alert && alert.expiresAt && alert.expiresAt <= Date.now());
        state.activeAlert = !expired && (alert && alert.title || alert && alert.information) ? alert : null;
        $('#activeSiteAlert').hidden = !state.activeAlert;
        const alertButton = $('#btnAlert');
        if (alertButton) alertButton.hidden = !state.activeAlert;
        if (!state.activeAlert) {
            $('#alertModal').hidden = true;
            return;
        }
        if (showAutomatically && state.activeAlert &&
            localStorage.getItem('gwent_seen_alert_' + state.activeAlert.id) !== 'true') {
            openAlertModal(false);
        }
    }

    async function refreshActiveAlert(showAutomatically) {
        try {
            const response = await fetch('/api/alerts', { cache: 'no-store' });
            if (!response.ok) return;
            const data = await response.json();
            applyActiveAlert(data.active ? data.alert : null, showAutomatically);
        } catch (error) {
            console.warn('[ALERT] Nie udało się pobrać komunikatu.', error);
        }
    }

    let confirmResolver = null;
    function closeConfirmModal(confirmed) {
        const modal = $('#confirmModal');
        if (modal) modal.hidden = true;
        if (confirmResolver) {
            const resolve = confirmResolver;
            confirmResolver = null;
            resolve(Boolean(confirmed));
        }
    }

    function showConfirmModal(options) {
        const modal = $('#confirmModal');
        if (!modal) return Promise.resolve(false);
        if (confirmResolver) closeConfirmModal(false);

        const settings = options || {};
        $('#confirmTitle').textContent = settings.title || t('common.confirm');
        $('#confirmMessage').textContent = settings.message || '';
        $('#confirmAccept').textContent = settings.confirmLabel || t('common.confirm');
        $('#confirmCancel').textContent = settings.cancelLabel || t('common.cancel');
        modal.hidden = false;
        $('#confirmCancel').focus();

        return new Promise(resolve => {
            confirmResolver = resolve;
        });
    }

    function initializeAlerts() {
        $('#btnAlert')?.addEventListener('click', () => openAlertModal(false));
        $('#alertClose').addEventListener('click', closeAlertModal);
        $('#alertModal').addEventListener('click', event => {
            if (event.target === $('#alertModal')) closeAlertModal();
        });
        $('#confirmClose')?.addEventListener('click', () => closeConfirmModal(false));
        $('#confirmCancel')?.addEventListener('click', () => closeConfirmModal(false));
        $('#confirmAccept')?.addEventListener('click', () => closeConfirmModal(true));
        $('#confirmModal')?.addEventListener('click', event => {
            if (event.target === $('#confirmModal')) closeConfirmModal(false);
        });
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            if ($('#confirmModal') && !$('#confirmModal').hidden) {
                closeConfirmModal(false);
                return;
            }
            if (!$('#alertModal').hidden) closeAlertModal();
        });
        refreshActiveAlert(true);
        setInterval(() => refreshActiveAlert(false), 30000);
    }

    let _lastHoverTime = 0;
    function playHoverSound() {
        if (localStorage.getItem('gwent_effects_volume') === '0') return;
        const now = performance.now();
        if (now - _lastHoverTime < 80) return;
        _lastHoverTime = now;
        const audio = new Audio('asset/sounds/kilk.mp3');
        const volume = Number(localStorage.getItem('gwent_effects_volume') || 100) / 100;
        audio.volume = Math.min(1, volume);
        if (volume > 1 && getAudioContext()) {
            const gain = audioContext.createGain();
            const source = audioContext.createMediaElementSource(audio);
            gain.gain.value = volume;
            source.connect(gain);
            gain.connect(audioContext.destination);
            audio.addEventListener('ended', () => {
                source.disconnect();
                gain.disconnect();
            }, { once: true });
        }
        audio.play().catch(() => {});
    }

    function getAudioContext() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        if (!audioContext) audioContext = new AudioContextClass();
        if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
        return audioContext;
    }

    function getLobbyVolumePercent() {
        const stored = localStorage.getItem('gwent_lobby_volume');
        if (stored === null) return 0;
        const value = Number(stored);
        return Number.isFinite(value) ? Math.max(0, Math.min(200, value)) : 0;
    }

    function initLobbyMusic() {
        const audio = $('#lobbyMusic');
        const tracks = [
            'asset/music/A%20Watering%20Hole%20In%20The%20Harbor.mp3',
            'asset/music/A%20Tavern%20On%20The%20Riverbank.mp3'
        ];
        audio.src = tracks[Math.floor(Math.random() * tracks.length)];
        const setVolume = () => {
            const percent = getLobbyVolumePercent();
            if (percent <= 0) {
                audio.muted = true;
                audio.pause();
                return false;
            }
            const volume = percent / 100;
            audio.muted = false;
            const context = getAudioContext();
            if (context) {
                if (!musicSource) {
                    musicSource = context.createMediaElementSource(audio);
                }
                audio.volume = 1;
                musicSource.disconnect();
                const gain = audio._lobbyGain || context.createGain();
                audio._lobbyGain = gain;
                gain.gain.value = volume;
                musicSource.connect(gain);
                gain.connect(context.destination);
            } else {
                audio.volume = Math.min(1, volume);
            }
            return true;
        };
        const startMusic = () => {
            document.removeEventListener('pointerdown', startMusic);
            document.removeEventListener('keydown', startMusic);
            if (setVolume()) audio.play().catch(() => {});
        };
        setVolume();
        document.addEventListener('pointerdown', startMusic);
        document.addEventListener('keydown', startMusic);
        $('#lobbyVolume').addEventListener('input', () => {
            localStorage.setItem('gwent_lobby_volume', $('#lobbyVolume').value);
            $('#lobbyVolumeValue').textContent = $('#lobbyVolume').value + '%';
            if (setVolume() && audio.paused) audio.play().catch(() => {});
        });
    }

    function setOptionalPanel(name) {
        const isCurrent = optionalPanel.classList.contains('open') &&
            $(`[data-panel="${name}"]`, optionalPanel) &&
            !$(`[data-panel="${name}"]`, optionalPanel).hidden;
        if (isCurrent) {
            optionalPanel.classList.remove('open');
            app.classList.remove('has-optional');
            optionalPanel.setAttribute('aria-hidden', 'true');
            updatePanelLayout();
            return;
        }
        $$('.optional-content', optionalPanel).forEach(panel => {
            panel.hidden = panel.dataset.panel !== name;
        });
        optionalPanel.classList.add('open');
        app.classList.add('has-optional');
        optionalPanel.setAttribute('aria-hidden', 'false');
        updatePanelLayout();
        if (name === 'account') refreshAccountPanel();
        if (name === 'info') renderInfoContent();
    }

    function selectFriendsTab(tab) {
        state.friendsTab = tab;
        $$('[data-friends-tab]').forEach(button => {
            button.classList.toggle('active', button.dataset.friendsTab === tab);
        });
        renderFriendsTab();
    }

    function openAccountFriends() {
        const accountPanel = $('[data-panel="account"]', optionalPanel);
        if (!optionalPanel.classList.contains('open') || accountPanel.hidden) {
            setOptionalPanel('account');
        }
        selectFriendsTab('friends');
    }

    function initializeCustomScrollbars() {
        $$('.custom-scroll').forEach(wrapper => {
            const content = $('.scroll-content', wrapper);
            const track = $('.scrollbar-track', wrapper);
            const thumb = $('.scrollbar-thumb', track);
            let thumbHeight = 0;
            let dragStartY = 0;
            let dragStartScroll = 0;

            const update = () => {
                const trackHeight = track.clientHeight;
                const maxScroll = content.scrollHeight - content.clientHeight;
                if (trackHeight <= 0 || maxScroll <= 0) {
                    track.hidden = true;
                    return;
                }
                track.hidden = false;
                thumbHeight = Math.min(trackHeight, Math.max(34,
                    trackHeight * content.clientHeight / content.scrollHeight));
                const maxThumbTravel = trackHeight - thumbHeight;
                const scrollProgress = content.scrollTop / maxScroll;
                thumb.style.height = `${thumbHeight}px`;
                thumb.style.top = `${maxThumbTravel * scrollProgress}px`;
                thumb.setAttribute('aria-valuenow', String(Math.round(scrollProgress * 100)));
            };

            content.addEventListener('scroll', update, { passive: true });
            track.addEventListener('pointerdown', event => {
                if (event.target === thumb || thumb.contains(event.target)) return;
                const maxScroll = content.scrollHeight - content.clientHeight;
                const maxThumbTravel = track.clientHeight - thumbHeight;
                if (maxThumbTravel > 0) {
                    content.scrollTop = Math.max(0, Math.min(1,
                        (event.offsetY - thumbHeight / 2) / maxThumbTravel)) * maxScroll;
                }
            });
            thumb.addEventListener('pointerdown', event => {
                event.preventDefault();
                dragStartY = event.clientY;
                dragStartScroll = content.scrollTop;
                thumb.setPointerCapture(event.pointerId);
            });
            thumb.addEventListener('pointermove', event => {
                if (!thumb.hasPointerCapture(event.pointerId)) return;
                const maxScroll = content.scrollHeight - content.clientHeight;
                const maxThumbTravel = track.clientHeight - thumbHeight;
                if (maxThumbTravel > 0) {
                    content.scrollTop = dragStartScroll +
                        (event.clientY - dragStartY) * maxScroll / maxThumbTravel;
                }
            });
            ['pointerup', 'pointercancel'].forEach(type => thumb.addEventListener(type, event => {
                if (thumb.hasPointerCapture(event.pointerId)) thumb.releasePointerCapture(event.pointerId);
            }));
            thumb.addEventListener('keydown', event => {
                const page = content.clientHeight;
                const keyDeltas = {
                    ArrowDown: 40,
                    ArrowUp: -40,
                    PageDown: page,
                    PageUp: -page,
                    Home: -content.scrollTop,
                    End: content.scrollHeight - content.clientHeight - content.scrollTop
                };
                if (!Object.prototype.hasOwnProperty.call(keyDeltas, event.key)) return;
                event.preventDefault();
                content.scrollTop += keyDeltas[event.key];
            });

            if (window.ResizeObserver) {
                const resizeObserver = new ResizeObserver(update);
                resizeObserver.observe(wrapper);
                resizeObserver.observe(content);
            }
            new MutationObserver(update).observe(content, {
                childList: true,
                subtree: true,
                characterData: true
            });
            update();
        });
    }

    function animateFooterReflow(updateLayout) {
        const actions = $$('.footer-action', mainContainer);
        const startingRects = actions.map(action => action.getBoundingClientRect());
        updateLayout();
        const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 180 : 450;
        requestAnimationFrame(() => {
            actions.forEach((action, index) => {
                action.getAnimations().forEach(animation => animation.cancel());
                const nextRect = action.getBoundingClientRect();
                const deltaX = startingRects[index].left - nextRect.left;
                const deltaY = startingRects[index].top - nextRect.top;
                if (Math.abs(deltaX) < 1 && Math.abs(deltaY) < 1) return;
                action.animate([
                    { transform: `translate(${deltaX}px, ${deltaY}px)` },
                    { transform: 'translate(0, 0)' }
                ], { duration, easing: 'ease-in-out' });
            });
        });
    }

    function closeSelection() {
        animateFooterReflow(() => {
            selectionPanel.classList.remove('open');
            app.classList.remove('has-selection');
            updatePanelLayout();
        });
        selectionPanel.setAttribute('aria-hidden', 'true');
    }

    function activateModeCard(activeTab) {
        const modeCardList = $('.mode-card-list');
        if (!activeTab || !modeCardList) return;
        const selectedTab = $('.mode-tab.selected');
        const viewingTab = $('.mode-tab.viewing');
        modeCardList.classList.add('card-active');
        modeCardList.classList.toggle('suppress-selected', Boolean(selectedTab && selectedTab !== activeTab));
        modeCardList.classList.toggle('suppress-viewing', Boolean(viewingTab && viewingTab !== activeTab));
    }

    function restoreSelectedModeCard() {
        const modeCardList = $('.mode-card-list');
        const targetTab = state.selectionTab === 'mode'
            ? ($('.mode-tab.viewing') || $('.mode-tab.selected'))
            : $('.mode-tab.selected');
        if (modeCardList) {
            modeCardList.classList.remove('suppress-selected');
            modeCardList.classList.remove('suppress-viewing');
        }
        activateModeCard(targetTab);
    }

    function openSelection() {
        animateFooterReflow(() => {
            selectionPanel.classList.add('open');
            app.classList.add('has-selection');
            updatePanelLayout();
        });
        selectionPanel.setAttribute('aria-hidden', 'false');
        $('#lobbyView').hidden = false;
        $('#modeView').hidden = true;
        state.selectionTab = 'lobby';
        state.viewedMode = state.selectedMode;
        $$('.mode-tab').forEach(tab => {
            const selected = tab.dataset.mode === state.selectedMode;
            tab.classList.toggle('selected', selected);
            tab.classList.remove('viewing');
            tab.setAttribute('aria-pressed', String(selected));
        });
        $('#modeHome').classList.add('active');
        $('#modeHoverName').textContent = t('game.lobbyShort');
        renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
        requestAnimationFrame(() => activateModeCard($('.mode-tab.selected')));
    }

    function closeOptionalPanel() {
        optionalPanel.classList.remove('open');
        app.classList.remove('has-optional');
        optionalPanel.setAttribute('aria-hidden', 'true');
        updatePanelLayout();
    }

    function updatePanelLayout() {
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = document.documentElement.clientHeight;
        const optionalOpen = optionalPanel.classList.contains('open');
        const selectionOpen = selectionPanel.classList.contains('open');
        const scale = Math.min(viewportWidth / 1920, viewportHeight / 1080);
        const mainNaturalWidth = 730 * scale;
        const mainCompactWidth = 220 * scale;
        const optionalWidth = optionalOpen ? 500 * scale : 0;
        const selectionWidth = selectionOpen ? 1050 * scale : 0;
        const activePanels = 1 + Number(optionalOpen) + Number(selectionOpen);
        const minimumGap = 12 * scale;
        const needsCompactMain = optionalOpen && selectionOpen &&
            mainNaturalWidth + optionalWidth + selectionWidth + minimumGap * (activePanels + 1) > viewportWidth;
        const mainWidth = needsCompactMain ? mainCompactWidth : mainNaturalWidth;
        const panelWidth = mainWidth + optionalWidth + selectionWidth;
        const gap = Math.max(0, (viewportWidth - panelWidth) / (activePanels + 1));
        const gapMainOptional = optionalOpen ? gap : 0;
        const gapOptionalSelection = selectionOpen ? gap : 0;
        const sideGap = gap;

        document.documentElement.style.setProperty('--ui-scale', String(scale));
        app.style.setProperty('--ui-scale', String(scale));
        app.style.setProperty('--main-width', `${mainWidth}px`);
        app.style.setProperty('--main-bar-width', `${(needsCompactMain ? 150 : 550) * scale}px`);
        app.style.setProperty('--optional-width', `${optionalWidth}px`);
        app.style.setProperty('--selection-width', `${selectionWidth}px`);
        app.style.setProperty('--layout-columns', [
            sideGap,
            mainWidth,
            gapMainOptional,
            optionalWidth,
            gapOptionalSelection,
            selectionWidth,
            sideGap
        ].map(value => `${value}px`).join(' '));
        app.classList.toggle('compact-main', needsCompactMain);
    }

    function setSelectionTab(tab) {
        const isLobby = tab === 'lobby';
        state.selectionTab = tab;
        $('#lobbyView').hidden = !isLobby;
        $('#modeView').hidden = isLobby;
        $('#modeHome').classList.toggle('active', isLobby);
        if (isLobby) {
            $$('.mode-tab.viewing').forEach(item => item.classList.remove('viewing'));
        }
        refreshModeHoverName();
    }

    function getModeDisplayLabel(modeKey) {
        const tab = $(`[data-mode="${modeKey}"]`);
        if (!tab) return '';
        const tryb = getTrybForMode(modeKey);
        const status = tryb && String(tryb.stan) === '3'
            ? ` — ${t('concept')}`
            : tryb && String(tryb.stan) === '2'
                ? ` — ${t('beta')}`
                : '';
        return `${tab.title}${status}`;
    }

    function refreshModeHoverName() {
        const label = $('#modeHoverName');
        if (state.selectionTab === 'lobby') {
            label.textContent = t('game.lobbyShort');
            return;
        }
        label.textContent = getModeDisplayLabel(state.viewedMode || state.selectedMode);
    }

    const modeTrybKeys = {
        classic: 'tryb.klasyczny',
        four: 'tryb.1v1v1v1',
        timed: 'tryb.czasowy',
        cyberpunk: 'tryb.cyberpunkowy',
        immersive: 'tryb.imersywny'
    };

    const modeChangelogKeys = {
        classic: 'version1',
        four: 'version2',
        timed: 'version3',
        cyberpunk: 'version4',
        immersive: 'version5'
    };

    const modeLocaleKeys = {
        classic: ['game.classic', 'game.classicDescription'],
        four: ['game.modeFour', 'opis.1v1v1v1'],
        timed: ['game.timedMode', 'opis.czasowy'],
        cyberpunk: ['tryb.cyberpunkowy', 'opis.cyberpunkowy'],
        immersive: ['tryb.imersywny', 'opis.imersywny']
    };

    function getTrybForMode(modeKey) {
        const trybKey = modeTrybKeys[modeKey];
        const definitions = window.trybyData || [];
        return definitions.find(definition => definition.nazwa === trybKey) || null;
    }

    function getLatestModeUpdate(modeKey) {
        const list = Array.isArray(window.wersja) ? window.wersja : [];
        const versionField = modeChangelogKeys[modeKey];
        const entry = versionField ? list.find(item => item && item[versionField] != null) : null;
        if (!entry) return null;
        return { version: entry[versionField], date: entry.data || '—' };
    }

    function isModeSelectable(modeKey) {
        const tryb = getTrybForMode(modeKey);
        return Boolean(tryb && (String(tryb.stan) === '1' || String(tryb.stan) === '2'));
    }

    function getSavedModifiers() {
        try {
            const parsed = JSON.parse(localStorage.getItem('gwent_beta_modifiers') || '{}');
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (error) {
            return {};
        }
    }

    function normalizeModifierIcon(icon) {
        if (!icon) return '';
        return icon.replace(/^public\//, '').replace(/^\/+/, '');
    }

    function resetModeModifierDetails(hasModifiers) {
        const detailsBox = $('#modeModifierDetails');
        const nameEl = $('#modeModifierName');
        const descEl = $('#modeModifierDesc');
        if (!detailsBox || !nameEl || !descEl) return;
        detailsBox.hidden = !hasModifiers;
        if (!hasModifiers) return;
        nameEl.textContent = '';
        descEl.textContent = t('modifier.hoverHint');
        descEl.classList.add('is-hint');
    }

    function renderModeModifiers(modeKey, selector = '#lobbyView .modifiers, .mode-modifiers') {
        const tryb = getTrybForMode(modeKey);
        const modifierMap = tryb && tryb.mod ? Object.values(tryb.mod) : [];
        const savedModifiers = getSavedModifiers();
        const containers = $$(selector);

        containers.forEach(container => {
            const isModeContainer = container.classList.contains('mode-modifiers');
            container.hidden = modifierMap.length === 0;
            if (isModeContainer) {
                const heading = $('#modeModifiersHeading');
                if (heading) heading.hidden = modifierMap.length === 0;
                resetModeModifierDetails(modifierMap.length > 0);
            }
            if (modifierMap.length === 0) return;
            container.querySelectorAll('.modifier, .modifier-description').forEach(element => element.remove());

            const label = container.querySelector(':scope > span:first-child');
            modifierMap.forEach((modifier, index) => {
                const modKey = `mod${index + 1}`;
                const concept = String(modifier.stan) === '3';
                const modTitle = t(modifier.name);
                const fullDescription = [t(modifier.description), t(modifier.info)].filter(Boolean).join(' — ');
                const button = document.createElement('button');
                button.type = 'button';
                button.className = `modifier${concept ? ' concept' : ''}`;
                button.dataset.mod = modKey;
                button.dataset.modName = concept ? `${modTitle} — ${t('concept')}` : modTitle;
                button.dataset.modDesc = fullDescription;
                button.dataset.hover = concept
                    ? `${modTitle} — ${t('concept')}`
                    : t(modifier.description);
                button.dataset.info = [modTitle, t(modifier.description), t(modifier.info)].filter(Boolean).join(' — ');
                button.title = concept ? `${modTitle} — ${t('concept')}` : modTitle;
                if (concept) button.setAttribute('aria-disabled', 'true');

                const image = document.createElement('img');
                image.src = normalizeModifierIcon(modifier.icon);
                image.alt = modTitle;
                button.appendChild(image);
                container.insertBefore(button, container.querySelector('.modifier-description') ||
                    container.querySelector('.tooltip-icon') || null);

                if (!concept) {
                    const active = Object.prototype.hasOwnProperty.call(savedModifiers, modKey)
                        ? savedModifiers[modKey] === true
                        : modifier.dom === 'on';
                    button.classList.toggle('active', active);
                    button.classList.toggle('locked', !canEditLobbyConfig());
                }
            });

            if (isModeContainer) return;
            let description = container.querySelector('.modifier-description');
            if (!description) {
                description = document.createElement('p');
                description.className = 'modifier-description';
                description.id = 'modifierDescription';
                description.setAttribute('aria-live', 'polite');
                container.insertBefore(description, container.querySelector('.tooltip-icon'));
            }
            if (label) label.textContent = t('game.modifiers');
        });

        bindDynamicModifierEvents();
    }

    function bindDynamicModifierEvents() {
        $$('.modifier').forEach(button => {
            const isModeButton = Boolean(button.closest('#modeView'));
            const showDescription = () => {
                if (isModeButton) {
                    const nameEl = $('#modeModifierName');
                    const descEl = $('#modeModifierDesc');
                    if (nameEl) nameEl.textContent = button.dataset.modName || '';
                    if (descEl) {
                        descEl.textContent = button.dataset.modDesc || '';
                        descEl.classList.remove('is-hint');
                    }
                    return;
                }
                const description = $('#modifierDescription');
                if (description) description.textContent = button.dataset.hover || '';
                const infoIcon = $('#lobbyView .tooltip-icon');
                if (infoIcon) infoIcon.dataset.tip = button.dataset.info || '';
            };
            if (!button.dataset.dynamicBound) {
                button.dataset.dynamicBound = 'true';
                button.addEventListener('mouseenter', showDescription);
                button.addEventListener('focus', showDescription);
                button.addEventListener('click', showDescription);
            }
            if (button.disabled || button.classList.contains('concept') || button.getAttribute('aria-disabled') === 'true') return;
            if (!button.dataset.toggleBound) {
                button.dataset.toggleBound = 'true';
                button.addEventListener('click', () => {
                    if (!canEditLobbyConfig()) {
                        showToast(t('toast.hostControlsMode'));
                        return;
                    }
                    const active = !button.classList.contains('active');
                    const modifiers = getSavedModifiers();
                    modifiers[button.dataset.mod] = active;
                    localStorage.setItem('gwent_beta_modifiers', JSON.stringify(modifiers));
                    $$(`.modifier[data-mod="${button.dataset.mod}"]`).forEach(toggle => {
                        if (!toggle.classList.contains('concept')) toggle.classList.toggle('active', active);
                    });
                    syncLobbyConfig();
                });
            }
        });
    }

    function canEditLobbyConfig() {
        return !state.gameCode || state.isPlayer1 || state.opponentCanEditMode;
    }

    function emitLobbyMessage(message) {
        if (!socket || !state.gameCode) return;
        if (state.isPlayer1) {
            if (!state.opponentId) return;
            socket.emit('send-to-p2', { player2Id: state.opponentId, message });
        } else {
            socket.emit('send-to-p1', { gameCode: state.gameCode, message });
        }
    }

    function syncLobbyConfig() {
        if (!canEditLobbyConfig() || !state.gameCode || !state.opponentId) return;
        emitLobbyMessage({
            type: 'lobby-config-sync',
            selectedMode: state.selectedMode,
            modifiers: getSavedModifiers()
        });
    }

    function applySyncedLobbyConfig(payload) {
        if (!payload || typeof payload !== 'object') return;
        if (Object.prototype.hasOwnProperty.call(payload, 'allowed')) {
            state.opponentCanEditMode = Boolean(payload.allowed);
        }
        if (payload.selectedMode && isModeSelectable(payload.selectedMode)) {
            state.selectedMode = payload.selectedMode;
            $$('.mode-tab').forEach(tab => {
                const selected = tab.dataset.mode === state.selectedMode;
                tab.classList.toggle('selected', selected);
                tab.setAttribute('aria-pressed', String(selected));
            });
            const selectedLocale = modeLocaleKeys[state.selectedMode] || modeLocaleKeys.classic;
            $('#selectedGameName').textContent = t(selectedLocale[0]);
        }
        if (payload.modifiers && typeof payload.modifiers === 'object' && !Array.isArray(payload.modifiers)) {
            localStorage.setItem('gwent_beta_modifiers', JSON.stringify(payload.modifiers));
        }
        renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
        renderModeDetails(state.viewedMode || state.selectedMode);
        updateLobbyStatus({});
    }

    function resolveModePreviewImage(obraz) {
        const cleaned = normalizeModifierIcon(obraz);
        if (!cleaned) return '/asset/tryby/tymczasem.webp';
        return `/${cleaned.includes('/') ? cleaned : `assets/${cleaned}`}`;
    }

    function renderModeDetails(modeKey) {
        state.viewedMode = modeKey;
        const tryb = getTrybForMode(modeKey);
        const selected = modeLocaleKeys[modeKey] || modeLocaleKeys.classic;
        const title = $('#modeView h2');
        const description = $('#modeView .mode-preview p');
        const previewImg = $('#modeView .mode-preview > img');
        const previewVideo = $('#modeView .mode-preview > video');
        if (title) title.textContent = t(selected[0]);
        if (description) description.textContent = t(selected[1]);
        if (previewImg && previewVideo) {
            const mediaSrc = resolveModePreviewImage(tryb && tryb.obraz);
            if (/\.mp4(?:$|[?#])/i.test(mediaSrc)) {
                previewImg.hidden = true;
                previewVideo.hidden = false;
                previewVideo.onerror = () => {
                    previewVideo.onerror = null;
                    previewVideo.pause();
                    previewVideo.hidden = true;
                    previewImg.src = '/asset/tryby/tymczasem.webp';
                    previewImg.hidden = false;
                };
                previewVideo.src = mediaSrc;
                previewVideo.load();
            } else {
                previewVideo.onerror = null;
                previewVideo.pause();
                previewVideo.removeAttribute('src');
                previewVideo.load();
                previewVideo.hidden = true;
                previewImg.onerror = () => {
                    previewImg.onerror = null;
                    previewImg.src = '/asset/tryby/tymczasem.webp';
                };
                previewImg.src = mediaSrc;
                previewImg.hidden = false;
            }
        }

        const selectButton = $('#selectModeButton');
        if (selectButton) {
            const selectable = isModeSelectable(modeKey);
            selectButton.hidden = !selectable;
            if (selectable) {
                const alreadySelected = state.selectedMode === modeKey;
                selectButton.disabled = alreadySelected || !canEditLobbyConfig();
                selectButton.textContent = t(alreadySelected ? 'game.selectedButton' : 'game.selectMode');
            }
        }

        const versionInfo = $('#modeVersionInfo');
        if (versionInfo) {
            const latest = getLatestModeUpdate(modeKey);
            versionInfo.textContent = latest ? t('game.modeVersion', latest) : t('game.modeNoUpdates');
        }

        renderAltCardsToggle();
        renderModeModifiers(modeKey, '#modeView .mode-modifiers');
    }

    const ALTER_CARDS_KEY = 'gwent_alter_cards';
    function isAltCardsActive() {
        try {
            return localStorage.getItem(ALTER_CARDS_KEY) === 'true';
        } catch (error) {
            return false;
        }
    }

    function renderAltCardsToggle() {
        const row = $('#modeAltCardsRow');
        const toggle = $('#altCardsToggle');
        const label = $('#altCardsLabel');
        if (!row || !toggle || !label) return;
        row.hidden = state.viewedMode !== 'classic';
        const active = isAltCardsActive();
        toggle.classList.toggle('is-alt-active', active);
        toggle.setAttribute('aria-pressed', String(active));
        label.textContent = t(active ? 'game.altCardsActive' : 'game.altCardsDisabled');
    }

    function getNickname() {
        const input = $('#accountNickname');
        const value = input && input.value.trim();
        return value || (state.account && state.account.profile.nickname) || state.nickname;
    }

    function saveToken(code, token) {
        if (code && token) localStorage.setItem('gwent_token_' + code, token);
    }

    function updateLobbyStatus(data) {
        const mine = state.isPlayer1 ? 'player1' : 'player2';
        const other = state.isPlayer1 ? 'player2' : 'player1';
        const prevOpponentId = state.opponentId;
        const has = key => Object.prototype.hasOwnProperty.call(data, key);
        const myNickname = has(mine + 'Nickname') ? data[mine + 'Nickname'] : null;
        if (has(other + 'Nickname')) state.opponentName = data[other + 'Nickname'];
        if (has(other + 'Id')) state.opponentId = data[other + 'Id'];
        if (has(other + 'Connected')) state.opponentConnected = Boolean(data[other + 'Connected']);
        if (has(mine + 'Ready')) state.myReady = Boolean(data[mine + 'Ready']);
        if (has(other + 'Ready')) state.opponentReady = Boolean(data[other + 'Ready']);

        $('#playerNickname').textContent = myNickname || getNickname();
        const opponent = $('#opponentStatus');
        const name = state.opponentName || (state.opponentConnected ? t('lobby.connectedPlayer') : t('lobby.waiting'));
        $('#opponentName').textContent = name;
        updateInviteLobbyButton();
        const readiness = $('.ready-state', opponent);
        readiness.classList.toggle('ready', state.opponentReady);
        readiness.textContent = state.opponentReady ? t('lobby.ready') : t('lobby.notReady');
        const playerReadiness = $('#playerReadyState');
        playerReadiness.classList.toggle('ready', state.myReady);
        playerReadiness.textContent = state.myReady ? t('lobby.ready') : t('lobby.notReady');

        const editToggle = $('#toggleOpponentEdit');
        if (editToggle) {
            const canToggle = Boolean(state.isPlayer1 && state.gameCode && state.opponentId);
            editToggle.setAttribute('aria-disabled', String(!canToggle));
            editToggle.classList.toggle('active', Boolean(state.opponentId && state.opponentCanEditMode));
            editToggle.setAttribute('aria-pressed', String(Boolean(state.opponentId && state.opponentCanEditMode)));
        }
        const kickButton = $('#kickOpponentBtn');
        if (kickButton) {
            kickButton.hidden = !Boolean(state.isPlayer1 && state.gameCode && state.opponentId);
        }

        if (state.isPlayer1 && state.opponentId && state.opponentId !== prevOpponentId) {
            emitLobbyMessage({
                type: 'mode-edit-permission',
                allowed: state.opponentCanEditMode,
                selectedMode: state.selectedMode,
                modifiers: getSavedModifiers()
            });
        }

        const readyButton = $('#readyButton');
        readyButton.disabled = !state.gameCode || !state.opponentId;
        readyButton.textContent = state.myReady ? t('lobby.cancelReady') : t('lobby.ready');
        $('#startGameButton').hidden = true;
        updateCountdown();
    }

    function updateInviteLobbyButton() {
        const button = $('#inviteLobbyFriend');
        button.hidden = Boolean(state.opponentId);
        button.disabled = !(state.account && state.account.user);
    }

    function updateCountdown() {
        const display = $('#countdownDisplay');
        const ready = Boolean(state.gameCode && state.opponentId && state.myReady && state.opponentReady);
        if (!ready) {
            if (countdownTimer) {
                clearInterval(countdownTimer);
                countdownTimer = null;
            }
            countdownSeconds = 0;
            if (display) display.textContent = '';
            return;
        }
        if (countdownTimer) {
            if (display && countdownSeconds > 0) {
                display.textContent = t('toast.start', { seconds: countdownSeconds });
            }
            return;
        }
        countdownSeconds = 5;
        if (display) display.textContent = t('toast.start', { seconds: countdownSeconds });
        countdownTimer = setInterval(() => {
            countdownSeconds -= 1;
            if (countdownSeconds > 0) {
                if (display) display.textContent = t('toast.start', { seconds: countdownSeconds });
                return;
            }
            clearInterval(countdownTimer);
            countdownTimer = null;
            if (display) display.textContent = t('toast.start', { seconds: 0 });
        }, 1000);
    }

    function setNickname(nickname) {
        state.nickname = nickname;
        $('#playerNickname').textContent = nickname;
        if (socket && state.gameCode) {
            socket.emit('set-nickname', { gameCode: state.gameCode, isPlayer1: state.isPlayer1, nickname });
        }
    }

    function renderLobbyCode() {
        $('#lobbyCode').textContent = t('lobby.code', { code: state.gameCode || '—' });
        $('#copyInvite').disabled = !state.gameCode;
        $('#copyInvite').hidden = !state.gameCode;
        $('#copyCode').disabled = !state.gameCode;
        $('#regenerateCode').disabled = !state.isPlayer1;
        $('#lobbyCreatedActions').hidden = !state.gameCode;
        $('#createLobby').hidden = Boolean(state.gameCode);
    }

    function createLobby() {
        if (!socket || !socket.connected) {
            showToast(t('toast.serverUnavailable'));
            return;
        }
        if (state.gameCode) {
            leaveCurrentLobby();
        }
        state.isPlayer1 = true;
        state.myReady = false;
        state.opponentReady = false;
        state.opponentCanEditMode = false;
        socket.emit('create-game');
        setNickname(getNickname());
    }

    function regenerateLobby() {
        if (!state.isPlayer1) {
            showToast(t('toast.hostOnlyCode'));
            return;
        }
        const now = Date.now();
        if (state.lobbyRefreshAvailableAt && now < state.lobbyRefreshAvailableAt) {
            const remaining = Math.ceil((state.lobbyRefreshAvailableAt - now) / 1000);
            showToast(remaining + ' s');
            return;
        }
        state.lobbyRefreshAvailableAt = now + 20000;
        leaveCurrentLobby();
        state.isPlayer1 = true;
        setTimeout(() => socket.emit('create-game'), 150);
    }

    function joinLobby(code) {
        const normalized = String(code || '').trim();
        if (!/^\d{6}$/.test(normalized)) {
            showToast(t('toast.invalidCode'));
            $('#joinCode').focus();
            return;
        }
        if (!socket || !socket.connected) {
            showToast(t('toast.serverUnavailable'));
            return;
        }
        if (normalized === state.gameCode) {
            showToast(t('toast.ownLobby'));
            return;
        }
        if (state.gameCode) leaveCurrentLobby();
        state.gameCode = normalized;
        state.isPlayer1 = false;
        const token = localStorage.getItem('gwent_token_' + normalized);
        socket.emit('join-game', { gameCode: normalized, nickname: getNickname(), token: token || undefined });
        renderLobbyCode();
    }

    function leaveCurrentLobby() {
        if (!state.gameCode || !socket) return;
        const key = 'gwent_token_' + state.gameCode;
        if (state.isPlayer1) socket.emit('p1Left');
        else socket.emit('p2Left');
        localStorage.removeItem(key);
        state.gameCode = null;
        state.joined = false;
        state.myReady = false;
        state.opponentReady = false;
        state.opponentId = null;
        state.opponentName = null;
        state.opponentConnected = false;
        state.opponentCanEditMode = false;
        renderLobbyCode();
        updateLobbyStatus({});
        renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
        renderModeDetails(state.viewedMode || state.selectedMode);
    }

    function startGame() {
        if (!state.gameCode || !state.isPlayer1 || !state.myReady || !state.opponentReady) return;
        socket.emit('send-to-p2', {
            player2Id: state.opponentId,
            message: { type: 'start-game' }
        });
        goToGame();
    }

    function goToGame() {
        if (!state.gameCode || navigatingToGame) return;
        navigatingToGame = true;
        const nickname = getNickname();
        localStorage.setItem('nickname', nickname);
        localStorage.setItem(`gwent_host_${state.gameCode}`, String(state.isPlayer1));
        const isFullscreen = Boolean(document.fullscreenElement);
        localStorage.setItem('gwent_fullscreen_pref', String(isFullscreen));
        window.location.href = `/classic/code=${encodeURIComponent(state.gameCode)}?host=${state.isPlayer1}&nick=${encodeURIComponent(nickname)}`;
    }

    async function copyText(value) {
        try {
            await navigator.clipboard.writeText(value);
            showToast(t('toast.copied'));
        } catch (error) {
            console.error('[BETA] Nie udało się skopiować tekstu.', error);
            showToast(t('toast.copyFailed'));
        }
    }

    function initSocket() {
        if (typeof window.io !== 'function') {
            showToast(t('toast.lobbyServerRequired'));
            return;
        }
        socket = window.io({ auth: { nickname: getNickname() } });
        socket.on('site-alert', alert => applyActiveAlert(alert, true));
        socket.on('connect', () => {
            socket.emit('watch-friends');
            updateAccountActivityDot();
            if (state.gameCode && !state.joined) {
                const token = localStorage.getItem('gwent_token_' + state.gameCode);
                socket.emit('join-game', { gameCode: state.gameCode, nickname: getNickname(), token: token || undefined });
            }
        });
        socket.on('disconnect', updateAccountActivityDot);
        socket.on('account-activity', data => {
            state.accountActivity = data && ['lobby', 'game'].includes(data.status)
                ? data.status
                : null;
            updateAccountActivityDot();
        });
        socket.on('friend-presence-list', data => {
            state.friendActivities = new Map((data && Array.isArray(data.users) ? data.users : [])
                .filter(user => user && user.userId && ['lobby', 'game'].includes(user.status))
                .map(user => [String(user.userId), user.status]));
            renderFriendsTab();
        });
        socket.on('friend-presence', data => {
            if (!data || !data.userId) return;
            if (data.status === 'lobby' || data.status === 'game') {
                state.friendActivities.set(String(data.userId), data.status);
            } else {
                state.friendActivities.delete(String(data.userId));
            }
            renderFriendsTab();
        });
        socket.on('friend-request-received', data => {
            if (!data || !data.userId || !data.nickname) return;
            const userId = String(data.userId);
            state.friendRequestToasts.set(userId, {
                userId,
                nickname: data.nickname,
                expiresAt: Date.now() + 15000
            });
            updateNotificationBadge();
            if (state.account && state.account.user) loadFriends();
        });
        socket.on('friend-requests-updated', () => {
            if (state.account && state.account.user) loadFriends();
        });
        socket.on('friend-profile-updated', () => {
            if (state.account && state.account.user) loadFriends();
        });
        socket.on('game-invite', invitation => {
            if (!invitation || typeof invitation.id !== 'string') return;
            const pendingInvite = Object.assign({}, invitation);
            state.gameInvitations.set(invitation.id, pendingInvite);
            state.gameInviteToasts.set(invitation.id, Object.assign({}, pendingInvite, {
                expiresAt: Date.now() + 15000
            }));
            updateNotificationBadge();
        });
        socket.on('game-invite-cancelled', data => {
            if (!data || !data.id) return;
            const existed = state.gameInvitations.delete(data.id);
            state.gameInviteToasts.delete(data.id);
            updateNotificationBadge();
            if (!existed) return;
            if (data.reason === 'lobby-occupied') showToast(t('friends.lobbyOccupied'));
            else if (data.reason === 'lobby-closed') showToast(t('notifications.invitationCancelled'));
        });
        socket.on('game-invites-list', invitations => {
            if (!Array.isArray(invitations)) return;
            state.gameInvitations = new Map(invitations
                .filter(invitation => invitation && typeof invitation.id === 'string')
                .map(invitation => [invitation.id, invitation]));
            updateNotificationBadge();
        });
        socket.on('game-invite-error', reason => {
            const messageKey = {
                'login-required': 'friends.loginRequired',
                'lobby-unavailable': 'friends.lobbyUnavailable',
                'player-offline': 'friends.playerOffline',
                'lobby-occupied': 'friends.lobbyOccupied',
                'server-error': 'friends.inviteFailed'
            }[reason] || 'friends.inviteFailed';
            showToast(t(messageKey));
        });
        socket.on('game-invite-sent', () => {
            if (!selectionPanel.classList.contains('open')) openSelection();
            showToast(t('notifications.inviteSent'));
        });
        socket.on('game-invite-response', data => {
            showToast(t(data && data.accepted
                ? 'notifications.invitedAccepted'
                : 'notifications.invitedDeclined'));
        });
        socket.on('game-invite-accepted', data => {
            if (!data || !/^\d{6}$/.test(String(data.gameCode))) return;
            openSelection();
            joinLobby(data.gameCode);
        });
        socket.on('game-created', data => {
            state.gameCode = data.gameCode;
            state.isPlayer1 = true;
            state.joined = true;
            state.opponentId = null;
            state.myReady = false;
            state.opponentReady = false;
            state.opponentCanEditMode = false;
            saveToken(data.gameCode, data.token);
            socket.emit('set-nickname', { gameCode: data.gameCode, isPlayer1: true, nickname: getNickname() });
            renderLobbyCode();
            updateLobbyStatus({});
            $('#lobbyCreatedActions').hidden = false;
            $('#createLobby').hidden = true;
            showToast(t('toast.lobbyCreated'));
        });
        socket.on('join-success', data => {
            state.gameCode = data.gameCode;
            state.isPlayer1 = Boolean(data.isPlayer1);
            state.joined = true;
            state.opponentId = state.isPlayer1 ? data.player2Id : data.player1Id;
            state.opponentCanEditMode = false;
            saveToken(data.gameCode, data.token);
            if (data.resumeGame) {
                goToGame();
                return;
            }
            socket.emit('set-nickname', { gameCode: data.gameCode, isPlayer1: state.isPlayer1, nickname: getNickname() });
            renderLobbyCode();
            renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
            renderModeDetails(state.viewedMode || state.selectedMode);
            showToast(t('toast.joinedLobby'));
        });
        socket.on('join-error', (message, errorCode, extra) => {
            state.gameCode = null;
            state.joined = false;
            state.opponentId = null;
            state.opponentName = null;
            state.opponentConnected = false;
            state.opponentCanEditMode = false;
            renderLobbyCode();
            updateLobbyStatus({});
            let joinError;
            if (errorCode === 'kickedBan') {
                joinError = t('toast.kickedBan', { seconds: (extra && extra.seconds) || 30 });
            } else if (errorCode === 'gameEnded') {
                joinError = t('toast.gameEnded');
            } else if (errorCode === 'gameFull' || message === 'Gra jest już pełna!') {
                joinError = t('toast.gameFull');
            } else if (errorCode === 'lobbyOccupied' || message === 'Lobby jest zajęte.') {
                joinError = t('friends.lobbyOccupied');
            } else {
                joinError = typeof message === 'string' ? message : t('toast.joinFailed');
            }
            showToast(joinError);
        });
        socket.on('kicked-from-lobby', data => {
            const kickedCode = (data && data.gameCode) || state.gameCode;
            if (kickedCode) localStorage.removeItem('gwent_token_' + kickedCode);
            state.gameCode = null;
            state.isPlayer1 = false;
            state.joined = false;
            state.myReady = false;
            state.opponentReady = false;
            state.opponentId = null;
            state.opponentName = null;
            state.opponentConnected = false;
            state.opponentCanEditMode = false;
            renderLobbyCode();
            updateLobbyStatus({});
            renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
            renderModeDetails(state.viewedMode || state.selectedMode);
            showToast(t('toast.kickedFromLobby'));
        });
        socket.on('opponent-kicked', () => {
            showToast(t('toast.opponentKicked'));
        });
        socket.on('opponent-status', updateLobbyStatus);
        socket.on('lobby-both-ready', () => {
            state.myReady = true;
            state.opponentReady = true;
            if (countdownTimer) {
                clearInterval(countdownTimer);
                countdownTimer = null;
            }
            updateCountdown();
        });
        socket.on('lobby-start-game', goToGame);
        const handleOpponentLeft = message => {
            state.opponentId = null;
            state.opponentName = null;
            state.opponentConnected = false;
            state.opponentReady = false;
            state.opponentCanEditMode = false;
            updateLobbyStatus({});
            showToast(typeof message === 'string' ? message : t('toast.opponentLeft'));
        };
        socket.on('opponent-left', handleOpponentLeft);
        socket.on('opponentLeft', handleOpponentLeft);
        socket.on('opponent-joined', data => {
            state.opponentId = data.opponentId || state.opponentId;
            if (state.isPlayer1 && state.opponentId) {
                emitLobbyMessage({
                    type: 'mode-edit-permission',
                    allowed: state.opponentCanEditMode,
                    selectedMode: state.selectedMode,
                    modifiers: getSavedModifiers()
                });
            }
            updateLobbyStatus({});
        });
        socket.on('message-from-p1', message => {
            if (message && message.type === 'start-game') goToGame();
            if (message && message.type === 'readiness-changed') {
                state.opponentReady = Boolean(message.ready);
                updateLobbyStatus({});
            }
            if (message && (message.type === 'mode-edit-permission' || message.type === 'lobby-config-sync')) {
                const hadPermission = state.opponentCanEditMode;
                applySyncedLobbyConfig(message);
                if (message.type === 'mode-edit-permission' && Boolean(message.allowed) !== hadPermission) {
                    showToast(t(message.allowed ? 'toast.opponentEditGranted' : 'toast.opponentEditRevoked'));
                }
            }
        });
        socket.on('message-from-p2', data => {
            const message = data && data.message;
            if (message && message.type === 'start-game') goToGame();
            if (message && message.type === 'readiness-changed') {
                state.opponentReady = Boolean(message.ready);
                updateLobbyStatus({});
            }
            if (message && message.type === 'lobby-config-sync' && state.opponentCanEditMode) {
                applySyncedLobbyConfig(message);
            }
        });
        socket.on('connect_error', error => {
            console.error('[BETA] Nie udało się połączyć z lobby.', error);
            showToast(t('toast.lobbyConnectionFailed'));
        });

        const inviteCode = new URLSearchParams(location.search).get('lobby');
        if (inviteCode && /^\d{6}$/.test(inviteCode)) {
            $('#joinCode').value = inviteCode;
            openSelection();
            socket.once('connect', () => joinLobby(inviteCode));
        }
    }

    function refreshAccountPanel() {
        const account = window.gwentAccountState;
        if (!account) return;
        state.account = account;
        const user = account.user;
        $('#accountNickname').value = user ? user.nickname : account.profile.nickname;
        $('#accountDisplayName').textContent = user ? user.nickname : account.profile.nickname;
        $('#accountStatus').textContent = t(user ? 'account.loggedInStatus' : 'account.localStatus');
        const hideAvatar = user
            ? Boolean(user.hideAvatar)
            : localStorage.getItem('gwent_hide_avatar') === 'true';
        localStorage.setItem('gwent_hide_avatar', String(hideAvatar));
        $('#accountShortcutIcon').src = 'asset/konto.webp';
        $('#accountDiscordLogin').hidden = Boolean(user);
        $('#accountDiscordLogin').disabled = !account.configured;
        $('#accountLogout').hidden = !user;
        $('#friendsLoginNotice').hidden = Boolean(user);
        const friendsBox = $('#friendsBox');
        friendsBox.classList.toggle('is-locked', !user);
        friendsBox.setAttribute('aria-disabled', String(!user));
        friendsBox.querySelectorAll('button, input').forEach(element => {
            element.disabled = !user;
        });
        updateInviteLobbyButton();
        const avatar = $('#accountAvatar');
        avatar.hidden = !user || !user.avatar || hideAvatar;
        if (!avatar.hidden) avatar.src = user.avatar;
        $('#hideAvatar').checked = hideAvatar;
        updateAccountActivityDot();
        if (user) loadFriends();
        else {
            state.friendData = null;
            state.friendRequestsCount = 0;
            state.friendActivities.clear();
            state.friendSearchQuery = '';
            state.friendSearchResults = [];
            state.friendSearchLoaded = false;
            state.friendSearchSequence += 1;
            $('#friendSearch').value = '';
            updateNotificationBadge();
            $('#friendList').textContent = t('friends.loginRequired');
            $('#friendSearchResults').replaceChildren();
            $('#friendSearchResults').hidden = true;
            $('.friends-search-divider').hidden = true;
        }
    }

    function updateAccountActivityDot() {
        const dot = $('#accountActivityDot');
        const active = Boolean(state.account && state.account.user && socket && socket.connected &&
            state.accountActivity);
        dot.hidden = !active;
        dot.classList.toggle('is-game', active && state.accountActivity === 'game');
        dot.title = active
            ? t(state.accountActivity === 'game' ? 'friends.statusGame' : 'friends.statusLobby')
            : '';
        dot.setAttribute('aria-label', dot.title);
    }

    async function apiRequest(url, options) {
        const response = await fetch(url, Object.assign({
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' }
        }, options || {}));
        const payload = response.status === 204 ? null : await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload && payload.error || `HTTP ${response.status}`);
        return payload;
    }

    function readImageAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === 'string') resolve(reader.result);
                else reject(new Error(t('bugReport.readImageFailed')));
            };
            reader.onerror = () => reject(new Error(t('bugReport.readImageFailed')));
            reader.readAsDataURL(file);
        });
    }

    function friendRow(person, action, label, disabled, secondaryAction, actionIcon) {
        const row = document.createElement('div');
        row.className = 'friend-row';
        const identity = document.createElement('div');
        identity.className = 'friend-person';
        const avatar = document.createElement('span');
        avatar.className = 'friend-avatar';
        const image = document.createElement('img');
        image.src = person.avatar || 'asset/konto.webp';
        image.alt = '';
        image.addEventListener('error', () => { image.src = 'asset/konto.webp'; }, { once: true });
        avatar.appendChild(image);
        const activity = state.friendActivities.get(String(person.id));
        if (activity) {
            const dot = document.createElement('span');
            dot.className = `friend-activity-dot ${activity === 'game' ? 'is-game' : 'is-lobby'}`;
            dot.title = t(activity === 'game' ? 'friends.statusGame' : 'friends.statusLobby');
            dot.setAttribute('aria-label', dot.title);
            avatar.appendChild(dot);
        }
        identity.appendChild(avatar);
        const name = document.createElement('span');
        name.textContent = person.nickname;
        identity.appendChild(name);
        row.appendChild(identity);
        const actions = document.createElement('div');
        actions.className = 'friend-actions';
        const addActionButton = (text, callback, isDisabled, iconSource) => {
            const button = document.createElement('button');
            button.type = 'button';
            if (iconSource) {
                button.className = 'friend-action-icon-button';
                button.title = text;
                button.setAttribute('aria-label', text);
                const icon = document.createElement('img');
                icon.src = iconSource;
                icon.alt = '';
                button.appendChild(icon);
            } else {
                button.textContent = text;
            }
            button.disabled = Boolean(isDisabled);
            button.addEventListener('click', async () => {
                try {
                    const shouldRefresh = await callback(person);
                    if (shouldRefresh === false) return;
                    await loadFriends();
                } catch (error) {
                    showToast(error.message);
                }
            });
            actions.appendChild(button);
        };
        if (action) addActionButton(label, action, disabled, actionIcon);
        if (secondaryAction) {
            addActionButton(secondaryAction.label, async friend => {
                if (secondaryAction.confirm) {
                    const confirmText = typeof secondaryAction.confirm === 'function'
                        ? secondaryAction.confirm(friend)
                        : secondaryAction.confirm;
                    const confirmed = await showConfirmModal({
                        title: secondaryAction.confirmTitle || t('common.confirm'),
                        message: confirmText
                    });
                    if (!confirmed) return false;
                }
                return secondaryAction.action(friend);
            }, false, secondaryAction.icon);
        }
        row.appendChild(actions);
        return row;
    }

    async function loadFriends() {
        const container = $('#friendList');
        try {
            const data = await apiRequest('/api/friends');
            state.friendData = data;
            state.friendRequestsCount = data.incoming.length;
            updateNotificationBadge();
            if (socket && socket.connected) socket.emit('watch-friends');
            const relatedIds = new Set([...data.friends, ...data.incoming, ...data.outgoing]
                .map(person => String(person.id)));
            state.friendSearchResults = state.friendSearchResults
                .filter(person => !relatedIds.has(String(person.id)));
            renderFriendsTab();
            if (state.friendSearchQuery) searchUnaddedFriends(state.friendSearchQuery);
        } catch (error) {
            container.textContent = error.message;
        }
    }

    function renderFriendsTab() {
        const container = $('#friendList');
        const data = state.friendData;
        if (!data) return;
        container.replaceChildren();
        let people = data[state.friendsTab] || [];
        if (state.friendSearchQuery && state.friendsTab === 'friends') {
            const query = state.friendSearchQuery.toLowerCase();
            people = data.friends.filter(person => person.nickname.toLowerCase().includes(query));
        }
        if (!people.length) {
            const emptyKey = state.friendSearchQuery && state.friendsTab === 'friends'
                ? 'friends.noMatchingFriends'
                : ({
                friends: 'friends.noFriends',
                incoming: 'friends.noIncoming',
                outgoing: 'friends.noOutgoing'
                }[state.friendsTab]);
            container.textContent = t(emptyKey);
        } else {
            people.forEach(person => {
                if (state.friendsTab === 'friends') {
                    const activity = state.friendActivities.get(String(person.id));
                    const inviteAction = activity ? () => {
                        if (!socket || !socket.connected) {
                            showToast(t('toast.serverUnavailable'));
                            return;
                        }
                        if (state.gameCode && !state.isPlayer1) {
                            leaveCurrentLobby();
                        }
                        socket.emit('send-game-invite', { userId: String(person.id) });
                    } : null;
                    container.appendChild(friendRow(person, inviteAction,
                        activity ? t('friends.inviteToGame') : null, false, {
                        label: t('friends.remove'),
                        icon: 'asset/konto_minus.webp',
                        confirmTitle: t('friends.confirmRemoveTitle'),
                        confirm: friend => t('friends.confirmRemove', { nickname: friend.nickname }),
                        action: friend => apiRequest(`/api/friends/${encodeURIComponent(friend.id)}`, { method: 'DELETE' })
                    }));
                } else if (state.friendsTab === 'incoming') {
                    container.appendChild(friendRow(person,
                        friend => apiRequest(`/api/friends/requests/${encodeURIComponent(friend.id)}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ action: 'accept' })
                        }), t('friends.accept'), false, {
                            label: t('notifications.decline'),
                            icon: 'asset/konto_minus.webp',
                            action: friend => apiRequest(`/api/friends/${encodeURIComponent(friend.id)}`, { method: 'DELETE' })
                        }, 'asset/konto_not_plus.webp'));
                } else {
                    container.appendChild(friendRow(person,
                        friend => apiRequest(`/api/friends/${encodeURIComponent(friend.id)}`, { method: 'DELETE' }),
                        t('common.cancel')));
                }
            });
        }
        renderFriendSearchResults();
    }

    function renderFriendSearchResults() {
        const container = $('#friendSearchResults');
        const divider = $('.friends-search-divider');
        const visible = Boolean(state.friendSearchQuery && state.friendsTab === 'friends');
        container.hidden = !visible;
        divider.hidden = !visible;
        if (!visible) return;
        container.replaceChildren();
        if (!state.friendSearchLoaded) return;
        if (!state.friendSearchResults.length) {
            container.textContent = t('friends.noResults');
            return;
        }
        state.friendSearchResults.forEach(person => {
            container.appendChild(friendRow(person, async user => {
                await apiRequest('/api/friends/requests', {
                    method: 'POST',
                    body: JSON.stringify({ userId: user.id })
                });
                state.friendSearchResults = state.friendSearchResults
                    .filter(result => String(result.id) !== String(user.id));
                showToast(t('friends.requestSent'));
            }, t('friends.add'), false, null, 'asset/konto_not_plus.webp'));
        });
    }

    async function searchUnaddedFriends(query) {
        const sequence = ++state.friendSearchSequence;
        state.friendSearchLoaded = false;
        state.friendSearchResults = [];
        renderFriendSearchResults();
        try {
            const result = await apiRequest(`/api/friends/search?q=${encodeURIComponent(query)}`);
            if (sequence !== state.friendSearchSequence || query !== state.friendSearchQuery) return;
            state.friendSearchResults = result.users;
            state.friendSearchLoaded = true;
            renderFriendSearchResults();
        } catch (error) {
            if (sequence !== state.friendSearchSequence || query !== state.friendSearchQuery) return;
            state.friendSearchLoaded = true;
            $('#friendSearchResults').textContent = error.message;
        }
    }

    function renderChangelog() {
        const list = window.wersja;
        const body = $('#changelogBody');
        const entries = Array.isArray(list) ? list.filter(entry => entry && (entry.version0 || entry.version1 || entry.version)) : [];
        if (!entries.length) {
            body.textContent = t('changelog.empty');
            return;
        }
        const escape = value => String(value).replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[char]);
        body.innerHTML = entries.map(entry => {
            const scope = [
                entry.version0 ? t('changelog.scopeLobby', { version: entry.version0 }) : '',
                entry.version1 ? t('changelog.scopeClassic', { version: entry.version1 }) : ''
            ].filter(Boolean).join(' · ') || (entry.version ? `v${entry.version}` : t('changelog.update'));
            const changes = entry.zmiany && typeof entry.zmiany === 'object'
                ? Object.keys(entry.zmiany).sort().map(key => {
                    const change = entry.zmiany[key];
                    if (typeof change === 'string') return `<li>${escape(change)}</li>`;
                    if (!change || typeof change !== 'object') return '';
                    return `<li>${escape(change.title || '')}${Object.keys(change).filter(k => k.startsWith('subtitle')).sort().map(k => `<ul><li>${escape(change[k])}</li></ul>`).join('')}</li>`;
                }).join('')
                : '';
            const image = entry.image ? `<img class="changelog-img" loading="eager" src="${escape(entry.image)}" alt="">` : '';
            return `<article class="changelog-entry"><div class="changelog-date">${escape(entry.data || '—')}</div><div class="changelog-scope">${escape(scope)}</div><ul class="changelog-list">${changes}</ul>${image}</article>`;
        }).join('');
        const latest = entries.find(entry => entry.version0 != null);
        $('#versionDate').textContent = latest ? latest.data || '—' : '—';
        $('#versionNum').textContent = latest ? `v${latest.version0}` : '';
    }

    async function renderInfoContent() {
        const container = $('#infoInline');
        if (!container) return;
        try {
            const response = await fetch(`/locales/${currentLang}.info.json`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const info = await response.json();
            const latestChangelogDate = $('.changelog-date', $('#changelogBody'));
            const latestDate = latestChangelogDate ? latestChangelogDate.textContent : '—';
            container.innerHTML = `
                <h2>${info['title.me'] || ''} - ${latestDate}</h2>
                <p>${info['sub.title.me1'] || ''}</p>
                <p>${info['sub.title.me2'] || ''}</p>
                <p>${info['sub.title.me3'] || ''}</p>
                <p>${info['sub.title.me4'] || ''}</p>
                <p>${info['sub.title.me5'] || ''}</p>
                <p>${info['sub.title.me6'] || ''} <a href="https://fontmeme.com/fonts/gwent-font/" target="_blank" rel="noopener noreferrer">GWENT ExtraBold</a> / <a href="https://font.download/font/pf-din-text-cond-pro-2" target="_blank" rel="noopener noreferrer">PF DIN Text Cond Pro</a></p>
                <p>${info['sub.title.me7'] || ''}</p>
                <p>${info['sub.title.me8'] || ''}</p>
                <p>${info['sub.title.me9'] || ''}</p>
                <hr>
                <h2>${info['title.dis'] || ''}</h2>
                ${[1, 2, 3, 4, 5, 6, 7].map(number =>
                    `<p>${info[`sub.title.dis${number}`] || ''}</p>`
                ).join('')}
                <hr>
                <p>${info.Last || ''}</p>
            `;
        } catch (error) {
            console.error('[BETA] Failed to load information content.', error);
            container.textContent = t('changelog.empty');
        }
    }

    async function applyLanguage(language, notifyUnsupported) {
        if (!supportedPageLanguages.includes(language)) {
            if (notifyUnsupported) showToast(t('language.unsupported'));
            return;
        }
        const requestId = ++localeLoadId;
        try {
            const enResponse = await fetch('/locales/en.json');
            if (!enResponse.ok) throw new Error(`HTTP ${enResponse.status}`);
            const fallbackDictionary = await enResponse.json();
            let dictionary = fallbackDictionary;
            if (language !== 'en') {
                const response = await fetch(`/locales/${language}.json`);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const localizedDictionary = await response.json();
                dictionary = { ...fallbackDictionary, ...localizedDictionary };
            }
            if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary)) {
                throw new Error('Invalid locale dictionary');
            }
            if (requestId !== localeLoadId) return;
            translations = dictionary;
            currentLang = language;
            localStorage.setItem('lang', language);
            document.documentElement.lang = language;
            history.replaceState(null, '', '/');
            $('#gwentLogo').src = ['ru', 'ua'].includes(language)
                ? 'asset/gwint_ru.webp'
                : ['pl', 'cz'].includes(language)
                    ? 'asset/gwint_pl.webp'
                    : 'asset/gwint_en.webp';
            applyTranslations();
            renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
            renderModeDetails(state.viewedMode || state.selectedMode);
            renderLobbyCode();
            updateLobbyStatus({});
            renderChangelog();
            if (optionalPanel.classList.contains('open') && $('[data-panel="account"]', optionalPanel) &&
                !$('[data-panel="account"]', optionalPanel).hidden) {
                refreshAccountPanel();
            }
        } catch (error) {
            console.error(`[BETA] Failed to load ${language} locale.`, error);
            if (requestId !== localeLoadId) return;
            if (language !== 'pl') {
                await applyLanguage('pl');
                if (notifyUnsupported) showToast(t('language.loadFailed'));
            }
        }
    }

    function initializeSettings() {
        const streamer = $('#streamerMode');
        const ignore = $('#ignoreNotifications');
        streamer.checked = localStorage.getItem('gwent_streamer_mode') === 'true';
        ignore.checked = localStorage.getItem('gwent_ignore_notifications') === 'true';
        document.body.classList.toggle('streamer-mode', streamer.checked);
        streamer.addEventListener('change', () => {
            localStorage.setItem('gwent_streamer_mode', String(streamer.checked));
            document.body.classList.toggle('streamer-mode', streamer.checked);
        });
        ignore.addEventListener('change', () => {
            localStorage.setItem('gwent_ignore_notifications', String(ignore.checked));
            updateNotificationBadge();
        });

        const volumeSettings = [
            ['lobbyVolume', 'gwent_lobby_volume', 0],
            ['gameVolume', 'gwent_music_volume', 30],
            ['effectsVolume', 'gwent_effects_volume', 100]
        ];
        volumeSettings.forEach(([id, key, fallback]) => {
            const input = $('#' + id);
            let stored = localStorage.getItem(key);
            if (id === 'gameVolume' && stored !== null) stored = String(Number(stored) * 100);
            const initial = Math.max(0, Math.min(200, Number(stored === null ? fallback : stored)));
            input.value = String(initial);
            $('#' + id + 'Value').textContent = initial + '%';
            input.addEventListener('input', () => {
                localStorage.setItem(key, input.value);
                $('#' + id + 'Value').textContent = input.value + '%';
                if (id === 'gameVolume') localStorage.setItem('gwent_music_volume', String(Number(input.value) / 100));
            });
        });

        const timeInputs = [$('#timeLimit'), $('#modeTimeLimit')];
        const storedTimeLimit = Number(localStorage.getItem('gwent_beta_time_limit') || 60);
        const savedTimeLimit = Number.isFinite(storedTimeLimit) ? Math.max(5, Math.min(300, storedTimeLimit)) : 60;
        timeInputs.forEach(input => { input.value = String(savedTimeLimit); });
        $('#timeLimitValue').textContent = savedTimeLimit + ' ' + t('common.seconds');
        $('#modeTimeLimitValue').textContent = savedTimeLimit + ' ' + t('common.seconds');
        timeInputs.forEach(input => input.addEventListener('input', event => {
            timeInputs.forEach(other => { other.value = event.target.value; });
            $('#timeLimitValue').textContent = event.target.value + ' ' + t('common.seconds');
            $('#modeTimeLimitValue').textContent = event.target.value + ' ' + t('common.seconds');
            localStorage.setItem('gwent_beta_time_limit', event.target.value);
        }));

        $$('[data-settings-tab]').forEach(button => button.addEventListener('click', () => {
            $$('[data-settings-tab]').forEach(tab => tab.classList.toggle('active', tab === button));
            $$('[data-settings-section]').forEach(section => {
                section.hidden = section.dataset.settingsSection !== button.dataset.settingsTab;
            });
        }));

        $$('[data-clear-storage]').forEach(button => button.addEventListener('click', () => {
            const key = button.dataset.clearStorage;
            if (key === 'all') {
                localStorage.clear();
                location.reload();
            } else if (key === 'settings') {
                storageKeys.settings.forEach(item => localStorage.removeItem(item));
                location.reload();
            } else {
                localStorage.removeItem(key);
                if (key === 'nickname') {
                    localStorage.removeItem('gwent_local_profile_v1');
                    location.reload();
                }
            }
            const storageLabels = {
                nickname: t('account.nickname'),
                gwint_talie: t('cookie.savedDecks'),
                settings: t('settings.title')
            };
            $('#cookieStatus').textContent = key === 'all'
                ? t('cookie.allCleared')
                : t('cookie.itemDeleted', { item: storageLabels[key] || key });
        }));
        $$('[data-clear-deck]').forEach(button => button.addEventListener('click', () => {
            const faction = button.dataset.clearDeck;
            try {
                const decks = JSON.parse(localStorage.getItem('gwint_talie') || '{}');
                delete decks[faction];
                localStorage.setItem('gwint_talie', JSON.stringify(decks));
                const metadata = JSON.parse(localStorage.getItem('gwent_deck_updated_at_v1') || '{}');
                delete metadata[faction];
                localStorage.setItem('gwent_deck_updated_at_v1', JSON.stringify(metadata));
                $('#cookieStatus').textContent = t('cookie.factionDeckDeleted', { faction });
            } catch (error) {
                console.error('[BETA] Nie udało się usunąć talii frakcji.', error);
                $('#cookieStatus').textContent = t('cookie.deckDeleteFailed');
            }
        }));
    }

    function initializeAccount() {
        const accountState = window.gwentAccountState;
        if (accountState) {
            state.account = accountState;
            state.nickname = accountState.profile.nickname || randomNickname();
        } else {
            state.nickname = localStorage.getItem('nickname') || randomNickname();
            localStorage.setItem('nickname', state.nickname);
        }
        $('#accountNickname').value = state.nickname;
        $('#playerNickname').textContent = state.nickname;
        $('#accountSaveNickname').addEventListener('click', async () => {
            const nickname = $('#accountNickname').value.trim();
            if (!nickname || nickname.length > 24) {
                showToast(t('account.nicknameInvalid'));
                return;
            }
            try {
                if (state.account && state.account.user) {
                    const user = await apiRequest('/api/me', {
                        method: 'PATCH',
                        body: JSON.stringify({ nickname })
                    });
                    state.account.user = user;
                }
                if (window.gwentSetNickname) window.gwentSetNickname(nickname);
                localStorage.setItem('nickname', nickname);
                setNickname(nickname);
                showToast(t('account.nicknameSaved'));
            } catch (error) {
                showToast(error.message);
            }
        });
        $('#accountDiscordLogin').addEventListener('click', () => {
            if (state.account && state.account.configured) location.href = '/auth/discord';
            else showToast(t('account.discordUnavailable'));
        });
        $('#accountLogout').addEventListener('click', async () => {
            if (!window.confirm(t('account.confirmLogout'))) return;
            try {
                await apiRequest('/auth/logout', { method: 'POST' });
                if (socket && socket.connected) socket.emit('account-logout');
                if (state.account) state.account.user = null;
                refreshAccountPanel();
            } catch (error) {
                showToast(error.message);
            }
        });
        $('#hideAvatar').addEventListener('change', async event => {
            const checked = event.target.checked;
            localStorage.setItem('gwent_hide_avatar', String(checked));
            if (state.account && state.account.user) {
                try {
                    state.account.user = await apiRequest('/api/me', {
                        method: 'PATCH',
                        body: JSON.stringify({ hideAvatar: checked })
                    });
                    refreshAccountPanel();
                } catch (error) {
                    event.target.checked = !checked;
                    localStorage.setItem('gwent_hide_avatar', String(!checked));
                    showToast(error.message);
                }
                return;
            }
            refreshAccountPanel();
        });
        $$('[data-friends-tab]').forEach(button => button.addEventListener('click', () =>
            selectFriendsTab(button.dataset.friendsTab)));
        $('#inviteLobbyFriend').addEventListener('click', openAccountFriends);
        $('#friendSearch').addEventListener('input', () => {
            if ($('#friendSearch').value.trim() === state.friendSearchQuery) return;
            state.friendSearchSequence += 1;
            state.friendSearchQuery = '';
            state.friendSearchResults = [];
            state.friendSearchLoaded = false;
            renderFriendsTab();
        });
        $('#friendSearchForm').addEventListener('submit', async event => {
            event.preventDefault();
            if (!state.account || !state.account.user) {
                showToast(t('friends.loginRequired'));
                return;
            }
            const query = $('#friendSearch').value.trim();
            if (query.length < 2) {
                showToast(t('friends.searchTooShort'));
                return;
            }
            selectFriendsTab('friends');
            state.friendSearchQuery = query;
            state.friendSearchResults = [];
            state.friendSearchLoaded = false;
            renderFriendsTab();
            await searchUnaddedFriends(query);
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        await applyLanguage(supportedPageLanguages.includes(currentLang) ? currentLang : 'pl');
        $$('.mode-tab[data-mode]').forEach(button => {
            const tryb = getTrybForMode(button.dataset.mode);
            button.dataset.state = tryb ? String(tryb.stan) === '3' ? 'concept' : String(tryb.stan) === '2' ? 'beta' : 'ready' : 'concept';
        });
        renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
        renderModeDetails(state.viewedMode);
        initializeCustomScrollbars();
        updatePanelLayout();
        window.addEventListener('resize', updatePanelLayout);
        $$('.footer-action, button, a').forEach(button => button.addEventListener('mouseenter', playHoverSound));
        const footerActions = $('.footer-actions');
        const setFooterLabel = event => {
            const action = event.target.closest('.footer-action');
            if (action) footerActions.dataset.hoverLabel = action.dataset.label || '';
        };
        footerActions.addEventListener('pointerover', setFooterLabel);
        footerActions.addEventListener('focusin', setFooterLabel);
        footerActions.addEventListener('pointerleave', () => footerActions.removeAttribute('data-hover-label'));
        footerActions.addEventListener('focusout', event => {
            if (!footerActions.contains(event.relatedTarget)) footerActions.removeAttribute('data-hover-label');
        });

        $('#btnPlay').addEventListener('click', openSelection);
        $('#btnSettings').addEventListener('click', () => {
            setOptionalPanel('settings');
            $$('[data-settings-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.settingsTab === 'general'));
            $$('[data-settings-section]').forEach(section => { section.hidden = section.dataset.settingsSection !== 'general'; });
        });
        $('#btnInfo').addEventListener('click', () => setOptionalPanel('info'));
        $$('[data-open-panel]').forEach(button => button.addEventListener('click', () => {
            setOptionalPanel(button.dataset.openPanel);
            if (button.dataset.openPanel === 'account' && state.friendRequestsCount) {
                selectFriendsTab('incoming');
            }
        }));
        const bugReportForm = $('#bugReportForm');
        const bugReportStatus = $('#bugReportStatus');
        const bugReportThanks = $('#bugReportThanks');
        const bugReportSubmit = $('#bugReportSubmit');
        bugReportForm.addEventListener('input', () => {
            bugReportStatus.textContent = '';
            bugReportThanks.hidden = true;
        });
        bugReportForm.addEventListener('submit', async event => {
            event.preventDefault();
            const message = $('#bugReportMessage').value.trim();
            const screenshotFile = $('#bugReportScreenshot').files[0];
            const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
            bugReportStatus.textContent = '';
            bugReportThanks.hidden = true;
            if (!message) {
                bugReportStatus.textContent = t('bugReport.failed');
                return;
            }
            if (screenshotFile && screenshotFile.size > 5 * 1024 * 1024) {
                bugReportStatus.textContent = t('bugReport.imageTooLarge');
                return;
            }
            if (screenshotFile && !allowedTypes.includes(screenshotFile.type)) {
                bugReportStatus.textContent = t('bugReport.imageType');
                return;
            }

            bugReportSubmit.disabled = true;
            bugReportSubmit.textContent = t('bugReport.sending');
            try {
                const screenshot = screenshotFile ? await readImageAsDataUrl(screenshotFile) : null;
                const response = await fetch('/api/bug-reports', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message,
                        discordNickname: $('#bugReportNickname').value.trim(),
                        websiteNickname: $('#playerNickname').textContent.trim() || state.nickname,
                        screenshot
                    })
                });
                if (!response.ok) {
                    const errorKey = response.status === 429
                        ? 'bugReport.rateLimited'
                        : response.status === 503
                            ? 'bugReport.notConfigured'
                            : response.status === 413
                                ? 'bugReport.imageTooLarge'
                                : 'bugReport.failed';
                    throw new Error(t(errorKey));
                }
                bugReportForm.reset();
                bugReportStatus.textContent = t('bugReport.sent');
                bugReportThanks.hidden = false;
            } catch (error) {
                console.error('[BETA] Failed to send bug report.', error);
                bugReportStatus.textContent = error.message || t('bugReport.failed');
            } finally {
                bugReportSubmit.disabled = false;
                bugReportSubmit.textContent = t('bugReport.send');
            }
        });
        $('#optionalClose').addEventListener('click', closeOptionalPanel);
        $('#selectionClose').addEventListener('click', closeSelection);
        $('#modeHome').addEventListener('click', () => {
            setSelectionTab('lobby');
            restoreSelectedModeCard();
        });
        $('#modeHome').addEventListener('pointerenter', () => {
            $('#modeHoverName').textContent = t('game.lobbyShort');
        });
        $('#modeHome').addEventListener('focus', () => {
            $('#modeHoverName').textContent = t('game.lobbyShort');
        });
        $('#modeHome').addEventListener('pointerleave', refreshModeHoverName);
        $('#modeHome').addEventListener('blur', refreshModeHoverName);
        $('#createLobby').addEventListener('click', createLobby);
        $('#regenerateCode').addEventListener('click', regenerateLobby);
        $('#joinForm').addEventListener('submit', event => {
            event.preventDefault();
            joinLobby($('#joinCode').value);
        });
        $('#joinCode').addEventListener('input', event => {
            event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
        });
        $('#pasteCode').addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                const match = text.match(/(?:^|\D)(\d{6})(?:\D|$)/);
                if (match) $('#joinCode').value = match[1];
                else showToast(t('toast.clipboardNoCode'));
            } catch (error) {
                console.error('[BETA] Nie udało się odczytać schowka.', error);
                showToast(t('toast.clipboardUnavailable'));
            }
        });
        $('#copyCode').addEventListener('click', () => {
            if (state.gameCode) copyText(state.gameCode);
        });
        $('#copyInvite').addEventListener('click', () => {
            if (!state.gameCode) return;
            copyText(`https://gwent-1vs1.uk/classic/code=${state.gameCode}`);
        });
        $('#readyButton').addEventListener('click', () => {
            if (!state.gameCode || !state.opponentId) return;
            state.myReady = !state.myReady;
            socket.emit('player-ready', {
                gameCode: state.gameCode,
                isPlayer1: state.isPlayer1,
                isReady: state.myReady
            });
            socket.emit(state.isPlayer1 ? 'send-to-p2' : 'send-to-p1', state.isPlayer1
                ? { player2Id: state.opponentId, message: { type: 'readiness-changed', ready: state.myReady } }
                : { gameCode: state.gameCode, message: { type: 'readiness-changed', ready: state.myReady } });
            updateLobbyStatus({});
        });
        $('#editNicknameBtn')?.addEventListener('click', () => {
            setOptionalPanel('account');
            if (optionalPanel.classList.contains('open')) $('#accountNickname')?.focus();
        });
        $('#toggleOpponentEdit')?.addEventListener('click', () => {
            if (!state.isPlayer1 || !state.gameCode || !state.opponentId) return;
            state.opponentCanEditMode = !state.opponentCanEditMode;
            updateLobbyStatus({});
            emitLobbyMessage({
                type: 'mode-edit-permission',
                allowed: state.opponentCanEditMode,
                selectedMode: state.selectedMode,
                modifiers: getSavedModifiers()
            });
            showToast(t(state.opponentCanEditMode ? 'toast.opponentEditGranted' : 'toast.opponentEditRevoked'));
        });
        $('#kickOpponentBtn')?.addEventListener('click', async () => {
            if (!state.isPlayer1 || !state.gameCode || !state.opponentId) return;
            const nickname = state.opponentName || t('lobby.connectedPlayer');
            const confirmed = await showConfirmModal({
                title: t('lobby.confirmKickTitle'),
                message: t('lobby.confirmKick', { nickname })
            });
            if (!confirmed || !state.isPlayer1 || !state.gameCode || !state.opponentId) return;
            socket.emit('kick-opponent', { gameCode: state.gameCode });
        });
        const actionHint = $('#playerActionHint');
        $$('#editNicknameBtn, #toggleOpponentEdit, #kickOpponentBtn').forEach(button => {
            const showHint = () => {
                if (actionHint) actionHint.textContent = button.title || '';
            };
            const hideHint = () => {
                if (actionHint) actionHint.textContent = '';
            };
            button.addEventListener('pointerenter', showHint);
            button.addEventListener('focus', showHint);
            button.addEventListener('pointerleave', hideHint);
            button.addEventListener('blur', hideHint);
        });
        $('#altCardsToggle')?.addEventListener('click', () => {
            const toggle = $('#altCardsToggle');
            const label = $('#altCardsLabel');
            if (!toggle || !label) return;
            if (altSwapTimer) {
                clearTimeout(altSwapTimer);
                altSwapTimer = null;
            }
            const next = !isAltCardsActive();
            try {
                localStorage.setItem(ALTER_CARDS_KEY, next ? 'true' : 'false');
            } catch (error) {}
            toggle.classList.add('is-swapping');
            altSwapTimer = setTimeout(() => {
                altSwapTimer = null;
                toggle.classList.toggle('is-alt-active', next);
                toggle.setAttribute('aria-pressed', String(next));
                label.textContent = t(next ? 'game.altCardsActive' : 'game.altCardsDisabled');
                toggle.classList.remove('is-swapping');
            }, 140);
        });
        $('#startGameButton').addEventListener('click', startGame);
        $('#setDeckButton').addEventListener('click', () => showToast(t('toast.deckEditorUnavailable')));
        $('#selectModeButton')?.addEventListener('click', () => {
            if (!isModeSelectable(state.viewedMode)) return;
            if (!canEditLobbyConfig()) {
                showToast(t('toast.hostControlsMode'));
                return;
            }
            state.selectedMode = state.viewedMode;
            $$('.mode-tab').forEach(tab => {
                const selected = tab.dataset.mode === state.selectedMode;
                tab.classList.toggle('selected', selected);
                tab.setAttribute('aria-pressed', String(selected));
            });
            const selectedLocale = modeLocaleKeys[state.selectedMode] || modeLocaleKeys.classic;
            $('#selectedGameName').textContent = t(selectedLocale[0]);
            renderModeModifiers(state.selectedMode, '#lobbyView .modifiers');
            renderModeDetails(state.viewedMode);
            syncLobbyConfig();
            showToast(t('toast.modeSelected', { mode: t(selectedLocale[0]) }));
        });
        const modeCardList = $('.mode-card-list');
        modeCardList?.addEventListener('pointerleave', restoreSelectedModeCard);

        $$('.mode-tab[data-mode]').forEach(button => {
            const showModeName = () => {
                $('#modeHoverName').textContent = getModeDisplayLabel(button.dataset.mode);
            };
            button.addEventListener('pointerenter', () => {
                showModeName();
                activateModeCard(button);
            });
            button.addEventListener('focus', () => {
                showModeName();
                activateModeCard(button);
            });
            button.addEventListener('pointerleave', refreshModeHoverName);
            button.addEventListener('blur', restoreSelectedModeCard);
            button.addEventListener('click', () => {
                $$('.mode-tab').forEach(tab => {
                    tab.classList.toggle('viewing', tab === button);
                });
                $('#modeHome').classList.remove('active');
                renderModeDetails(button.dataset.mode);
                setSelectionTab('mode');
                activateModeCard(button);
            });
        });
        $$('[data-lang]').forEach(button => button.addEventListener('click', () => applyLanguage(button.dataset.lang)));
        $('#acceptCookies').addEventListener('click', () => {
            localStorage.setItem('gwent_cookies_accepted', 'true');
            $('#cookieBanner').hidden = true;
            showToast(t('cookie.consentSaved'));
        });
        $('#rejectCookies').addEventListener('click', () => {
            $('#cookieBanner').hidden = true;
            showToast(t('cookie.consentRejected'));
        });

        initializeSettings();
        initializeAccount();
        initLobbyMusic();
        const accountResult = new URLSearchParams(location.search).get('account');
        if (accountResult) {
            if (accountResult === 'connected') showToast(t('account.loginConnected'));
            else if (accountResult === 'unavailable') showToast(t('account.discordUnavailable'));
            else showToast(t('account.loginFailed'));
            setOptionalPanel('account');
            const url = new URL(location.href);
            url.searchParams.delete('account');
            history.replaceState({}, '', url);
        }
        if (!localStorage.getItem('gwent_cookies_accepted')) $('#cookieBanner').hidden = false;
        initializeAlerts();
        initSocket();
        if (window.gwentAccountReady) {
            await window.gwentAccountReady;
            refreshAccountPanel();
            if (window.gwentAccountState.user) {
                state.nickname = window.gwentAccountState.user.nickname;
                setNickname(state.nickname);
            }
        }
    });
})();

import { t } from './i18n.js';

const ConnectionUI = {
    init(socket, gameCode, isPlayer1, currentNickname) {
        this.socket = socket;
        this.gameCode = gameCode;
        this.isPlayer1 = isPlayer1;
        this.nickname = currentNickname;
        this.opponentNickname = null;
        this.status = 'connecting';

        this.injectUI();
        this.setupListeners();
        this.restoreFS();
        this.setupBeforeUnload();

        console.log('ConnectionUI zainicjalizowane');
    },

    restoreFS() {
        if (localStorage.getItem('gwent_fullscreen_pref') === 'true') {
            setTimeout(() => {
                const b = document.createElement('div');
                b.id = 'fs-restore-prompt';
                b.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:100002;background:#c7a76e;border:2px solid #000;padding:10px 20px;color:#000;font-weight:bold;cursor:pointer;font-family:sans-serif;box-shadow:0 0 10px rgba(0,0,0,0.5);';
                b.textContent = t('game.fullscreen');
                b.onclick = () => { this.toggleFS(); b.remove(); };
                document.body.appendChild(b);
                setTimeout(() => { if (b.parentNode) b.remove(); }, 8000);
            }, 1000);
        }
    },

    toggleFS() {
        window.FullscreenControl.toggle();
    },

    injectUI() {
        if (document.getElementById('connection-status-container')) return;

        const isMobile = window.innerWidth <= 768;

        const container = document.createElement('div');
        container.id = 'connection-status-container';
        container.style.cssText = `
            position: fixed;
            bottom: ${isMobile ? '10px' : '32px'};
            left: ${isMobile ? '10px' : '32px'};
            display: flex;
            flex-direction: column;
            gap: 2px;
            z-index: 100001;
            font-family: 'PFDinTextCondPro-Bold', 'Cinzel', serif;
            color: #fff;
            pointer-events: none;
            transition: opacity 0.3s ease;
        `;

        const oppLabel = document.createElement('div');
        oppLabel.id = 'opponent-name-label';
        oppLabel.style.cssText = `
            font-size: ${isMobile ? '14px' : '20px'};
            color: #a69377;
            text-shadow: 1px 1px 2px #000;
            margin-left: ${isMobile ? '12px' : '28px'};
        `;
        oppLabel.textContent = '';

        const statusRow = document.createElement('div');
        statusRow.style.cssText = `
            display: flex;
            align-items: center;
            gap: ${isMobile ? '6px' : '12px'};
            background: rgba(0, 0, 0, 0.4);
            padding: ${isMobile ? '4px 8px' : '8px 16px'};
            border-radius: 8px;
            pointer-events: auto;
        `;

        const dot = document.createElement('div');
        dot.id = 'connection-status-dot';
        dot.style.cssText = `
            width: ${isMobile ? '8px' : '12px'};
            height: ${isMobile ? '8px' : '12px'};
            border-radius: 50%;
            background-color: #ffde00;
            box-shadow: 0 0 6px currentColor;
        `;

        const text = document.createElement('div');
        text.id = 'connection-status-text';
        text.textContent = t('game.connection.connecting');
        text.style.fontSize = `${isMobile ? '16px' : '24px'}`;
        text.style.textShadow = '2px 2px 4px rgba(0,0,0,0.8)';

        statusRow.appendChild(dot);
        statusRow.appendChild(text);
        if (window.GameMusic) statusRow.appendChild(window.GameMusic.createControl(isMobile));
        container.appendChild(oppLabel);
        container.appendChild(statusRow);
        document.body.appendChild(container);

        this.dot = dot;
        this.text = text;
        this.oppLabel = oppLabel;

        this.startConnectionTimer();
    },

    startConnectionTimer() {
        if (this.timerInterval) clearInterval(this.timerInterval);
        this.timeRemaining = 300;

        this.timerInterval = setInterval(() => {
            if (this.status === 'connected' || this.status === 'waiting') return;

            this.timeRemaining--;
            if (this.timeRemaining <= 0) {
                clearInterval(this.timerInterval);
                this.updateStatus('timeout');
                return;
            }

            const mins = Math.floor(this.timeRemaining / 60);
            const secs = this.timeRemaining % 60;
            const timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

            if (this.status === 'waiting') {
                this.text.textContent = t('game.connection.waitingOpponent');
            } else if (this.status !== 'connected') {
                this.text.textContent = t('game.connection.connectingWithTime', { time: timeStr });
            }
        }, 1000);
    },

    setupListeners() {
        this.socket.on('connect', () => {
            if (this.nickname) {
                this.socket.emit('set-nickname', { gameCode: this.gameCode, isPlayer1: this.isPlayer1, nickname: this.nickname });
            }
            if (this.gameCode && window._gameBoardInitialized) {
                this.socket.emit('get-game-state', {
                    gameCode: this.gameCode,
                    isPlayer1: this.isPlayer1
                });
            }
        });

        this.socket.on('join-success', (data) => {
            if (typeof data.isPlayer1 === 'boolean') {
                this.isPlayer1 = data.isPlayer1;
            }
        });

        this.socket.on('opponent-status', (data) => {
            if (!data) return;

            // Prefer server-side identity over stale client flag
            if (data.player1Id && this.socket.id) {
                this.isPlayer1 = (this.socket.id === data.player1Id);
            } else if (data.player2Id && this.socket.id) {
                this.isPlayer1 = (this.socket.id !== data.player2Id);
            }

            const oppId = this.isPlayer1 ? data.player2Id : data.player1Id;
            const oppNick = this.isPlayer1 ? data.player2Nickname : data.player1Nickname;
            const oppConnectedFlag = this.isPlayer1 ? data.player2Connected : data.player1Connected;
            const oppInGameFlag = this.isPlayer1 ? data.player2InGame : data.player1InGame;

            // Opponent is truly in the match only when their socket id is present, connected, AND on the game screen
            const opponentPresent = Boolean(oppId);
            const opponentConnected = Boolean(opponentPresent && oppConnectedFlag && oppInGameFlag !== false);

            window.opponentConnected = opponentConnected;

            const btn = document.getElementById('goToGameButton');
            if (btn) {
                if (opponentConnected) {
                    btn.style.opacity = '1';
                    btn.style.pointerEvents = 'auto';
                } else {
                    btn.style.opacity = '0.5';
                    btn.style.pointerEvents = 'none';
                }
            }

            if (oppNick) {
                this.opponentNickname = oppNick;
                if (this.oppLabel) this.oppLabel.textContent = oppNick;
            } else if (this.oppLabel && !opponentPresent) {
                this.oppLabel.textContent = '';
                this.opponentNickname = null;
            }

            if (opponentConnected) {
                this.updateStatus('connected');
            } else if (!opponentPresent || oppInGameFlag === false) {
                // Slot empty or opponent still in lobby — waiting, not "connected"
                this.updateStatus('waiting');
            } else {
                // Slot exists and was in game, but offline / reconnecting
                this.updateStatus('reconnecting');
            }
        });

        this.socket.on('disconnect', () => {
            this.updateStatus('reconnecting');
            this.startConnectionTimer();
        });
    },

    updateStatus(status) {
        this.status = status;
        if (!this.dot || !this.text) return;

        switch (status) {
            case 'connected':
                this.dot.style.backgroundColor = '#2ecc71';
                this.text.textContent = t('game.connection.connected');
                break;
            case 'waiting':
                this.dot.style.backgroundColor = '#f39c12';
                this.text.textContent = t('game.connection.waitingOpponent');
                break;
            case 'disconnected':
            case 'reconnecting':
                this.dot.style.backgroundColor = '#ffde00';
                this.text.textContent = t('game.connection.connecting');
                break;
            case 'timeout':
                this.dot.style.backgroundColor = '#e74c3c';
                this.text.textContent = t('game.connection.disconnected');
                setTimeout(() => { window.location.href = '/'; }, 15000);
                break;
        }
        this.setupBeforeUnload();
    },

    setupBeforeUnload() {
        if (this._beforeUnloadHandler) {
            window.removeEventListener('beforeunload', this._beforeUnloadHandler);
        }
        this._beforeUnloadHandler = (e) => {
            if (this.status === 'connected') {
                e.preventDefault();
                e.returnValue = '';
                return '';
            }
        };
        window.addEventListener('beforeunload', this._beforeUnloadHandler);
    }
};

window.ConnectionUI = ConnectionUI;

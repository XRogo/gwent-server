require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { Server } = require('socket.io');
const crypto = require('crypto');
const fs = require('fs');
const {
    initializeAccountsDatabase,
    registerAccountRoutes,
    getAccountBySessionToken,
    getPool
} = require('./accounts');
const {
    sanitizeNick,
    formatNick,
    serverActor,
    resolvePlayerLabel,
    resolveSideLabel,
    cardsList,
    slog,
    slogDebug,
    slogError,
    slogWarn
} = require('./server_log');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
let alertBotProcess = null;
const connectedSiteClients = new Set();
const accountSockets = new Map();
const gameInvitations = new Map();

const bugReportRequests = new Map();
const BUG_REPORT_WINDOW_MS = 15 * 60 * 1000;
const BUG_REPORT_LIMIT = 3;
const BUG_REPORT_IMAGE_LIMIT = 5 * 1024 * 1024;
const parseBugReportBody = express.raw({ type: 'application/json', limit: '7mb' });

app.post('/api/bug-reports', (req, res, next) => {
    parseBugReportBody(req, res, error => {
        if (!error) return next();
        if (error.type === 'entity.too.large') {
            return res.status(413).json({ error: 'Raport lub załącznik jest zbyt duży.' });
        }
        next(error);
    });
}, async (req, res) => {
    const webhookValue = process.env.DISCORD_BUG_REPORT_WEBHOOK_URL;
    let webhookUrl;
    try {
        const parsedWebhook = new URL(webhookValue || '');
        if (parsedWebhook.protocol !== 'https:' ||
            parsedWebhook.hostname !== 'discord.com' ||
            parsedWebhook.port ||
            parsedWebhook.username ||
            parsedWebhook.password ||
            parsedWebhook.search ||
            parsedWebhook.hash ||
            !/^\/api\/webhooks\/\d+\/[^/]+$/.test(parsedWebhook.pathname)) {
            throw new Error('Invalid webhook URL');
        }
        webhookUrl = parsedWebhook.toString();
    } catch {
        return res.status(503).json({ error: 'Zgłoszenia błędów nie są skonfigurowane.' });
    }

    const now = Date.now();
    const clientAddress = req.socket.remoteAddress || 'unknown';
    const rateLimit = bugReportRequests.get(clientAddress);
    if (rateLimit && now - rateLimit.windowStartedAt < BUG_REPORT_WINDOW_MS &&
        rateLimit.count >= BUG_REPORT_LIMIT) {
        return res.status(429).json({ error: 'Przekroczono limit zgłoszeń. Spróbuj ponownie później.' });
    }
    if (!rateLimit && bugReportRequests.size >= 10000) {
        for (const [address, entry] of bugReportRequests) {
            if (now - entry.windowStartedAt >= BUG_REPORT_WINDOW_MS) bugReportRequests.delete(address);
            if (bugReportRequests.size < 10000) break;
        }
        if (bugReportRequests.size >= 10000) {
            bugReportRequests.delete(bugReportRequests.keys().next().value);
        }
    }
    if (!rateLimit || now - rateLimit.windowStartedAt >= BUG_REPORT_WINDOW_MS) {
        bugReportRequests.set(clientAddress, { windowStartedAt: now, count: 1 });
    } else {
        rateLimit.count += 1;
    }

    if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({ error: 'Nieprawidłowy format zgłoszenia.' });
    }

    let report;
    try {
        report = JSON.parse(req.body.toString('utf8'));
    } catch {
        return res.status(400).json({ error: 'Nieprawidłowy format zgłoszenia.' });
    }
    if (!report || typeof report !== 'object' || Array.isArray(report)) {
        return res.status(400).json({ error: 'Nieprawidłowy format zgłoszenia.' });
    }

    const singleLine = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    const discordNickname = singleLine(report.discordNickname);
    const websiteNickname = singleLine(report.websiteNickname);
    const message = typeof report.message === 'string'
        ? report.message.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
        : '';
    if (!message || message.length > 1800 || discordNickname.length > 24 || websiteNickname.length > 24) {
        return res.status(400).json({ error: 'Dane zgłoszenia są nieprawidłowe.' });
    }

    const form = new FormData();
    form.append('payload_json', JSON.stringify({
        content: `Nick: ${discordNickname ? `"${discordNickname}"` : 'brak'}\nNick na stronie: "${websiteNickname || 'brak'}"\nTreść:\n${message}`,
        allowed_mentions: { parse: [] }
    }));

    if (report.screenshot) {
        if (typeof report.screenshot !== 'string') {
            return res.status(400).json({ error: 'Nieprawidłowy zrzut ekranu.' });
        }
        const imageMatch = report.screenshot.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!imageMatch) {
            return res.status(400).json({ error: 'Dozwolone są zrzuty PNG, JPG lub WebP.' });
        }
        const image = Buffer.from(imageMatch[2], 'base64');
        const validImage = imageMatch[1] === 'png'
            ? image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            : imageMatch[1] === 'jpeg'
                ? image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
                : image.subarray(0, 4).toString('ascii') === 'RIFF' &&
                  image.subarray(8, 12).toString('ascii') === 'WEBP';
        if (!image.length || image.length > BUG_REPORT_IMAGE_LIMIT ||
            image.toString('base64') !== imageMatch[2] || !validImage) {
            return res.status(400).json({ error: 'Zrzut ekranu jest uszkodzony lub przekracza limit 5 MB.' });
        }
        const extension = imageMatch[1] === 'jpeg' ? 'jpg' : imageMatch[1];
        form.append('files[0]', new Blob([image], { type: `image/${imageMatch[1]}` }), `zgloszenie.${extension}`);
    }

    const abortController = new AbortController();
    const webhookTimeout = setTimeout(() => abortController.abort(), 10000);
    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            body: form,
            signal: abortController.signal
        });
        if (!response.ok) {
            slogError('BUG', { actor: serverActor(), msg: `webhook returned HTTP ${response.status}` });
            return res.status(502).json({ error: 'Discord nie przyjął zgłoszenia.' });
        }
        res.json({ ok: true });
    } catch (error) {
        slogError('BUG', { actor: serverActor(), msg: `webhook request failed (${error.name || 'unknown error'})` });
        res.status(502).json({ error: 'Nie udało się połączyć z Discordem.' });
    } finally {
        clearTimeout(webhookTimeout);
    }
});

let activeAlert = null;
let alertUpdatedAt = 0;

function parseAlertTime(value) {
    const text = String(value || '').trim();
    if (!text) return null;

    const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    const dottedMatch = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[T ](\d{1,2}):(\d{2}))?$/);
    const match = isoMatch || dottedMatch;
    if (!match) return null;

    const isIso = Boolean(isoMatch);
    const year = Number(isIso ? match[1] : match[3]);
    const month = Number(match[2]);
    const day = Number(isIso ? match[3] : match[1]);
    const hasTime = Boolean(match[4]);
    const hour = hasTime ? Number(match[4]) : 23;
    const minute = hasTime ? Number(match[5]) : 59;
    const second = hasTime ? Number(isIso && match[6] ? match[6] : 0) : 59;

    if (month < 1 || month > 12 || day < 1 || day > 31 ||
        hour > 23 || minute > 59 || second > 59) return null;

    const date = new Date(year, month - 1, day, hour, minute, second);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 ||
        date.getDate() !== day || date.getHours() !== hour ||
        date.getMinutes() !== minute || date.getSeconds() !== second) return null;
    return date.getTime();
}

function parseDiscordAlert(payload) {
    if (!payload || typeof payload !== 'object') return null;

    let time = payload.time;
    let title = payload.title;
    let information = payload.information || payload.info;

    if (typeof payload.message === 'string') {
        const commands = [];
        const commandPattern = /\[([a-zA-Z]+):\s*([\s\S]*?)\]/g;
        let match;
        while ((match = commandPattern.exec(payload.message)) !== null) {
            commands.push([match[1].toLowerCase(), match[2].replace(/^["']|["']$/g, '').trim()]);
        }
        if (!commands.length) return null;
        for (const [key, value] of commands) {
            if (key === 'time') time = value;
            if (key === 'title' || key === 'tytul') title = value;
            if (key === 'information' || key === 'info' || key === 'informacja') information = value;
        }
    }

    title = typeof title === 'string' ? title.trim() : '';
    information = typeof information === 'string' ? information.trim() : '';
    if (!title || !information) return null;

    const expiresAt = parseAlertTime(time);
    if (!expiresAt || expiresAt <= Date.now()) return null;

    const source = JSON.stringify({ time: time || null, title, information });
    return {
        id: crypto.createHash('sha256').update(source).digest('hex'),
        expiresAt,
        title,
        information
    };
}

app.post('/api/alerts', express.json({ limit: '16kb' }), (req, res) => {
    const configuredSecret = process.env.DISCORD_ALERT_SECRET;
    if (!configuredSecret) {
        return res.status(503).json({ error: 'Alerty Discord nie są skonfigurowane.' });
    }
    const authorization = req.get('authorization') || '';
    if (authorization !== `Bearer ${configuredSecret}`) {
        return res.status(401).json({ error: 'Nieprawidłowy klucz alertu.' });
    }

    const alert = parseDiscordAlert(req.body);
    if (!alert) {
        return res.status(400).json({
            error: 'Nieprawidłowy alert. Wymagane są przyszły czas wygaśnięcia, tytuł i informacja.'
        });
    }
    activeAlert = alert;
    alertUpdatedAt = Date.now();
    io.emit('site-alert', activeAlert);
    res.json({ ok: true, active: true, alert: activeAlert });
});

app.delete('/api/alerts', (req, res) => {
    const configuredSecret = process.env.DISCORD_ALERT_SECRET;
    const authorization = req.get('authorization') || '';
    if (!configuredSecret || authorization !== `Bearer ${configuredSecret}`) {
        return res.status(configuredSecret ? 401 : 503).json({ error: 'Nieprawidłowy klucz lub konfiguracja alertu.' });
    }
    activeAlert = null;
    alertUpdatedAt = Date.now();
    io.emit('site-alert', null);
    res.json({ ok: true, active: false });
});

app.get('/api/alerts', (_req, res) => {
    if (activeAlert && activeAlert.expiresAt && activeAlert.expiresAt <= Date.now()) {
        activeAlert = null;
    }
    res.set('Cache-Control', 'no-store');
    res.json({
        active: Boolean(activeAlert),
        alert: activeAlert,
        updatedAt: alertUpdatedAt
    });
});

app.use(express.json({ limit: '16kb' }));
registerAccountRoutes(app, (accountId, event, payload) => {
    const sockets = accountSockets.get(String(accountId));
    if (sockets) sockets.forEach(socketId => io.to(socketId).emit(event, payload));
});

const { registerClassicGwentEvents } = require('./server_gwent_classic');
const games = {};

const SLOT_RELEASE_MS = 5 * 60 * 1000; // 5 min – zwolnij TYLKO slot (nie całą grę)
const EMPTY_LOBBY_MS = 30 * 1000;      // 30 s przy 0/2 – wtedy dopiero delete lobby
const TEST_EMPTY_MS = 5 * 1000;
const TOKEN_LOCK_MS = 20 * 1000;       // 20 s – po rozłączeniu token przestaje blokować slot

const localizedSeo = {
    pl: ['Klasyczny gwint 1na1 z znajomym', 'Zagraj w klasycznego gwinta (lub z modyfikatorami) identycznego jak w Wiedźminie 3 Dziki Gon ze znajomym. Stwórz lobby i graj', 'pl_PL'],
    en: ['Classic Gwent 1-on-1 with a friend', 'Play classic Gwent (or with modifiers), identical to The Witcher 3: Wild Hunt, with a friend. Create a lobby and play', 'en_US'],
    es: ['Gwent clásico 1 contra 1 con un amigo', 'Juega al Gwent clásico (o con modificaciones), idéntico al de The Witcher 3: Wild Hunt, con un amigo. Crea una sala y juega', 'es_ES'],
    de: ['Klassisches Gwent 1 gegen 1 mit einem Freund', 'Spiele klassisches Gwent (oder mit Modifikatoren), identisch mit The Witcher 3: Wild Hunt, mit einem Freund. Erstelle eine Lobby und spiele', 'de_DE'],
    fr: ['Gwent classique en 1 contre 1 avec un ami', 'Jouez au Gwent classique (ou avec des modificateurs), identique à celui de The Witcher 3: Wild Hunt, avec un ami. Créez un salon et jouez', 'fr_FR'],
    it: ['Gwent classico 1 contro 1 con un amico', 'Gioca a Gwent classico (o con modificatori), identico a quello di The Witcher 3: Wild Hunt, con un amico. Crea una lobby e gioca', 'it_IT'],
    cz: ['Klasický Gwint 1 proti 1 s kamarádem', 'Hrajte klasický Gwint (nebo s modifikátory), identický jako ve Witcher 3: Wild Hunt, s kamarádem. Vytvořte lobby a hrajte', 'cs_CZ'],
    ru: ['Классический Гвинт один на один с другом', 'Играйте в классический Гвинт (или с модификаторами), как в The Witcher 3: Wild Hunt, с другом. Создайте лобби и играйте', 'ru_RU'],
    ua: ['Класичний Гвинт один на один із другом', 'Грайте в класичний Гвінт (або з модифікаторами), як у The Witcher 3: Wild Hunt, із другом. Створіть лобі та грайте', 'uk_UA'],
    br: ['Gwent clássico 1 contra 1 com um amigo', 'Jogue Gwent clássico (ou com modificadores), idêntico ao de The Witcher 3: Wild Hunt, com um amigo. Crie uma sala e jogue', 'pt_BR']
};

function sendLocalizedIndex(req, res) {
    const language = req.params.lang;
    const [title, description, ogLocale] = localizedSeo[language];
    let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    html = html
        .replace(/<html lang="[^"]*">/, `<html lang="${language}">`)
        .replace(/(<meta name="description"[^>]*content=")[^"]*("[^>]*>)/, `$1${description}$2`)
        .replace(/(<meta property="og:title"[^>]*content=")[^"]*("[^>]*>)/, `$1${title}$2`)
        .replace(/(<meta property="og:description"[^>]*content=")[^"]*("[^>]*>)/, `$1${description}$2`)
        .replace(/(<meta property="og:locale"[^>]*content=")[^"]*("[^>]*>)/, `$1${ogLocale}$2`)
        .replace(/(<meta property="og:url"[^>]*content=")[^"]*("[^>]*>)/, `$1https://gwent-1vs1.uk/${language}$2`)
        .replace(/(<link rel="canonical"[^>]*href=")[^"]*("[^>]*>)/, `$1https://gwent-1vs1.uk/${language}$2`)
        .replace(/<title[^>]*>[^<]*<\/title>/, `<title>${title}</title>`);
    res.type('html').send(html);
}

app.get('/', (req, res) => {
    let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    const [title, description, ogLocale] = localizedSeo.pl;
    html = html
        .replace(/(<meta name="description"[^>]*content=")[^"]*("[^>]*>)/, `$1${description}$2`)
        .replace(/(<meta property="og:title"[^>]*content=")[^"]*("[^>]*>)/, `$1${title}$2`)
        .replace(/(<meta property="og:description"[^>]*content=")[^"]*("[^>]*>)/, `$1${description}$2`)
        .replace(/(<meta property="og:locale"[^>]*content=")[^"]*("[^>]*>)/, `$1${ogLocale}$2`)
        .replace(/(<meta property="og:url"[^>]*content=")[^"]*("[^>]*>)/, `$1https://gwent-1vs1.uk/pl$2`)
        .replace(/(<link rel="canonical"[^>]*href=")[^"]*("[^>]*>)/, `$1https://gwent-1vs1.uk/pl$2`)
        .replace(/<title[^>]*>[^<]*<\/title>/, `<title>${title}</title>`);
    res.type('html').send(html);
});

app.get('/:lang(pl|en|es|de|fr|it|cz|ru|ua|br)', sendLocalizedIndex);
app.get('/:lang(pl|en|es|de|fr|it|cz|ru|ua|br)/', sendLocalizedIndex);

app.get('/classic/code=:code', (req, res) => {
    const code = String(req.params.code || '');
    if (!/^\d{6}$/.test(code)) {
        return res.status(404).send('Nie znaleziono gry.');
    }
    const htmlPath = path.join(__dirname, 'public', 'tryby', 'klasyczny_gwint', 'game.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    html = html.replace('<head>', '<head>\n    <base href="/tryby/klasyczny_gwint/">');
    res.type('html').send(html);
});

app.get('/classic', (_req, res) => {
    const htmlPath = path.join(__dirname, 'public', 'tryby', 'klasyczny_gwint', 'game.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    html = html.replace('<head>', '<head>\n    <base href="/tryby/klasyczny_gwint/">');
    res.type('html').send(html);
});

app.use(express.static('public'));

// ========== HELPERY ==========

function generateToken() {
    return crypto.randomBytes(24).toString('hex');
}

function socketLabel(socket) {
    // legacy helper kept for rare call sites; prefer resolvePlayerLabel + slog
    const nickname = sanitizeNick(socket && socket.data && socket.data.nickname) || 'guest';
    return `${nickname} (${socket.id})`;
}

function findLobbyForSocket(socketId) {
    for (const [code, game] of Object.entries(games)) {
        if (!game || code === 'TEST') continue;
        if (game.p1 && game.p1.socketId === socketId) return code;
        if (game.p2 && game.p2.socketId === socketId) return code;
        if (game.player1 === socketId || game.player2 === socketId) return code;
    }
    return null;
}

function isSocketAlive(socketId) {
    if (!socketId) return false;
    const s = io.sockets.sockets.get(socketId);
    return !!(s && s.connected);
}

function syncLegacy(game) {
    // server_gwent_classic.js nadal używa player1 / player2
    game.player1 = game.p1 ? game.p1.socketId : null;
    game.player2 = game.p2 ? game.p2.socketId : null;
    game.player1Nickname = game.p1 ? game.p1.nickname : null;
    game.player2Nickname = game.p2 ? game.p2.nickname : null;
    game.player1Ready = !!(game.p1 && game.p1.ready);
    game.player2Ready = !!(game.p2 && game.p2.ready);
    game.isClosed = !!(game.p1 && game.p1.connected && game.p2 && game.p2.connected);
}

function occupiedSlots(game) {
    let n = 0;
    if (game.p1) n++;
    if (game.p2) n++;
    return n;
}

function clearEmptyTimer(game) {
    if (game.emptyTimer) {
        clearTimeout(game.emptyTimer);
        game.emptyTimer = null;
    }
}

function scheduleEmptyDelete(gameCode) {
    const game = games[gameCode];
    if (!game || gameCode === 'TEST') return;
    clearEmptyTimer(game);
    if (occupiedSlots(game) > 0) return;

    game.emptyTimer = setTimeout(() => {
        if (games[gameCode] && occupiedSlots(games[gameCode]) === 0) {
            slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'deleted lobby (empty 30s)' });
            delete games[gameCode];
        }
    }, EMPTY_LOBBY_MS);
}

function clearSlotTimer(slot) {
    if (slot && slot.leaveTimer) {
        clearTimeout(slot.leaveTimer);
        slot.leaveTimer = null;
    }
}

function clearTokenTimer(slot) {
    if (slot && slot.tokenTimer) {
        clearTimeout(slot.tokenTimer);
        slot.tokenTimer = null;
    }
}

/** Po 5 min offline – zwolnij slot, NIE kasuj całej gry jeśli ktoś jeszcze jest */
function scheduleSlotRelease(gameCode, which) {
    const game = games[gameCode];
    if (!game || !game[which]) return;
    clearSlotTimer(game[which]);

    game[which].leaveTimer = setTimeout(() => {
        const g = games[gameCode];
        if (!g || !g[which] || g[which].connected) return;

        slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: `freed slot ${which.toUpperCase()} (5 min offline)` });
        clearTokenTimer(g[which]);
        g[which] = null;
        syncLegacy(g);

        if (occupiedSlots(g) === 0) {
            scheduleEmptyDelete(gameCode);
        } else {
            g.isClosed = false;
            if (g.status === 'frozen') g.status = g.gameState ? 'playing' : 'open';
        }
        broadcastStatus(gameCode);
    }, SLOT_RELEASE_MS);
}

/** Po 20 s offline – token przestaje być wymagany (slot można zająć bez tokena) */
function scheduleTokenExpiry(gameCode, which) {
    const game = games[gameCode];
    if (!game || !game[which]) return;
    clearTokenTimer(game[which]);

    game[which].tokenTimer = setTimeout(() => {
        const g = games[gameCode];
        if (!g || !g[which] || g[which].connected) return;

        const tokenNick = which === 'p1'
            ? ((g.p1 && g.p1.nickname) || g.player1Nickname)
            : ((g.p2 && g.p2.nickname) || g.player2Nickname);
        slog('TOKEN', { lobby: gameCode, actor: serverActor(), msg: `token of ${formatNick(tokenNick)} expired (20s offline)` });
        g[which].token = null;
        g[which].tokenLocked = false;
    }, TOKEN_LOCK_MS);
}

function refreshConnectionFlags(game) {
    if (!game) return;
    if (game.p1 && game.p1.socketId && !isSocketAlive(game.p1.socketId)) {
        game.p1.connected = false;
    }
    if (game.p2 && game.p2.socketId && !isSocketAlive(game.p2.socketId)) {
        game.p2.connected = false;
    }
}

function buildStatus(game) {
    return {
        player1Id: game.p1 ? game.p1.socketId : null,
        player2Id: game.p2 ? game.p2.socketId : null,
        player1Connected: !!(game.p1 && game.p1.connected && isSocketAlive(game.p1.socketId)),
        player2Connected: !!(game.p2 && game.p2.connected && isSocketAlive(game.p2.socketId)),
        player1InGame: !!(game.p1 && game.p1.inGame),
        player2InGame: !!(game.p2 && game.p2.inGame),
        player1Nickname: game.p1 ? game.p1.nickname : null,
        player2Nickname: game.p2 ? game.p2.nickname : null,
        player1Avatar: game.p1 ? (game.p1.avatar || null) : null,
        player2Avatar: game.p2 ? (game.p2.avatar || null) : null,
        player1Ready: !!(game.p1 && game.p1.ready),
        player2Ready: !!(game.p2 && game.p2.ready),
        status: game.status
    };
}

function broadcastStatus(gameCode, specificSocket = null) {
    const game = games[gameCode];
    if (!game) return;

    if (gameCode === 'TEST') {
        const statusData = {
            player1Id: game.host || null,
            player2Id: (game.players && game.players[0]) || null,
            player1Connected: !!(game.host && isSocketAlive(game.host)),
            player2Connected: !!(game.players && game.players[0] && isSocketAlive(game.players[0])),
            player1Nickname: game.hostNickname || null,
            player2Nickname: game.opponentNickname || null,
            player1Ready: !!game.player1Ready,
            player2Ready: !!game.player2Ready,
            status: game.status
        };
        if (specificSocket) specificSocket.emit('opponent-status', statusData);
        else io.to(gameCode).emit('opponent-status', statusData);
        return;
    }

    refreshConnectionFlags(game);
    syncLegacy(game);
    const statusData = buildStatus(game);
    slogDebug('STATUS', { lobby: gameCode, actor: serverActor(), msg: `P1:${statusData.player1Connected} P2:${statusData.player2Connected} status=${game.status}` });

    if (specificSocket) specificSocket.emit('opponent-status', statusData);
    else io.to(gameCode).emit('opponent-status', statusData);
}

function tryUnfreeze(game) {
    if (game.status === 'frozen' && game.p1 && game.p1.connected && game.p2 && game.p2.connected) {
        game.status = game.gameState ? 'playing' : 'open';
        slog('LOBBY', { lobby: game.code || '?', actor: serverActor(), msg: 'unfroze lobby' });
    }
}

function isTokenLocked(slot) {
    return !!(slot && slot.token && slot.tokenLocked !== false);
}

function getSocketPublicAvatar(socket) {
    const account = socket && socket.data && socket.data.account;
    if (!account || account.hideAvatar || !account.avatar) return null;
    return account.avatar;
}

function getSocketIp(socket) {
    if (!socket || !socket.handshake) return null;
    const forwarded = socket.handshake.headers && socket.handshake.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return socket.handshake.address || (socket.request && socket.request.socket && socket.request.socket.remoteAddress) || null;
}

function getActiveKickBan(game, socket) {
    if (!game || !Array.isArray(game.kickedBans) || !game.kickedBans.length) return null;
    const now = Date.now();
    game.kickedBans = game.kickedBans.filter(ban => ban && ban.expiresAt > now);
    if (!game.kickedBans.length) return null;
    const accountId = socket && socket.data && socket.data.account ? String(socket.data.account.id) : null;
    const ip = getSocketIp(socket);
    return game.kickedBans.find(ban =>
        (ban.accountId && accountId && ban.accountId === accountId) ||
        (ban.ip && ip && ban.ip === ip)
    ) || null;
}

function clearLobbyTimers(game) {
    if (!game) return;
    clearEmptyTimer(game);
    if (game.lobbyStartTimer) {
        clearTimeout(game.lobbyStartTimer);
        game.lobbyStartTimer = null;
    }
    if (game.selectionTimer) {
        clearInterval(game.selectionTimer);
        game.selectionTimer = null;
    }
    if (game.mulliganTimer) {
        clearInterval(game.mulliganTimer);
        game.mulliganTimer = null;
    }
    if (game.p1) {
        clearSlotTimer(game.p1);
        clearTokenTimer(game.p1);
    }
    if (game.p2) {
        clearSlotTimer(game.p2);
        clearTokenTimer(game.p2);
    }
}

function closeEndedLobby(gameCode) {
    const game = games[gameCode];
    if (!game || gameCode === 'TEST') return;
    cancelLobbyInvitations(gameCode);
    clearInviteReservation(game);
    clearLobbyTimers(game);
    io.to(gameCode).emit('ended-lobby-closed');
    delete games[gameCode];
    slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'deleted lobby (game ended, 1 player left)' });
}

function removeHostLobby(gameCode, logReason) {
    const game = games[gameCode];
    if (!game || gameCode === 'TEST') return;
    cancelLobbyInvitations(gameCode);
    clearInviteReservation(game);
    if (game.p2 && game.p2.socketId) {
        io.to(game.p2.socketId).emit('opponent-left', 'Host zamknął lobby.');
    }
    clearLobbyTimers(game);
    delete games[gameCode];
    slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: `deleted lobby (${logReason})` });
}

function removeGuestFromLobby(gameCode, message) {
    const game = games[gameCode];
    if (!game || gameCode === 'TEST' || !game.p2) return;
    if (game.lobbyStartTimer) {
        clearTimeout(game.lobbyStartTimer);
        game.lobbyStartTimer = null;
    }
    if (game.selectionTimer) {
        clearInterval(game.selectionTimer);
        game.selectionTimer = null;
    }
    clearSlotTimer(game.p2);
    clearTokenTimer(game.p2);
    game.p2 = null;
    if (game.p1) game.p1.ready = false;
    if (game.status === 'frozen') game.status = game.gameState ? 'playing' : 'open';
    syncLegacy(game);
    if (game.p1 && game.p1.socketId) {
        io.to(game.p1.socketId).emit('opponentLeft', message || 'Przeciwnik opuścił lobby.');
    }
    broadcastStatus(gameCode);
}

function createLobbyForSocket(socket) {
    let gameCode;
    do {
        gameCode = Math.floor(100000 + Math.random() * 900000).toString();
    } while (games[gameCode]);

    games[gameCode] = {
        code: gameCode,
        status: 'open',
        p1: null,
        p2: null,
        emptyTimer: null,
        isClosed: false,
        player1: null,
        player2: null,
        player1Nickname: null,
        player2Nickname: null,
        player1Ready: false,
        player2Ready: false,
        gameMode: null,
        gameState: null,
        gameStarted: false,
        gameEnded: false,
        inSelection: false,
        kickedBans: [],
        lobbyStartTimer: null,
        selectionTimer: null
    };

    const assigned = assignToGame(games[gameCode], socket, socket.data.nickname, true, true, null);
    socket.join(gameCode);
    socket.emit('game-created', {
        gameCode,
        isPlayer1: true,
        role: 'p1',
        token: assigned ? assigned.token : null
    });
    slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, games[gameCode]), msg: 'created lobby' });
    broadcastStatus(gameCode);
    return games[gameCode];
}

/**
 * preferredIsP1: true/false/null
 * forceReclaim: true przy rejoin (menu→gra / F5)
 * clientToken: token z localStorage klienta
 * Zwraca: { isPlayer1, role, token } albo null
 */
function assignToGame(game, socket, nickname, preferredIsP1, forceReclaim, clientToken) {
    refreshConnectionFlags(game);

    const matchesSlotOwner = (slot) => Boolean(
        (clientToken && slot.token && clientToken === slot.token) ||
        (slot.accountId && socket.data && socket.data.account && String(socket.data.account.id) === slot.accountId)
    );

    // 1) Ten sam socket – już jesteś w slocie
    if (game.p1 && game.p1.socketId === socket.id) {
        game.p1.connected = true;
        clearSlotTimer(game.p1);
        clearTokenTimer(game.p1);
        if (nickname) game.p1.nickname = nickname;
        if (!game.p1.token) game.p1.token = generateToken();
        game.p1.tokenLocked = true;
        if (socket.data && socket.data.account) {
            game.p1.accountId = String(socket.data.account.id);
            game.p1.avatar = getSocketPublicAvatar(socket);
        }
        game.p1.ip = getSocketIp(socket) || game.p1.ip || null;
        syncLegacy(game);
        return { isPlayer1: true, role: 'p1', token: game.p1.token };
    }
    if (game.p2 && game.p2.socketId === socket.id) {
        game.p2.connected = true;
        clearSlotTimer(game.p2);
        clearTokenTimer(game.p2);
        if (nickname) game.p2.nickname = nickname;
        if (!game.p2.token) game.p2.token = generateToken();
        game.p2.tokenLocked = true;
        if (socket.data && socket.data.account) {
            game.p2.accountId = String(socket.data.account.id);
            game.p2.avatar = getSocketPublicAvatar(socket);
        }
        game.p2.ip = getSocketIp(socket) || game.p2.ip || null;
        syncLegacy(game);
        return { isPlayer1: false, role: 'p2', token: game.p2.token };
    }

    function takeSlot(which, existing) {
        clearSlotTimer(existing || null);
        clearTokenTimer(existing || null);

        // Stary socket – wyrzuć (jedno aktywne połączenie)
        if (existing && existing.socketId && existing.socketId !== socket.id) {
            const old = io.sockets.sockets.get(existing.socketId);
            if (old && old.connected) {
                old.emit('session-taken', 'Twoje miejsce zajęło inne połączenie.', 'sessionTaken');
                old.disconnect(true);
            }
        }

        // Ten sam token = ten sam gracz wraca → zostaw token
        // Inaczej (nowy gracz / wygasły) → nowy token
        const keepToken = existing && existing.token && clientToken && clientToken === existing.token;
        const token = keepToken ? existing.token : generateToken();

        game[which] = {
            socketId: socket.id,
            nickname: nickname || (existing && existing.nickname) || null,
            ready: false,
            connected: true,
            inGame: false,
            leaveTimer: null,
            tokenTimer: null,
            token: token,
            tokenLocked: true,
            accountId: (socket.data && socket.data.account && String(socket.data.account.id)) ||
                (existing && existing.accountId) || null,
            avatar: (socket.data && socket.data.account)
                ? getSocketPublicAvatar(socket)
                : ((existing && existing.avatar) || null),
            ip: getSocketIp(socket) || (existing && existing.ip) || null
        };
        clearEmptyTimer(game);
        syncLegacy(game);
        return { isPlayer1: which === 'p1', role: which, token };
    }

    // 2) REJOIN z preferowaną rolą (z URL host=)
    if (forceReclaim && preferredIsP1 === true) {
        const slot = game.p1;
        if (slot) {
            if (isTokenLocked(slot) && !matchesSlotOwner(slot)) {
                return null;
            }
            return takeSlot('p1', slot);
        }
        return takeSlot('p1', null);
    }
    if (forceReclaim && preferredIsP1 === false) {
        const slot = game.p2;
        if (slot) {
            if (isTokenLocked(slot) && !matchesSlotOwner(slot)) {
                return null;
            }
            return takeSlot('p2', slot);
        }
        return takeSlot('p2', null);
    }

    // 3) Martwy slot (offline) – zwykłe join
    if (game.p1 && !game.p1.connected) {
        if (!isTokenLocked(game.p1) || matchesSlotOwner(game.p1)) {
            return takeSlot('p1', game.p1);
        }
    }
    if (game.p2 && !game.p2.connected) {
        if (!isTokenLocked(game.p2) || matchesSlotOwner(game.p2)) {
            return takeSlot('p2', game.p2);
        }
    }

    // 4) Wolny slot (pierwsze dołączenie)
    if (!game.p1) {
        return takeSlot('p1', null);
    }
    if (!game.p2) {
        return takeSlot('p2', null);
    }

    return null;
}

function markDisconnected(gameCode, socketId) {
    const game = games[gameCode];
    if (!game || gameCode === 'TEST') return;

    let which = null;
    if (game.p1 && game.p1.socketId === socketId) which = 'p1';
    else if (game.p2 && game.p2.socketId === socketId) which = 'p2';
    if (!which) return;

    if (game[which].socketId !== socketId) return;

    if (game.gameEnded) {
        closeEndedLobby(gameCode);
        return;
    }

    game[which].connected = false;
    game[which].ready = false;
    game[which].tokenLocked = true;
    if (which === 'p1') {
        cancelLobbyInvitations(gameCode);
        clearInviteReservation(game);
    }
    syncLegacy(game);

    {
        const offNick = which === 'p1'
            ? ((game.p1 && game.p1.nickname) || game.player1Nickname)
            : ((game.p2 && game.p2.nickname) || game.player2Nickname);
        slog('LOBBY', { lobby: gameCode, actor: formatNick(offNick), msg: 'offline (token 20s, slot freed after 5 min)' });
    }
    scheduleTokenExpiry(gameCode, which);
    scheduleSlotRelease(gameCode, which);
    broadcastStatus(gameCode);
}

function getSessionToken(cookieHeader) {
    for (const part of String(cookieHeader || '').split(';')) {
        const separator = part.indexOf('=');
        if (separator < 0 || part.slice(0, separator).trim() !== 'gwent_account_session') continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch (_) {
            return null;
        }
    }
    return null;
}

function isOpenHostLobby(gameCode, hostSocketId) {
    const game = games[gameCode];
    return Boolean(game && game.status === 'open' && game.p1 &&
        game.p1.socketId === hostSocketId && game.p1.connected &&
        isSocketAlive(hostSocketId) && !game.p2 && !game.inviteReservation);
}

function clearInviteReservation(game) {
    if (!game || !game.inviteReservation) return;
    clearTimeout(game.inviteReservation.timer);
    game.inviteReservation = null;
}

function removeGameInvitation(invitationId, reason) {
    const invitation = gameInvitations.get(invitationId);
    if (!invitation) return;
    clearTimeout(invitation.timer);
    gameInvitations.delete(invitationId);
    const recipientSockets = accountSockets.get(invitation.recipientAccountId);
    if (recipientSockets) {
        recipientSockets.forEach(socketId => {
            const recipient = io.sockets.sockets.get(socketId);
            if (recipient) recipient.emit('game-invite-cancelled', { id: invitationId, reason: reason || '' });
        });
    }
}

function cancelLobbyInvitations(gameCode, reason = 'lobby-closed') {
    for (const [invitationId, invitation] of gameInvitations) {
        if (invitation.gameCode === gameCode) {
            removeGameInvitation(invitationId, reason);
        }
    }
}

function getAccountActivity(accountId) {
    const socketIds = accountSockets.get(String(accountId));
    if (!socketIds || !socketIds.size) return null;
    let activeInLobby = false;
    for (const socketId of socketIds) {
        const accountSocket = io.sockets.sockets.get(socketId);
        if (!accountSocket || !accountSocket.connected) continue;
        if (accountSocket.data.activity === 'game') return 'game';
        if (accountSocket.data.activity === 'lobby') activeInLobby = true;
    }
    return activeInLobby ? 'lobby' : null;
}

function notifyAccountActivity(accountId) {
    const socketIds = accountSockets.get(String(accountId));
    if (!socketIds) return;
    const status = getAccountActivity(accountId);
    socketIds.forEach(socketId => {
        const accountSocket = io.sockets.sockets.get(socketId);
        if (accountSocket) accountSocket.emit('account-activity', { status });
    });
}

async function notifyFriendsOfPresence(accountId) {
    const activity = getAccountActivity(accountId);
    const result = await getPool().query(
        `SELECT CASE WHEN requester_id = $1 THEN recipient_id ELSE requester_id END AS friend_id
         FROM account_friend_requests
         WHERE status = 'accepted' AND (requester_id = $1 OR recipient_id = $1)`,
        [accountId]
    );
    for (const row of result.rows) {
        const friendSockets = accountSockets.get(String(row.friend_id));
        if (!friendSockets) continue;
        friendSockets.forEach(friendSocketId => {
            const friendSocket = io.sockets.sockets.get(friendSocketId);
            if (friendSocket) {
                friendSocket.emit('friend-presence', {
                    userId: String(accountId),
                    online: activity !== null,
                    status: activity
                });
            }
        });
    }
}

function clearSocketAccount(socket) {
    const account = socket.data.account;
    if (!account) return;
    socket.data.account = null;
    const accountSocketIds = accountSockets.get(account.id);
    if (!accountSocketIds) return;
    accountSocketIds.delete(socket.id);
    if (!accountSocketIds.size) {
        accountSockets.delete(account.id);
    }
    notifyAccountActivity(account.id);
    notifyFriendsOfPresence(account.id).catch(error => {
        slogError('ACCOUNT', { actor: serverActor(), msg: 'failed to broadcast disconnect', err: error });
    });
}

function scheduleTestCleanup() {
    setTimeout(() => {
        const g = games['TEST'];
        if (!g) return;

        const hostOk = g.host && isSocketAlive(g.host);
        const p2Id = g.players && g.players[0];
        const p2Ok = p2Id && isSocketAlive(p2Id);

        if (g.gameState || g.status === 'playing' || g.status === 'frozen') {
            return;
        }

        if (!hostOk && !p2Ok) {
            slog('TEST', { actor: serverActor(), msg: 'lobby cleared (nobody online 60s)' });
            delete games['TEST'];
        }
    }, 60 * 1000);
}

// ========== SOCKET.IO ==========

io.on('connection', (socket) => {
    connectedSiteClients.add(socket.id);
    notifyAlertBot({
        type: 'site-clients',
        count: connectedSiteClients.size,
        sample: true
    });
    const handshakeNickname = socket.handshake.auth && socket.handshake.auth.nickname;
    socket.data.nickname = typeof handshakeNickname === 'string'
        ? handshakeNickname.trim().slice(0, 24)
        : '';
    slog('CONN', { actor: resolvePlayerLabel(socket, null), msg: `connected (${socket.id})` });

    socket.data.accountPromise = getAccountBySessionToken(
        getSessionToken(socket.handshake.headers.cookie)
    ).then(async account => {
        if (!account || !socket.connected) return null;
        const accountId = String(account.id);
        socket.data.account = {
            id: accountId,
            nickname: account.nickname,
            avatar: account.avatar || null,
            hideAvatar: Boolean(account.hide_avatar)
        };
        socket.data.activity = 'lobby';
        const publicAvatar = getSocketPublicAvatar(socket);
        for (const [gameCode, game] of Object.entries(games)) {
            if (gameCode === 'TEST' || !game) continue;
            let updated = false;
            if (game.p1 && game.p1.socketId === socket.id) {
                game.p1.accountId = accountId;
                game.p1.avatar = publicAvatar;
                updated = true;
            }
            if (game.p2 && game.p2.socketId === socket.id) {
                game.p2.accountId = accountId;
                game.p2.avatar = publicAvatar;
                updated = true;
            }
            if (updated) broadcastStatus(gameCode);
        }
        let accountSocketIds = accountSockets.get(accountId);
        if (!accountSocketIds) {
            accountSocketIds = new Set();
            accountSockets.set(accountId, accountSocketIds);
        }
        accountSocketIds.add(socket.id);
        notifyAccountActivity(accountId);
        try {
            await notifyFriendsOfPresence(accountId);
        } catch (error) {
            slogError('ACCOUNT', { actor: serverActor(), msg: 'failed to broadcast presence', err: error });
        }
        return socket.data.account;
    }).catch(error => {
        slogError('ACCOUNT', { actor: serverActor(), msg: 'failed to authenticate Socket.IO connection', err: error });
        socket.emit('account-feature-error');
        return null;
    });

    socket.on('watch-friends', async () => {
        await socket.data.accountPromise;
        const account = socket.data.account;
        if (!account) return;
        try {
            socket.emit('account-activity', { status: getAccountActivity(account.id) });
            const result = await getPool().query(
                `SELECT CASE WHEN requester_id = $1 THEN recipient_id ELSE requester_id END AS friend_id
                 FROM account_friend_requests
                 WHERE status = 'accepted' AND (requester_id = $1 OR recipient_id = $1)`,
                [account.id]
            );
            socket.emit('friend-presence-list', {
                users: result.rows.map(row => {
                    const userId = String(row.friend_id);
                    return { userId, status: getAccountActivity(userId) };
                }).filter(user => user.status)
            });
            socket.emit('game-invites-list', Array.from(gameInvitations.entries())
                .filter(([, invitation]) =>
                    invitation.recipientAccountId === account.id &&
                    isOpenHostLobby(invitation.gameCode, invitation.senderSocketId)
                )
                .map(([id, invitation]) => ({
                    id,
                    senderId: invitation.senderAccountId,
                    senderNickname: invitation.senderNickname,
                    gameCode: invitation.gameCode
                })));
            await notifyFriendsOfPresence(account.id);
        } catch (error) {
            slogError('ACCOUNT', { actor: serverActor(), msg: 'failed to fetch friends presence', err: error });
            socket.emit('account-feature-error');
        }
    });

    socket.on('set-activity', async data => {
        await socket.data.accountPromise;
        const account = socket.data.account;
        if (!account || !data || !['lobby', 'game'].includes(data.activity)) return;
        if (socket.data.activity === data.activity) return;
        socket.data.activity = data.activity;
        notifyAccountActivity(account.id);
        try {
            await notifyFriendsOfPresence(account.id);
        } catch (error) {
            slogError('ACCOUNT', { actor: serverActor(), msg: 'failed to update activity', err: error });
            socket.emit('account-feature-error');
        }
    });

    socket.on('account-logout', () => {
        const accountId = socket.data.account && socket.data.account.id;
        const accountSocketIds = accountId && accountSockets.get(accountId);
        if (!accountSocketIds) {
            clearSocketAccount(socket);
            return;
        }
        Array.from(accountSocketIds).forEach(socketId => {
            const accountSocket = io.sockets.sockets.get(socketId);
            if (accountSocket) clearSocketAccount(accountSocket);
        });
    });

    socket.on('send-game-invite', async data => {
        await socket.data.accountPromise;
        const account = socket.data.account;
        if (!account) {
            socket.emit('game-invite-error', 'login-required');
            return;
        }
        const recipientId = String(data && data.userId || '');
        if (!/^\d{1,19}$/.test(recipientId) || recipientId === account.id) {
            socket.emit('game-invite-error', 'invalid-player');
            return;
        }
        const existingGame = Object.values(games).find(candidate =>
            candidate.p1 && candidate.p1.socketId === socket.id
        );
        if (existingGame && !isOpenHostLobby(existingGame.code, socket.id)) {
            socket.emit('game-invite-error', existingGame.p2 ? 'lobby-occupied' : 'lobby-unavailable');
            return;
        }

        try {
            const friendship = await getPool().query(
                `SELECT 1 FROM account_friend_requests
                 WHERE status = 'accepted'
                   AND ((requester_id = $1 AND recipient_id = $2)
                     OR (requester_id = $2 AND recipient_id = $1))`,
                [account.id, recipientId]
            );
            if (!friendship.rowCount) {
                socket.emit('game-invite-error', 'not-friends');
                return;
            }
            if (socket.data.account !== account) {
                socket.emit('game-invite-error', 'lobby-unavailable');
                return;
            }
            if (!accountSockets.has(recipientId) || !getAccountActivity(recipientId)) {
                socket.emit('game-invite-error', 'player-offline');
                return;
            }

            let game = Object.values(games).find(candidate =>
                candidate.p1 && candidate.p1.socketId === socket.id
            );
            if (game && !isOpenHostLobby(game.code, socket.id)) {
                socket.emit('game-invite-error', game.p2 ? 'lobby-occupied' : 'lobby-unavailable');
                return;
            }
            if (!game) {
                for (const otherCode of Object.keys(games)) {
                    if (otherCode === 'TEST') continue;
                    const otherGame = games[otherCode];
                    if (otherGame && otherGame.p2 && otherGame.p2.socketId === socket.id) {
                        clearSlotTimer(otherGame.p2);
                        clearTokenTimer(otherGame.p2);
                        otherGame.p2 = null;
                        if (otherGame.status === 'frozen') otherGame.status = otherGame.gameState ? 'playing' : 'open';
                        syncLegacy(otherGame);
                        socket.leave(otherCode);
                        if (otherGame.p1 && otherGame.p1.socketId) {
                            io.to(otherGame.p1.socketId).emit('opponentLeft', 'Przeciwnik opuścił lobby.');
                        }
                        broadcastStatus(otherCode);
                    }
                }
                game = createLobbyForSocket(socket);
            }

            const invitationId = crypto.randomUUID();
            const invitation = {
                gameCode: game.code,
                recipientAccountId: recipientId,
                senderAccountId: account.id,
                senderSocketId: socket.id,
                senderNickname: account.nickname,
                timer: null
            };
            gameInvitations.set(invitationId, invitation);
            accountSockets.get(recipientId).forEach(recipientSocketId => {
                io.to(recipientSocketId).emit('game-invite', {
                    id: invitationId,
                    senderId: account.id,
                    senderNickname: account.nickname,
                    gameCode: game.code
                });
            });
            socket.emit('game-invite-sent', { nickname: account.nickname });
        } catch (error) {
            slogError('FRIENDS', { actor: resolvePlayerLabel(socket, null), msg: 'invite failed', err: error });
            socket.emit('game-invite-error', 'server-error');
        }
    });

    socket.on('respond-game-invite', async data => {
        await socket.data.accountPromise;
        const account = socket.data.account;
        const invitationId = String(data && data.id || '');
        const invitation = gameInvitations.get(invitationId);
        if (!account || !invitation ||
            invitation.recipientAccountId !== account.id) return;

        const accepted = Boolean(data && data.accept);
        if (accepted) {
            const game = games[invitation.gameCode];
            if (!game || !game.p1 || game.p1.socketId !== invitation.senderSocketId ||
                !game.p1.connected || !isSocketAlive(invitation.senderSocketId)) {
                removeGameInvitation(invitationId, 'lobby-closed');
                return;
            }
            if (game.p2 || (game.inviteReservation &&
                game.inviteReservation.accountId !== account.id)) {
                removeGameInvitation(invitationId, 'lobby-occupied');
                socket.emit('game-invite-error', 'lobby-occupied');
                return;
            }
            if (game.status !== 'open') {
                removeGameInvitation(invitationId, 'lobby-closed');
                return;
            }
            const kickBan = getActiveKickBan(game, socket);
            if (kickBan) {
                const remainingSeconds = Math.max(1, Math.ceil((kickBan.expiresAt - Date.now()) / 1000));
                socket.emit('join-error', `Zostałeś wyrzucony z tego lobby. Możesz dołączyć za ${remainingSeconds}s.`, 'kickedBan', { seconds: remainingSeconds });
                return;
            }
            const reservation = {
                accountId: account.id,
                timer: setTimeout(() => {
                    if (game.inviteReservation === reservation) game.inviteReservation = null;
                }, 15000)
            };
            clearInviteReservation(game);
            game.inviteReservation = reservation;
        }
        removeGameInvitation(invitationId, 'answered');
        if (accepted) cancelLobbyInvitations(invitation.gameCode, 'lobby-occupied');
        if (accepted) {
            socket.emit('game-invite-accepted', { gameCode: invitation.gameCode });
            const sender = io.sockets.sockets.get(invitation.senderSocketId);
            if (sender) sender.emit('game-invite-response', { accepted: true });
        } else {
            const sender = io.sockets.sockets.get(invitation.senderSocketId);
            if (sender) sender.emit('game-invite-response', { accepted: false });
        }
    });

    socket.on('create-game', () => {
        createLobbyForSocket(socket);
    });

    socket.on('kick-opponent', (data) => {
        const gameCode = String((data && data.gameCode) || '').trim();
        const game = games[gameCode];
        if (!game || gameCode === 'TEST' || !game.p1 || game.p1.socketId !== socket.id) return;
        if (!game.p2 || game.gameStarted || game.gameState || game.gameEnded) return;

        const kickedSlot = game.p2;
        const kickedSocket = kickedSlot.socketId ? io.sockets.sockets.get(kickedSlot.socketId) : null;
        const accountId = (kickedSocket && kickedSocket.data && kickedSocket.data.account && String(kickedSocket.data.account.id)) ||
            kickedSlot.accountId || null;
        const ip = (kickedSocket && getSocketIp(kickedSocket)) || kickedSlot.ip || null;

        if (!Array.isArray(game.kickedBans)) game.kickedBans = [];
        const now = Date.now();
        game.kickedBans = game.kickedBans.filter(ban => ban && ban.expiresAt > now);
        game.kickedBans.push({
            accountId,
            ip,
            expiresAt: now + 30 * 1000
        });

        if (game.selectionTimer) {
            clearInterval(game.selectionTimer);
            game.selectionTimer = null;
        }
        clearSlotTimer(kickedSlot);
        clearTokenTimer(kickedSlot);
        game.p2 = null;
        if (game.p1) game.p1.ready = false;
        if (game.status === 'frozen') game.status = 'open';
        syncLegacy(game);

        if (kickedSocket) {
            kickedSocket.leave(gameCode);
            kickedSocket.emit('kicked-from-lobby', { gameCode });
        }
        socket.emit('opponent-kicked', { gameCode });
        slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: `kicked ${formatNick(kickedSlot && kickedSlot.nickname)} (ban 30s)` });
        broadcastStatus(gameCode);
    });

    socket.on('join-game', (data) => {
        const gameCode = String((data && data.gameCode) || '').trim();
        const nickname = (data && data.nickname) || null;
        if (typeof nickname === 'string') socket.data.nickname = nickname.trim().slice(0, 24);
        const clientToken = (data && data.token) || null;
        const game = games[gameCode];

        if (!game) {
            socket.emit('join-error', 'Gra o tym kodzie nie istnieje!', 'gameNotFound');
            return;
        }
        if (gameCode === 'TEST' || game.isPublic) {
            socket.emit('join-error', 'Użyj innego trybu dla tej gry.', 'differentMode');
            return;
        }
        if (game.gameEnded) {
            socket.emit('join-error', 'Gra została już zakończona.', 'gameEnded');
            return;
        }

        const isReclaimingHost = Boolean(clientToken && game.p1 && clientToken === game.p1.token);
        if (!isReclaimingHost) {
            const kickBan = getActiveKickBan(game, socket);
            if (kickBan) {
                const remainingSeconds = Math.max(1, Math.ceil((kickBan.expiresAt - Date.now()) / 1000));
                socket.emit('join-error', `Zostałeś wyrzucony z tego lobby. Możesz dołączyć za ${remainingSeconds}s.`, 'kickedBan', { seconds: remainingSeconds });
                return;
            }
        }

        if (game.inviteReservation &&
            (!socket.data.account || socket.data.account.id !== game.inviteReservation.accountId)) {
            socket.emit('join-error', 'Lobby zajęte.', 'lobbyOccupied');
            return;
        }
        refreshConnectionFlags(game);
        if (game.p1 && game.p1.connected && isSocketAlive(game.p1.socketId)
            && game.p2 && game.p2.connected && isSocketAlive(game.p2.socketId)) {
            socket.emit('join-error', 'Gra jest już pełna!', 'gameFull');
            return;
        }

        const assigned = assignToGame(game, socket, nickname, null, false, clientToken);
        if (!assigned) {
            socket.emit('join-error', 'Gra jest już pełna lub slot zablokowany!', 'slotUnavailable');
            return;
        }

        socket.join(gameCode);
        tryUnfreeze(game);

        // Resume only real in-progress games or card-selection phase — not lobby-only "frozen"
        const resumeGame = Boolean(!game.gameEnded && (
            game.gameState ||
            game.status === 'playing' ||
            game.status === 'scoia-decision' ||
            game.inSelection
        ));

        socket.emit('join-success', {
            gameCode,
            isPlayer1: assigned.isPlayer1,
            role: assigned.role,
            player1Id: game.player1,
            player2Id: game.player2,
            token: assigned.token,
            resumeGame
        });

        if (assigned.role === 'p2') {
            clearInviteReservation(game);
            cancelLobbyInvitations(gameCode, 'lobby-occupied');
        }
        if (assigned.role === 'p2' && game.p1) {
            io.to(game.p1.socketId).emit('opponent-joined', { opponentId: socket.id });
        }
        if (assigned.role === 'p1' && game.p2) {
            io.to(game.p2.socketId).emit('opponent-joined', { opponentId: socket.id });
        }

        slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: resumeGame ? `rejoined as ${assigned.role.toUpperCase()} (resume game)` : `joined as ${assigned.role.toUpperCase()}` });
        broadcastStatus(gameCode);
    });

    socket.on('rejoin-game', (data) => {
        const gameCode = String((data && data.gameCode) || '').trim();
        const nickname = (data && data.nickname) || null;
        if (typeof nickname === 'string') socket.data.nickname = nickname.trim().slice(0, 24);
        const clientToken = (data && data.token) || null;
        let preferredIsP1 = null;
        if (typeof (data && data.isPlayer1) === 'boolean') {
            preferredIsP1 = data.isPlayer1;
        }

        const game = games[gameCode];
        if (!game) {
            socket.emit('join-error', 'Lobby nie istnieje lub wygasło.', 'lobbyExpired');
            return;
        }

        if (gameCode !== 'TEST' && game.gameEnded) {
            socket.emit('join-error', 'Gra została już zakończona.', 'lobbyExpired');
            return;
        }

        if (gameCode === 'TEST') {
            let g = games['TEST'];
            if (!g) {
                g = games['TEST'] = {
                    host: null,
                    players: [],
                    isClosed: false,
                    hostNickname: 'test1',
                    opponentNickname: null,
                    status: 'waiting',
                    player1Ready: true,
                    player2Ready: true,
                    player1: null,
                    player2: null
                };
            }

            const pref = typeof (data && data.isPlayer1) === 'boolean' ? data.isPlayer1 : null;

            if (pref === true || (pref === null && !g.host)) {
                g.host = socket.id;
                g.player1 = socket.id;
                if (nickname) g.hostNickname = nickname || 'test1';
                socket.join('TEST');
                socket.emit('join-success', { gameCode: 'TEST', isPlayer1: true, role: 'p1' });
                socket.emit('test-game-joined', { gameCode: 'TEST', isHost: true, nickname: g.hostNickname || 'test1' });
                slog('TEST', { actor: resolvePlayerLabel(socket, null), msg: 'rejoined as test1' });
            } else {
                if (!g.players) g.players = [];
                if (!g.players.includes(socket.id)) {
                    g.players = [socket.id];
                }
                g.player2 = socket.id;
                g.isClosed = true;
                if (nickname) g.opponentNickname = nickname || 'test2';
                socket.join('TEST');
                socket.emit('join-success', { gameCode: 'TEST', isPlayer1: false, role: 'p2' });
                socket.emit('test-game-joined', { gameCode: 'TEST', isHost: false, nickname: g.opponentNickname || 'test2' });
                slog('TEST', { actor: resolvePlayerLabel(socket, null), msg: 'rejoined as test2' });
            }

            if (g.host) g.player1 = g.host;
            if (g.players && g.players[0]) g.player2 = g.players[0];
            broadcastStatus('TEST');
            return;
        }

        refreshConnectionFlags(game);
        const p1Alive = Boolean(game.p1 && game.p1.connected && isSocketAlive(game.p1.socketId));
        const p2Alive = Boolean(game.p2 && game.p2.connected && isSocketAlive(game.p2.socketId));
        const isMatchingP1 = Boolean(game.p1 && (game.p1.socketId === socket.id || (clientToken && clientToken === game.p1.token)));
        const isMatchingP2 = Boolean(game.p2 && (game.p2.socketId === socket.id || (clientToken && clientToken === game.p2.token)));
        if (p1Alive && p2Alive && !isMatchingP1 && !isMatchingP2) {
            socket.emit('join-error', 'Gra jest już pełna!', 'gameFull');
            return;
        }
        if (!isMatchingP1) {
            const kickBan = getActiveKickBan(game, socket);
            if (kickBan) {
                const remainingSeconds = Math.max(1, Math.ceil((kickBan.expiresAt - Date.now()) / 1000));
                socket.emit('join-error', `Zostałeś wyrzucony z tego lobby. Możesz dołączyć za ${remainingSeconds}s.`, 'kickedBan', { seconds: remainingSeconds });
                return;
            }
        }

        const assigned = assignToGame(game, socket, nickname, preferredIsP1, true, clientToken);
        if (!assigned) {
            socket.emit('join-error', 'Nie można dołączyć – brak prawidłowego tokena lub gra pełna.', 'invalidToken');
            return;
        }

        if (game[assigned.role]) {
            game[assigned.role].inGame = true;
        }
        socket.join(gameCode);

        // Selection phase vs in-progress game:
        // - With gameState: real resume, keep gameStarted
        // - Without gameState: card selection — do NOT mark gameStarted,
        //   reset ready so lobby-ready does not auto force-finish with empty decks
        if (game.gameState) {
            game.gameStarted = true;
            tryUnfreeze(game);
        } else {
            game.inSelection = true;
            if (assigned.isPlayer1 && game.p1) game.p1.ready = false;
            if (!assigned.isPlayer1 && game.p2) game.p2.ready = false;
            if (typeof syncLegacy === 'function') syncLegacy(game);
            if (game.status === 'frozen' || game.status === 'starting') {
                game.status = 'open';
            }
            tryUnfreeze(game);
        }

        socket.emit('join-success', {
            gameCode,
            isPlayer1: assigned.isPlayer1,
            role: assigned.role,
            player1Id: game.player1,
            player2Id: game.player2,
            token: assigned.token,
            resumeGame: Boolean(game.gameState && !game.gameEnded)
        });

        slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: `rejoined as ${assigned.role.toUpperCase()}` });
        broadcastStatus(gameCode);

        if (game.gameState && (game.status === 'playing' || game.status === 'scoia-decision' || game.status === 'frozen')) {
            slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'rejoined (resume game)' });
            socket.emit('resume-in-game', {
                gameCode: gameCode,
                status: game.status
            });
        }
    });

    socket.on('find-public-game', () => {
        let targetCode = Object.keys(games).find(code => {
            const g = games[code];
            return g && g.isPublic && !g.isClosed && Array.isArray(g.players) && g.players.length === 0;
        });

        if (targetCode) {
            socket.emit('public-game-found', { gameCode: targetCode });
        } else {
            const newCode = 'PUB' + Math.floor(1000 + Math.random() * 9000);
            games[newCode] = {
                host: socket.id,
                players: [],
                isClosed: false,
                isPublic: true,
                hostNickname: null,
                opponentNickname: null,
                status: 'waiting',
                player1Ready: false,
                player2Ready: false
            };
            socket.join(newCode);
            socket.emit('join-success', { gameCode: newCode, isHost: true });
        }
    });

    socket.on('find-test-game', () => {
        const testCode = 'TEST';
        if (!games[testCode]) {
            games[testCode] = {
                host: socket.id,
                players: [],
                isClosed: false,
                hostNickname: 'test1',
                opponentNickname: null,
                status: 'waiting',
                player1Ready: true,
                player2Ready: false,
                player1: socket.id,
                player2: null
            };
            socket.join(testCode);
            socket.emit('test-game-joined', { gameCode: testCode, isHost: true, nickname: 'test1' });
            slog('TEST', { actor: resolvePlayerLabel(socket, null), msg: 'joined as test1' });
        } else if (games[testCode].players.length === 0 && games[testCode].host !== socket.id) {
            games[testCode].players.push(socket.id);
            games[testCode].isClosed = true;
            games[testCode].opponentNickname = 'test2';
            games[testCode].player2Ready = true;
            games[testCode].player2 = socket.id;
            socket.join(testCode);
            socket.emit('test-game-joined', { gameCode: testCode, isHost: false, nickname: 'test2' });
            io.to(games[testCode].host).emit('opponent-joined', { opponentId: socket.id });
            slog('TEST', { actor: resolvePlayerLabel(socket, null), msg: 'joined as test2' });
            broadcastStatus(testCode);
        } else if (games[testCode].host === socket.id || (games[testCode].players || []).includes(socket.id)) {
            const isHost = games[testCode].host === socket.id;
            socket.emit('test-game-joined', {
                gameCode: testCode,
                isHost,
                nickname: isHost ? 'test1' : 'test2'
            });
        } else {
            socket.emit('test-game-error', 'Zajęte - trwa już gra testowa.');
        }
    });

    socket.on('set-nickname', (data) => {
        const gameCode = data && data.gameCode;
        const nickname = data && data.nickname;
        const game = games[gameCode];
        if (!game || gameCode === 'TEST') return;
        if (typeof nickname !== 'string') return;
        const newNick = nickname.trim().slice(0, 24);
        const oldNick = sanitizeNick(socket.data.nickname)
            || sanitizeNick(game.p1 && game.p1.socketId === socket.id && game.p1.nickname)
            || sanitizeNick(game.p2 && game.p2.socketId === socket.id && game.p2.nickname)
            || null;
        socket.data.nickname = newNick;

        if (game.p1 && game.p1.socketId === socket.id) {
            game.p1.nickname = newNick;
        } else if (game.p2 && game.p2.socketId === socket.id) {
            game.p2.nickname = newNick;
        } else if (data.isPlayer1 && game.p1) {
            game.p1.nickname = newNick;
        } else if (game.p2) {
            game.p2.nickname = newNick;
        }

        syncLegacy(game);
        if (oldNick && oldNick !== sanitizeNick(newNick)) {
            slog('CONN', { lobby: gameCode, actor: formatNick(oldNick), msg: `nickname changed to ${formatNick(newNick)}` });
        } else {
            slog('CONN', { lobby: gameCode, actor: formatNick(newNick), msg: 'nickname set' });
        }
        broadcastStatus(gameCode);
    });

    socket.on('player-ready', (data) => {
        const gameCode = data && data.gameCode;
        const isReady = !!(data && data.isReady);
        const game = games[gameCode];
        if (!game) return;

        let isP1 = false;
        let isP2 = false;

        if (game.p1 || game.p2) {
            isP1 = !!(game.p1 && game.p1.socketId === socket.id);
            isP2 = !!(game.p2 && game.p2.socketId === socket.id);
            if (!isP1 && !isP2 && typeof data.isPlayer1 === 'boolean') {
                isP1 = data.isPlayer1;
                isP2 = !data.isPlayer1;
            }
            if (!isP1 && !isP2) return;

            if (isP1 && game.p1) game.p1.ready = isReady;
            if (isP2 && game.p2) game.p2.ready = isReady;
            if (typeof syncLegacy === 'function') syncLegacy(game);
            else {
                game.player1Ready = isP1 ? isReady : !!game.player1Ready;
                game.player2Ready = isP2 ? isReady : !!game.player2Ready;
                if (isP1) game.player1Ready = isReady;
                if (isP2) game.player2Ready = isReady;
            }
        } else if (gameCode === 'TEST' || game.host !== undefined) {
            isP1 = game.host === socket.id || game.player1 === socket.id;
            isP2 = (game.players && game.players.includes(socket.id)) || game.player2 === socket.id;
            if (!isP1 && !isP2 && typeof data.isPlayer1 === 'boolean') {
                isP1 = data.isPlayer1;
                isP2 = !data.isPlayer1;
            }
            if (!isP1 && !isP2) return;

            if (isP1) {
                game.player1Ready = isReady;
                game.player1 = socket.id;
                game.host = socket.id;
                if (!game.player1Nickname) game.player1Nickname = game.hostNickname || 'test1';
            } else {
                game.player2Ready = isReady;
                game.player2 = socket.id;
                if (!game.players) game.players = [];
                if (!game.players.includes(socket.id)) game.players = [socket.id];
                if (!game.player2Nickname) game.player2Nickname = game.opponentNickname || 'test2';
            }
        } else {
            if (typeof data.isPlayer1 !== 'boolean') return;
            isP1 = data.isPlayer1;
            isP2 = !data.isPlayer1;
            if (isP1) game.player1Ready = isReady;
            else game.player2Ready = isReady;
        }

        slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: isReady ? 'ready' : 'unready' });

        if (game.lobbyStartTimer) {
            clearTimeout(game.lobbyStartTimer);
            game.lobbyStartTimer = null;
        }
        if (game.selectionTimer) {
            clearInterval(game.selectionTimer);
            game.selectionTimer = null;
        }

        const r1 = !!game.player1Ready;
        const r2 = !!game.player2Ready;

        if (r1 && r2) {
            // inSelection=true means both players are on the classic selection screen.
            // Otherwise this is lobby ready — start a synchronized server-side 5s transition timer.
            if (game.inSelection || game.gameState) {
                if (game.p1 || game.p2) game.status = 'frozen';
                slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'both ready, starting' });
                io.to(gameCode).emit('force-finish-selection');
            } else {
                slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'both ready in lobby, waiting for selection' });
                io.to(gameCode).emit('lobby-both-ready');
                if (game.p1 && game.p2) {
                    game.lobbyStartTimer = setTimeout(() => {
                        const g = games[gameCode];
                        if (!g) return;
                        g.lobbyStartTimer = null;
                        if (g.inSelection || g.gameState || g.gameEnded) return;
                        refreshConnectionFlags(g);
                        syncLegacy(g);
                        if (!g.p1 || !g.p2 || !g.p1.connected || !g.p2.connected || !g.p1.ready || !g.p2.ready) return;
                        g.inSelection = true;
                        g.p1.ready = false;
                        g.p2.ready = false;
                        syncLegacy(g);
                        slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'moving both players to selection' });
                        io.to(gameCode).emit('lobby-start-game');
                    }, 5000);
                }
            }
        } else if (r1 || r2) {
            // Countdown only during card selection; lobby has its own 5s timer
            if (game.inSelection || game.gameState) {
                let count = 60;
                game.selectionTimer = setInterval(() => {
                    io.to(gameCode).emit('start-game-countdown', { seconds: count });
                    count--;
                    if (count < 0) {
                        clearInterval(game.selectionTimer);
                        game.selectionTimer = null;
                        if (game.p1 || game.p2) game.status = 'frozen';
                        io.to(gameCode).emit('force-finish-selection');
                    }
                }, 1000);
            }
        } else {
            io.to(gameCode).emit('start-game-countdown', { seconds: null });
        }

        const targetId = isP1
            ? (game.player2 || (game.players && game.players[0]) || (game.p2 && game.p2.socketId))
            : (game.player1 || game.host || (game.p1 && game.p1.socketId));
        if (targetId) io.to(targetId).emit('opponent-ready-status', { isReady });
    });

    registerClassicGwentEvents(socket, io, games);

    socket.on('send-to-p1', (data) => {
        const game = games[data && data.gameCode];
        if (game && game.player1) {
            io.to(game.player1).emit('message-from-p2', { player2Id: socket.id, message: data.message });
        }
    });

    socket.on('send-to-p2', (data) => {
        if (data && data.message && data.message.type === 'start-game') {
            // Do not set gameStarted here — players still enter card selection first.
            // gameStarted is set when gameState is created in force-start-game / classic flow.
            const game = Object.values(games).find(candidate =>
                candidate.p1 && candidate.p1.socketId === socket.id
            );
            if (game) {
                if (game.lobbyStartTimer) {
                    clearTimeout(game.lobbyStartTimer);
                    game.lobbyStartTimer = null;
                }
                game.inSelection = true;
                // Reset ready so selection screen requires a fresh ready from both players
                if (game.p1) game.p1.ready = false;
                if (game.p2) game.p2.ready = false;
                if (typeof syncLegacy === 'function') syncLegacy(game);
            }
        }
        if (data && data.player2Id) {
            io.to(data.player2Id).emit('message-from-p1', data.message);
        }
    });

    socket.on('p1Left', () => {
        for (const gameCode of Object.keys(games)) {
            if (gameCode === 'TEST') continue;
            const game = games[gameCode];
            if (!game || !game.p1 || game.p1.socketId !== socket.id) continue;

            slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'left (host), lobby closed' });
            if (game.gameEnded) {
                closeEndedLobby(gameCode);
                continue;
            }
            removeHostLobby(gameCode, 'host z menu');
        }
    });

    socket.on('p2Left', (message) => {
        for (const gameCode of Object.keys(games)) {
            if (gameCode === 'TEST') continue;
            const game = games[gameCode];
            if (!game || !game.p2 || game.p2.socketId !== socket.id) continue;

            slog('LOBBY', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'left' });
            if (game.gameEnded) {
                closeEndedLobby(gameCode);
                continue;
            }
            removeGuestFromLobby(gameCode, message);
        }
    });

    socket.on('disconnect', (reason) => {
        connectedSiteClients.delete(socket.id);
        notifyAlertBot({
            type: 'site-clients',
            count: connectedSiteClients.size,
            sample: false
        });
        {
            const lobbyCode = findLobbyForSocket(socket.id);
            slog('CONN', { lobby: lobbyCode, actor: resolvePlayerLabel(socket, lobbyCode ? games[lobbyCode] : null), msg: `disconnected: ${reason} (${socket.id})` });
        }

        clearSocketAccount(socket);
        for (const [invitationId, invitation] of gameInvitations) {
            if (invitation.senderSocketId === socket.id) {
                removeGameInvitation(invitationId, 'connection-closed');
            }
        }

        for (const gameCode of Object.keys(games)) {
            if (gameCode === 'TEST') {
                const g = games['TEST'];
                if (g && (g.host === socket.id || (g.players || []).includes(socket.id))) {
                    scheduleTestCleanup();
                }
                continue;
            }
            const game = games[gameCode];
            if (!game) continue;
            if (!game.gameStarted && !game.inSelection && !game.gameState && !game.gameEnded) {
                if (game.p1 && game.p1.socketId === socket.id) {
                    removeHostLobby(gameCode, 'host rozłączył się w lobby');
                    continue;
                }
                if (game.p2 && game.p2.socketId === socket.id) {
                    removeGuestFromLobby(gameCode, 'Przeciwnik opuścił lobby.');
                    slog('LOBBY', { lobby: gameCode, actor: serverActor(), msg: 'removed P2 after disconnect in lobby' });
                    continue;
                }
            }
            markDisconnected(gameCode, socket.id);
        }
    });
});

process.stdin.setEncoding('utf8');
process.stdin.on('data', (data) => {
    const input = data.trim().toLowerCase();
    if (input === 'rt') {
        slog('SYS', { actor: serverActor(), msg: 'TEST lobby reset' });
        if (games['TEST']) {
            io.to('TEST').emit('opponent-left', 'Lobby zostało zrestartowane przez system.');
            delete games['TEST'];
        }
    }
});

const port = Number(process.env.PORT) || 3000;

function notifyAlertBot(message) {
    if (!alertBotProcess || !alertBotProcess.connected) return;
    alertBotProcess.send(message, error => {
        if (error) slogError('ALERT', { actor: serverActor(), msg: 'failed to forward connection state', err: error });
    });
}

function startAlertBot() {
    const botDirectory = path.join(__dirname, 'bot-gwint-strona');
    const botScript = path.join(botDirectory, 'bot.js');
    const botEnvironment = { ...process.env };
    if (!botEnvironment.DISCORD_BOT_TOKEN) delete botEnvironment.DISCORD_BOT_TOKEN;
    if (!botEnvironment.DISCORD_ALERT_SECRET) delete botEnvironment.DISCORD_ALERT_SECRET;
    botEnvironment.ALERT_API_URL = process.env.ALERT_API_URL ||
        `http://127.0.0.1:${port}/api/alerts`;

    alertBotProcess = spawn(process.execPath, [botScript], {
        cwd: botDirectory,
        env: botEnvironment,
        stdio: ['inherit', 'inherit', 'inherit', 'ipc']
    });
    alertBotProcess.on('spawn', () => {
        notifyAlertBot({
            type: 'site-clients',
            count: connectedSiteClients.size,
            sample: connectedSiteClients.size > 0
        });
    });
    alertBotProcess.on('error', error => {
        slogError('ALERT', { actor: serverActor(), msg: 'failed to start bot process', err: error });
    });
    alertBotProcess.on('exit', code => {
        alertBotProcess = null;
        if (code !== 0) {
            slogError('ALERT', { actor: serverActor(), msg: `bot process exited with code ${code}` });
        }
    });
}

process.once('exit', () => {
    if (alertBotProcess) alertBotProcess.kill();
});

async function startServer() {
    if (process.env.DATABASE_URL) {
        await initializeAccountsDatabase();
        slog('ACCOUNT', { actor: serverActor(), msg: 'database ready' });
    }

    server.listen(port, '0.0.0.0', () => {
        slog('SYS', { actor: serverActor(), msg: `listening on :${port}` });
        startAlertBot();
    });
}

startServer().catch(error => {
    slogError('SYS', { actor: serverActor(), msg: 'failed to start server', err: error });
    process.exitCode = 1;
});
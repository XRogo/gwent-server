/**
 * Unified server console logger.
 * Format: [TAG] [lobbyCode?] *nick* action
 * - Lobby code only when the event belongs to a lobby
 * - Nick is the site nickname (sanitized); server actions use *{SERWER}*
 * - Role suffix (P1)/(P2) only when both players share the same nick
 * - DEBUG_LOGS=1 enables noisy lines (STATUS, state saved, etc.)
 */

const DEBUG_LOGS = process.env.DEBUG_LOGS === '1' || process.env.DEBUG_LOGS === 'true';

function sanitizeNick(raw) {
    if (raw == null || raw === '') return null;
    const cleaned = String(raw)
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/[*\[\]]/g, '')
        .trim()
        .slice(0, 24);
    return cleaned || null;
}

function formatNick(raw, role) {
    const name = sanitizeNick(raw);
    const orange = '\x1b[33m';   // żółty (w Railway wygląda jak pomarańcz/żółty)
    const reset = '\x1b[0m';
    if (!name) return `${orange}*{guest}*${reset}`;
    if (role) return `${orange}*${name}*(${role})${reset}`;
    return `${orange}*${name}*${reset}`;
}

function serverActor() {
    return '\x1b[32m[SERWER]\x1b[0m';   // zielony
}

/**
 * Resolve display nick for a socket in optional game context.
 * Prefer lobby slot nick, then socket.data.nickname, then guest.
 * Adds (P1)/(P2) only when both slots share the same nick.
 */
function resolvePlayerLabel(socket, game, preferredRole) {
    let nick = null;
    let role = null;

    if (game) {
        const isP1 = game.p1 && socket && game.p1.socketId === socket.id;
        const isP2 = game.p2 && socket && game.p2.socketId === socket.id;
        if (isP1) {
            nick = game.p1.nickname || (socket && socket.data && socket.data.nickname);
            role = 'P1';
        } else if (isP2) {
            nick = game.p2.nickname || (socket && socket.data && socket.data.nickname);
            role = 'P2';
        } else if (preferredRole === 'P1' || preferredRole === 'p1') {
            nick = (game.p1 && game.p1.nickname) || game.player1Nickname || (socket && socket.data && socket.data.nickname);
            role = 'P1';
        } else if (preferredRole === 'P2' || preferredRole === 'p2') {
            nick = (game.p2 && game.p2.nickname) || game.player2Nickname || (socket && socket.data && socket.data.nickname);
            role = 'P2';
        } else {
            nick = socket && socket.data && socket.data.nickname;
        }

        const n1 = sanitizeNick((game.p1 && game.p1.nickname) || game.player1Nickname);
        const n2 = sanitizeNick((game.p2 && game.p2.nickname) || game.player2Nickname);
        if (!(n1 && n2 && n1 === n2)) {
            role = null;
        }
    } else {
        nick = socket && socket.data && socket.data.nickname;
        role = null;
    }

    return formatNick(nick, role);
}

function resolveSideLabel(game, isPlayer1) {
    if (!game) return isPlayer1 ? '*P1*' : '*P2*';
    const nick = isPlayer1
        ? ((game.p1 && game.p1.nickname) || game.player1Nickname)
        : ((game.p2 && game.p2.nickname) || game.player2Nickname);
    const n1 = sanitizeNick((game.p1 && game.p1.nickname) || game.player1Nickname);
    const n2 = sanitizeNick((game.p2 && game.p2.nickname) || game.player2Nickname);
    const role = (n1 && n2 && n1 === n2) ? (isPlayer1 ? 'P1' : 'P2') : null;
    return formatNick(nick, role);
}

function cardsList(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return '[]';
    return '[' + arr.map(n => String(n)).join(', ') + ']';
}

/**
 * Build a log line.
 * slog('G CLS', { lobby: '123456', actor: '*Geralt*', msg: 'played 117 on p2R2' })
 * slog('CONN', { actor: '*Geralt*', msg: 'connected (abc123)' })
 */
function slog(tag, opts = {}) {
    const parts = [`[${tag}]`];
    if (opts.lobby != null && opts.lobby !== '') {
        parts.push(`[${opts.lobby}]`);
    }
    if (opts.actor) {
        parts.push(opts.actor);
    }
    if (opts.msg) {
        parts.push(opts.msg);
    }
    console.log(parts.join(' '));
}

function slogDebug(tag, opts = {}) {
    if (!DEBUG_LOGS) return;
    slog(tag, opts);
}

function slogError(tag, opts = {}) {
    const parts = [`[${tag}]`];
    if (opts.lobby != null && opts.lobby !== '') parts.push(`[${opts.lobby}]`);
    if (opts.actor) parts.push(opts.actor);
    if (opts.msg) parts.push(opts.msg);
    if (opts.err) {
        console.error(parts.join(' '), opts.err);
    } else {
        console.error(parts.join(' '));
    }
}

function slogWarn(tag, opts = {}) {
    const parts = [`[${tag}]`];
    if (opts.lobby != null && opts.lobby !== '') parts.push(`[${opts.lobby}]`);
    if (opts.actor) parts.push(opts.actor);
    if (opts.msg) parts.push(opts.msg);
    console.warn(parts.join(' '));
}

module.exports = {
    DEBUG_LOGS,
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
};

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Client, Events, GatewayIntentBits } = require('discord.js');
const { formatChangelogMessages } = require('./changelogFormatter');

const channelId = process.env.ALERT_CHANNEL_ID || '1578494165795471360';
const changelogChannelId = '1578586107879362620';
const apiUrl = process.env.ALERT_API_URL || 'http://localhost:3000/api/alerts';
const botToken = process.env.DISCORD_BOT_TOKEN;
const alertSecret = process.env.DISCORD_ALERT_SECRET;
const pollIntervalMs = 2 * 60 * 1000;
const statePath = path.join(__dirname, '.alert-state.json');

if (typeof process.send !== 'function') {
    console.error('[ALERT BOT] Uruchom serwer strony z głównego katalogu; serwer zarządza próbkowaniem.');
    process.exit(1);
}

function getCommandValues(content) {
    const values = {};
    for (const line of content.split(/\r?\n/)) {
        const match = line.match(/^\s*\[(time|title|tytul|information|info|informacja):\s*(.*?)\]\s*$/i);
        if (!match) continue;

        const key = match[1].toLowerCase();
        const value = match[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').trim();
        if (key === 'time') values.time = value;
        if (key === 'title' || key === 'tytul') {
            values.title = value.replace(/\\n|\{newline\}/gi, '\n');
        }
        if (key === 'information' || key === 'info' || key === 'informacja') {
            values.information = value.replace(/\\n|\{newline\}/gi, '\n');
        }
    }
    return values;
}

function isAlertCommand(content) {
    return /^\s*\[(time|title|tytul|information|info|informacja):/im.test(content);
}

function loadState() {
    try {
        const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if ((state.messageId !== null && typeof state.messageId !== 'string') ||
            !Number.isFinite(state.createdTimestamp)) {
            throw new Error('Nieprawidłowy format pliku stanu alertów.');
        }
        return state;
    } catch (error) {
        if (error.code === 'ENOENT') return { messageId: null, createdTimestamp: 0 };
        throw error;
    }
}

let trackedMessage = loadState();
let hasActiveAlert = null;
let pollInProgress = false;
let activeSiteClients = 0;
let clientReady = false;
let pendingSample = false;
let pollTimer = null;

function saveTrackedMessage(message) {
    trackedMessage = {
        messageId: message.id,
        createdTimestamp: message.createdTimestamp
    };
    fs.writeFileSync(statePath, JSON.stringify(trackedMessage));
}

async function findCurrentCommand(channel) {
    const recentMessages = await channel.messages.fetch({ limit: 100 });
    const newestCandidate = Array.from(recentMessages.values())
        .filter(message => isAlertCommand(message.content))
        .sort((left, right) => right.createdTimestamp - left.createdTimestamp)[0] || null;

    if (!trackedMessage.messageId) {
        if (newestCandidate) saveTrackedMessage(newestCandidate);
        return newestCandidate;
    }

    let existingMessage = recentMessages.get(trackedMessage.messageId) || null;
    if (!existingMessage) {
        try {
            existingMessage = await channel.messages.fetch(trackedMessage.messageId);
        } catch (error) {
            if (Number(error.code) !== 10008) throw error;
        }
    }

    let currentMessage = null;
    if (existingMessage && isAlertCommand(existingMessage.content)) {
        currentMessage = newestCandidate &&
            newestCandidate.createdTimestamp > existingMessage.createdTimestamp
            ? newestCandidate
            : existingMessage;
    } else if (newestCandidate &&
        newestCandidate.createdTimestamp > trackedMessage.createdTimestamp) {
        currentMessage = newestCandidate;
    }

    if (currentMessage && currentMessage.id !== trackedMessage.messageId) {
        saveTrackedMessage(currentMessage);
    }
    return currentMessage;
}

async function clearActiveAlert() {
    if (hasActiveAlert === false) return;
    const response = await fetch(apiUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${alertSecret}` }
    });
    if (!response.ok) {
        throw new Error(`Serwer nie usunął alertu: HTTP ${response.status}`);
    }
    hasActiveAlert = false;
    console.log('[ALERT BOT] Alert odwołany lub wygasł.');
}

async function syncAlert() {
    if (pollInProgress) return;
    pollInProgress = true;
    try {
        console.log('[ALERT BOT] Próbkuję kanał alertów.');
        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.isTextBased() || !channel.messages) {
            throw new Error('Skonfigurowany kanał nie jest dostępny jako kanał tekstowy.');
        }

        const message = await findCurrentCommand(channel);
        if (!message) {
            await clearActiveAlert();
            return;
        }

        const values = getCommandValues(message.content);
        if (!values.time || !values.title || !values.information) {
            await clearActiveAlert();
            return;
        }

        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${alertSecret}`
            },
            body: JSON.stringify(values)
        });

        if (response.status === 400) {
            await clearActiveAlert();
            return;
        }
        if (!response.ok) {
            throw new Error(`Serwer nie przyjął alertu: HTTP ${response.status}`);
        }

        if (!hasActiveAlert) {
            console.log('[ALERT BOT] Aktywny alert zsynchronizowany ze stroną.');
        }
        hasActiveAlert = true;
    } catch (error) {
        console.error('[ALERT BOT] Nie udało się sprawdzić alertu.', error);
    } finally {
        pollInProgress = false;
    }
}

function updatePolling() {
    if (!clientReady) return;
    if (activeSiteClients > 0 && !pollTimer) {
        pollTimer = setInterval(syncAlert, pollIntervalMs);
    } else if (activeSiteClients === 0 && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }

    if (pendingSample && activeSiteClients > 0) {
        pendingSample = false;
        syncAlert();
    }
}

process.on('message', message => {
    if (!message || message.type !== 'site-clients' || !Number.isInteger(message.count)) return;
    activeSiteClients = Math.max(0, message.count);
    if (message.sample === true) pendingSample = true;
    updatePolling();
});

if (!botToken) {
    console.error('Brakuje DISCORD_BOT_TOKEN w pliku .env bota.');
    process.exit(1);
}
if (!alertSecret) {
    console.error('Brakuje DISCORD_ALERT_SECRET w pliku .env bota.');
    process.exit(1);
}

let parsedApiUrl;
try {
    parsedApiUrl = new URL(apiUrl);
} catch {
    console.error('ALERT_API_URL musi być poprawnym adresem URL.');
    process.exit(1);
}
if (!['http:', 'https:'].includes(parsedApiUrl.protocol)) {
    console.error('ALERT_API_URL musi używać HTTP albo HTTPS.');
    process.exit(1);
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

client.once(Events.ClientReady, readyClient => {
    clientReady = true;
    console.log(`Bot zalogowany jako ${readyClient.user.tag}. Próbki co 2 minuty tylko przy aktywnych graczach.`);
    updatePolling();
});

client.on(Events.Error, error => {
    console.error('[ALERT BOT] Błąd klienta Discord.', error);
});

client.on(Events.MessageCreate, async message => {
    if (message.author.bot || message.channelId !== changelogChannelId) return;
    const command = message.content.trim().match(/^-daj(?:\s+(\d+))?$/i);
    if (!command) return;

    const count = command[1] === undefined ? 1 : Number(command[1]);
    if (!Number.isSafeInteger(count) || count < 1) {
        await message.reply('Użycie: `-daj` albo `-daj 3` (liczba musi być większa od zera).');
        return;
    }

    try {
        const messages = formatChangelogMessages(count);
        if (!messages.length) {
            await message.reply('Changelog nie zawiera wpisów do wysłania.');
            return;
        }
        for (const content of messages) {
            await message.channel.send({
                content,
                allowedMentions: { parse: [] }
            });
        }
    } catch (error) {
        console.error('[CHANGELOG BOT] Nie udało się przygotować changeloga.', error);
        await message.reply(error.message || 'Nie udało się wysłać changeloga.');
    }
});

client.login(botToken).catch(error => {
    console.error('[ALERT BOT] Logowanie do Discorda nie powiodło się.', error.message);
    process.exit(1);
});

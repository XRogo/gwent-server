const changelogEntries = require('../public/changelog.js');

const HEADER = '## __**AKTUALIZACJA**__';
const DISCORD_MESSAGE_LIMIT = 2000;

function numberedEntries(value, prefix) {
    const pattern = new RegExp(`^${prefix}(\\d+)$`);
    return Object.entries(value || {})
        .filter(([key]) => pattern.test(key))
        .sort((left, right) =>
            Number(left[0].slice(prefix.length)) - Number(right[0].slice(prefix.length)));
}

function getVersionLabel(entry) {
    const versions = [entry.version0, entry.version1].filter(Boolean);
    if (versions.length) return versions.join(' / ');
    return entry.version || '';
}

function formatEntry(entry) {
    const lines = [HEADER];
    for (const [, change] of numberedEntries(entry.zmiany, 'line')) {
        if (typeof change === 'string') {
            const text = change.trim();
            if (text) lines.push(`* ${text}`);
            continue;
        }
        if (!change || typeof change !== 'object') continue;

        const title = typeof change.title === 'string' ? change.title.trim() : '';
        if (title) lines.push(`* ${title}`);
        for (const [, subtitle] of numberedEntries(change, 'subtitle')) {
            if (typeof subtitle === 'string' && subtitle.trim()) {
                lines.push(`  - ${subtitle.trim()}`);
            }
        }
    }

    lines.push(`-# ${getVersionLabel(entry)}`);
    return lines.join('\n');
}

function formatChangelogMessages(count) {
    const entries = changelogEntries.filter(entry =>
        entry && (entry.version0 || entry.version1 || entry.version) && entry.zmiany);
    const selectedEntries = entries.slice(0, count);
    const messages = [];
    let currentMessage = '';

    for (const entry of selectedEntries) {
        const formattedEntry = formatEntry(entry);
        if (formattedEntry.length > DISCORD_MESSAGE_LIMIT) {
            throw new Error(`Wpis ${getVersionLabel(entry)} przekracza limit długości wiadomości Discorda.`);
        }

        const nextMessage = currentMessage
            ? `${currentMessage}\n\n${formattedEntry}`
            : formattedEntry;
        if (nextMessage.length > DISCORD_MESSAGE_LIMIT) {
            messages.push(currentMessage);
            currentMessage = formattedEntry;
        } else {
            currentMessage = nextMessage;
        }
    }

    if (currentMessage) messages.push(currentMessage);
    return messages;
}

module.exports = { formatChangelogMessages };

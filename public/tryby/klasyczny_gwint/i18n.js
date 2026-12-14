const supportedLanguages = new Set(['pl', 'en', 'br', 'cz', 'de', 'es', 'fr', 'it', 'ru', 'ua']);

let requestedLanguage = 'pl';
try {
    requestedLanguage = localStorage.getItem('lang') || 'pl';
} catch (error) {
    console.warn('[I18N] Could not read the selected language from local storage.', error);
}

export const currentLanguage = supportedLanguages.has(requestedLanguage)
    ? requestedLanguage
    : 'pl';

const response = await fetch(new URL(`./locales/${currentLanguage}.json`, import.meta.url));
if (!response.ok) {
    throw new Error(`[I18N] Failed to load ${currentLanguage} locale: HTTP ${response.status}`);
}

export const messages = await response.json();

document.documentElement.lang = currentLanguage;

export function t(path, values = {}) {
    const message = path.split('.').reduce((value, key) => {
        if (value && Object.prototype.hasOwnProperty.call(value, key)) {
            return value[key];
        }
        return undefined;
    }, messages);

    if (typeof message !== 'string') {
        throw new Error(`[I18N] Missing translation: ${path}`);
    }

    return message.replace(/\{(\w+)\}/g, (placeholder, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : placeholder
    ));
}

export function applyTranslations(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(element => {
        element.textContent = t(element.dataset.i18n);
    });

    root.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
        element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
    });

    root.querySelectorAll('[data-i18n-alt]').forEach(element => {
        element.setAttribute('alt', t(element.dataset.i18nAlt));
    });
}

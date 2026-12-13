import { t } from './i18n.js';
import cards from './cards.js';
import { krole } from './krole.js';
import * as moce from './moce.js';
import przejscia from './przejsca.js';

export function localizeGameData() {
    cards.forEach(card => {
        card.nazwa = t(`cards.n${card.numer}`);
        card.opis = t(`cards.o${card.numer}`);
    });

    krole.forEach(leader => {
        leader.nazwa = t(`cards.n${leader.numer}`);
        leader.opis = t(`cards.o${leader.numer}`);
        leader.umiejetnosc = t(`cards.u${leader.numer}`);
    });

    const applyPowerTranslations = value => {
        if (!value || typeof value !== 'object') return;
        if (value.translationKey) {
            value.nazwa = t(`powers.n.${value.translationKey}`);
            value.opis = t(`powers.o.${value.translationKey}`);
            delete value.translationKey;
            return;
        }
        Object.values(value).forEach(applyPowerTranslations);
    };
    Object.values(moce).forEach(applyPowerTranslations);

    przejscia.forEach(transition => {
        transition.opis = t(`transitions.${transition.numer}`);
    });
}

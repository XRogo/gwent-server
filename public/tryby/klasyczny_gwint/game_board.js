import cards from './cards.js';
import { getCardImage } from './cardImages.js';
import { renderCardHTML, getPowerImage } from './bcard_render.js';
import * as moce from './moce.js';
import { showPowiek, hidePowiek, renderPowiek, updateMulliganSwaps } from './rcard.js';
import { krole } from './krole.js';
import { isLeaderUsable } from './krol_code.js';
import { showPrzejscie, hidePrzejscie, getIsShowing } from './przejsciakod.js';
import { playFrostFx, syncFrostFx } from './frost_fx.js';
import { playFogFx, syncFogFx } from './fog_fx.js';
import { playRainFx, syncRainFx } from './rain_fx.js';
import { playStormFx } from './storm_fx.js';
import { t } from './i18n.js';
import {
    animateLeaderFromDeck,
    animateOpponentLeaderFromDeck,
    animateDeckToHand,
    animateBoardToGraveyard,
    animateCardToDeck,
    animateElement,
    getElement4KPos
} from './animacje.js';
import {
    runPorzogaOnCardElement,
    playHeroCardEffect,
    playWezwanieOnCards,
    playCardLandDustOnElement,
    playPowerIconOnElement,
    playCardLandWithPower,
    powerHasIconAnim,
    preloadAnimEffects
} from './anim_effects.js';

// Preload card images to avoid flickering when they appear in hand/board
function preloadCardImages() {
    console.log("[BOARD] Preloading card assets...");
    preloadAnimEffects();
    cards.forEach(card => {
        const src = getCardImage(card);
        if (src) {
            const img = new Image();
            img.src = src;
        }
    });

    // Usunięto preload rewersów powodujący błędy 404 u przeciwnika (np. polnoc_rewers.webp)
}
preloadCardImages();

// --- GLOBALNE FUNKCJE POMOCNICZE (DOSTĘPNE DLA WSZYSTKICH) ---
const isSpecialSlotCard = (card) => {
    if (!card) return false;
    return (card.moc === 'rog' || card.moc === 'grzybki' || card.numer === '002' || card.numer === '000') && typeof card.punkty !== 'number';
};

const getBaseSound = (card, data) => {
    if (card.moc === 'szpieg') return 'szpiegSound';
    if (card.bohater) return 'zagranieBohateraSound';
    if (card.moc === 'manek' || card.numer === '001') return 'manekinSound';
    if (card.moc === 'rog' && (card.numer === '002' || typeof card.punkty !== 'number')) return 'rogDowodcySound';
    if (card.moc === 'rog') return 'rogDowodcySound';
    if (card.moc === 'porz') return 'porzogaSound';
    if (card.moc === 'mroz') return 'mrozSound';
    if (card.moc === 'mgla') return 'mglaSound';
    if (card.moc === 'deszcz') return 'deszczSound';
    if (card.moc === 'niebo') return 'czystenieboSound';
    if (card.moc === 'sztorm') return 'sztormSound';
    if (card.pozycja === 3) return 'zagranie3Sound';
    if (card.numer === '000') {
        return (data && data.grzybkiApplied) ? 'grzybkiSound' : 'pusteGrzybkiSound';
    }
    if (card.moc === 'berserk' && data && data.grzybkiApplied) {
        return 'grzybkiSound';
    }
    if (card.pozycja === 2 && !card.bohater && card.moc !== 'manek') return 'zagranie2Sound';
    return 'zagranie1Sound';
};

const markArrivedInState = (numer, player, board, specificSlotKey = null) => {
    if (specificSlotKey) {
        window.arrivedBoardCards.add(specificSlotKey);
    } else {
        let found = false;
        Object.keys(board).forEach(rk => {
            if (found) return;
            const row = board[rk];
            if (Array.isArray(row)) {
                row.forEach((n, i) => {
                    if (found) return;
                    const key = `${rk}_${i}`;
                    if (String(n) === String(numer) && !window.arrivedBoardCards.has(key)) {
                        window.arrivedBoardCards.add(key);
                        found = true;
                    }
                });
            }
        });
    }
    renderAll(currentNick);
};

const runDecoyFlyBack = async (decoyDetails, from4K) => {
    const replacedCard = cards.find(c => String(c.numer) === String(decoyDetails.replacedNumer));
    if (!replacedCard) return;

    // Obliczamy docelowe miejsce w ręce (dla gracza)
    const isMyDecoy = decoyDetails.row.startsWith(isPlayer1Local ? 'p1' : 'p2');
    let to4K = isMyDecoy ? { x: 2090, y: 1811 } : { x: 2090, y: -300 };

    if (isMyDecoy) {
        // Znajdujemy indeks karty w ręce (powinna być już dodana przez syncHand przed animacją)
        const handIdx = playerHand.findIndex(c => String(c.numer) === String(replacedCard.numer));
        if (handIdx !== -1) {
            const areaLeft = 1163;
            const areaRight = 3018;
            const count = playerHand.length;
            const totalAreaWidth = areaRight - areaLeft;
            const cardW = 180;
            let cardStep = cardW + 5;
            if (count * cardStep > totalAreaWidth) {
                cardStep = (totalAreaWidth - cardW) / (count - 1);
            }
            const occupiedWidth = (count > 0 ? (count - 1) * cardStep + cardW : 0);
            const startX = (totalAreaWidth - occupiedWidth) / 2;

            to4K = {
                x: areaLeft + startX + handIdx * cardStep,
                y: 1691
            };
        }
    }

    await new Promise(resolve => {
        const el = createAnimationCardElement(replacedCard, 180, 239);
        const targetW = isMyDecoy ? 180 : 50;
        const targetH = isMyDecoy ? 239 : 66;

        animateElement(el, from4K, to4K, 180, 239, () => {
            if (window.playSound) window.playSound('addCardSpySound');
            resolve();
        }, targetW, targetH);

        // Trigger manual move and shrink
        requestAnimationFrame(() => requestAnimationFrame(() => {
            const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
            const bL = (window.innerWidth - 3840 * scale) / 2;
            const bT = (window.innerHeight - 2160 * scale) / 2;
            el.style.left = `${to4K.x * scale + bL}px`;
            el.style.top = `${to4K.y * scale + bT}px`;
            el.style.width = `${targetW * scale}px`;
            el.style.height = `${targetH * scale}px`;
        }));
    });
};


function reconcileArrivedCards(board, excludeNumerStrings = []) {
    if (!board) return;
    Object.keys(board).forEach(rk => {
        const row = board[rk];
        if (Array.isArray(row)) {
            row.forEach((num, idx) => {
                const key = `${rk}_${idx}`;
                // Dodajemy tylko te, których nie ma w arrived I które nie lądują teraz (exclude)
                if (!window.arrivedBoardCards.has(key) && !excludeNumerStrings.includes(String(num))) {
                    window.arrivedBoardCards.add(key);
                }
            });
        }
    });
}

function reconcileArrivedWeatherCards(weather, excludeWeatherStr = null) {
    if (!window.arrivedWeatherCards) window.arrivedWeatherCards = new Set();
    if (!weather) return;
    weather.forEach(wStr => {
        if (wStr !== excludeWeatherStr && !window.arrivedWeatherCards.has(wStr)) {
            window.arrivedWeatherCards.add(wStr);
        }
    });
}

/**
 * Liczy pozycję 4K slotu w rzędzie wprost z layoutu (tak samo jak renderRowCards),
 * dla rzędu z `count` kartami. Używane awaryjnie, gdy placeholder nie istnieje w DOM.
 */
function computeRowSlot4K(rowKey, index, count) {
    const isP1 = isPlayer1Local;
    const side = rowKey && rowKey.startsWith(isP1 ? 'p1' : 'p2') ? 'self' : 'opp';
    const n = parseInt(String(rowKey || '').slice(-1), 10);
    const coords = rowCoords[`${side}${n}`];
    if (!coords) return { x: 1412, y: 1000 }; // tylko gdy rowKey jest nieprawidłowy
    const cardH = coords.h;
    const cardW = cardH * (180 / 240);
    let cardStep = cardW + 5;
    if (count * cardStep > coords.w && count > 1) {
        cardStep = (coords.w - cardW) / (count - 1);
    }
    const occupied = count > 0 ? (count - 1) * cardStep + cardW : 0;
    const startX = (coords.w - occupied) / 2;
    return {
        x: coords.x + startX + Math.max(0, index | 0) * cardStep,
        y: coords.y
    };
}

const resolveBoardTarget4K = (rowKey, cardIdx, isMe, data, lpc) => {
    // Preferuj realny slot w DOM – unikamy lotu na „środek planszy”
    const placeholder = document.getElementById(`slot-placeholder-${rowKey}_${cardIdx}`);
    if (placeholder) return getElement4KPos(placeholder);

    if (lpc && lpc.moc === 'porz' && typeof lpc.punkty !== 'number') {
        return isMe ? { x: 3110, y: 1682 } : { x: 3110, y: 168 };
    }

    if (lpc && isSpecialSlotCard(lpc)) {
        let foundSide = null, foundRow = null;
        ['p1', 'p2'].forEach(side => {
            [1, 2, 3].forEach(r => {
                if (String(data.board[`${side}S${r}`]) === String(lpc.numer)) {
                    foundSide = side;
                    foundRow = r;
                }
            });
        });
        if (foundSide && foundRow) {
            const sSlotEl = document.getElementById(`special-slot-${foundSide}-${foundRow}`);
            if (sSlotEl) return getElement4KPos(sSlotEl);
        }
    }

    if (lpc && (lpc.typ === 'pogoda' || ['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(lpc.moc))) {
        const weatherEl = document.getElementById('weather-container');
        if (weatherEl) {
            const weatherList = boardState.weather || [];
            if (lpc.moc === 'niebo') {
                const p = getElement4KPos(weatherEl);
                p.x += (549 / 2) - 90;
                return p;
            }
            const last3 = weatherList.slice(-3);
            let foundIndex = last3.findIndex(wStr => wStr.split('-')[1] === String(lpc.numer));
            if (foundIndex === -1) foundIndex = Math.max(0, last3.length - 1);
            const count = Math.min(weatherList.length, 3);
            const wW = 549;
            const cW = 239 * (180 / 240);
            let cStep = cW + 5;
            if (count * cStep > wW) cStep = (wW - cW) / Math.max(1, count - 1);
            const startX = (wW - (count > 0 ? (count - 1) * cStep + cW : 0)) / 2;
            const containerPos = getElement4KPos(weatherEl);
            return {
                x: containerPos.x + startX + foundIndex * cStep,
                y: containerPos.y
            };
        }
    }

    // Fallback: policz slot z layoutu rzędu (z uwzględnieniem rozsunięcia kart po sortowaniu)
    const rowCount = ((data && data.board && data.board[rowKey]) || (boardState && boardState[rowKey]) || []).length;
    return computeRowSlot4K(rowKey, cardIdx, rowCount);
};

const playLandFxAndSound = async (slotEl, lpc, data, resolveAfterSound = false) => {
    const baseSound = getBaseSound(lpc, data);

    const landPromise = (async () => {
        if (!slotEl) return;
        if (lpc.bohater) {
            await playHeroCardEffect(slotEl); // sam odpala zagranieBohateraSound
        } else {
            await playCardLandWithPower(slotEl, lpc.moc);
        }
    })();

    const soundPromise = new Promise(r => {
        // bohater / manekin / pożoga – dźwięk już gdzie indziej albo w FX
        if (lpc.bohater || baseSound === 'manekinSound' || lpc.moc === 'porz' || lpc.moc === 'iporz') {
            r();
            return;
        }
        if (window.playSound) {
            if (resolveAfterSound) window.playSound(baseSound, r);
            else {
                window.playSound(baseSound);
                r();
            }
        } else {
            r();
        }
    });

    await Promise.all([landPromise, soundPromise]);
};

const handleCardAnimationSequence = async (data) => {
    const isMe = data.lastPlayedBy === (isPlayer1Local ? 'p1' : 'p2');
    const usedSlotsInSequence = new Set();

    window.bondPreviousArrivedCards = new Set(window.arrivedBoardCards || []);
    window.bondPreviousCounts = {};
    window.pendingBondGroups = new Set();

    const freshNumers = new Set();
    if (data.lastPlayedCard) freshNumers.add(String(data.lastPlayedCard));
    if (data.musteredDetails) {
        data.musteredDetails.forEach(m => freshNumers.add(String(m.numer)));
    }

    Object.keys(data.board).forEach(rk => {
        const row = data.board[rk];
        if (Array.isArray(row)) {
            row.forEach(num => {
                const sNum = String(num);
                const c = cards.find(x => String(x.numer) === sNum);
                if (c && c.moc === 'wiez') {
                    const bondIds = new Set([String(c.numer)]);
                    if (c.summon) {
                        c.summon.split(',').map(s => s.trim()).forEach(id => bondIds.add(String(id)));
                    }
                    const bKey = `${rk}_bond_${[...bondIds].sort().join('_')}`;
                    if (window.bondPreviousCounts[bKey] === undefined) {
                        let prevArrivedCount = 0;
                        row.forEach((n, idx) => {
                            if (bondIds.has(String(n)) && window.bondPreviousArrivedCards.has(`${rk}_${idx}`)) {
                                prevArrivedCount++;
                            }
                        });
                        window.bondPreviousCounts[bKey] = prevArrivedCount;

                        const totalInRow = row.filter(n => bondIds.has(String(n))).length;
                        const hasFresh = row.some(n => bondIds.has(String(n)) && freshNumers.has(String(n)));
                        if (hasFresh && totalInRow > 1) {
                            window.pendingBondGroups.add(bKey);
                        }
                    }
                }
            });
        }
    });

    if (data.decoyDetails) {
        const d = data.decoyDetails;
        window.activeDecoySequences.set(`${d.row}_${d.index}`, String(d.replacedNumer));
        renderAll(currentNick);
    }

    // 1. ZAGRANA KARTA
    const lp = data.lastPlayedCard;
    const lpc = cards.find(c => String(c.numer) === String(lp));

    if (lpc) {
        let rowKey = '';
        let cardIdx = -1;
        // Preferuj slot z serwera (indeks PO posortowaniu rzędu)
        if (data.targetSlot && data.targetSlot.row != null && data.targetSlot.index >= 0) {
            rowKey = data.targetSlot.row;
            cardIdx = data.targetSlot.index;
            usedSlotsInSequence.add(`${rowKey}_${cardIdx}`);
        } else if (data.decoyDetails) {
            rowKey = data.decoyDetails.row;
            cardIdx = data.decoyDetails.index;
            usedSlotsInSequence.add(`${rowKey}_${cardIdx}`);
        } else {
            // fallback: szukaj numeru wśród NIE-arrived
            Object.keys(data.board).forEach(rk => {
                if (cardIdx !== -1) return;
                const row = data.board[rk];
                if (Array.isArray(row)) {
                    row.forEach((num, i) => {
                        if (cardIdx !== -1) return;
                        if (String(num) === String(lp) && !usedSlotsInSequence.has(`${rk}_${i}`) && !window.arrivedBoardCards.has(`${rk}_${i}`)) {
                            rowKey = rk;
                            cardIdx = i;
                            usedSlotsInSequence.add(`${rk}_${i}`);
                        }
                    });
                }
            });
        }

        // Przed liczeniem celu: ustaw finalny stan planszy i zrenderuj, żeby placeholdery
        // były już rozsunięte (ukryte). Pomijamy, gdy trwa animacja zniszczenia (pożoga) –
        // wtedy boardState celowo trzyma stare rzędy do czasu jej zakończenia.
        const hasPendingDestroyed = window.lastDestroyedCardsDOM && window.lastDestroyedCardsDOM.length > 0;
        if (rowKey && cardIdx >= 0 && !hasPendingDestroyed) {
            boardState = data.board;
            renderAll(currentNick);
        }

        const to4K = resolveBoardTarget4K(rowKey, cardIdx, isMe, data, lpc);

        if (data.isFromGraveyard) {
            await new Promise(resolve => {
                const from4K = data.isOpponentGraveyard ? { x: 3110, y: 168 } : { x: 3110, y: 1682 };
                const el = createAnimationCardElement(lpc, 180, 239);
                animateElement(el, from4K, to4K, 180, 239, async () => {
                    if (data.decoyDetails) {
                        const d = data.decoyDetails;
                        window.activeDecoySequences.delete(`${d.row}_${d.index}`);
                    }

                    markArrivedInState(lp, data.lastPlayedBy, data.board, `${rowKey}_${cardIdx}`);
                    const slotEl = document.getElementById(`slot-placeholder-${rowKey}_${cardIdx}`);

                    await playLandFxAndSound(slotEl, lpc, data, true);

                    if (data.decoyDetails) {
                        if (window.playSound) window.playSound('manekinSound');
                        await runDecoyFlyBack(data.decoyDetails, to4K);
                    }
                    resolve();
                }, 180, 239);

                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;
                    el.style.left = `${to4K.x * scale + bL}px`;
                    el.style.top = `${to4K.y * scale + bT}px`;
                    el.style.width = `${180 * scale}px`;
                    el.style.height = `${239 * scale}px`;
                }));
            });
        } else if (!isMe) {
            await new Promise(resolve => {
                const preview4K = { x: 3120, y: 1080 - 992 / 2 };
                const start4K = { x: 1920, y: -300 };

                const flyEl = createAnimationCardElement(lpc, 523, 992, true, true);
                animateElement(flyEl, start4K, preview4K, 523, 992, () => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;

                    const hdEl = createAnimationCardElement(lpc, 523, 992, true, true);
                    hdEl.style.position = 'fixed';
                    hdEl.style.zIndex = '5000';
                    hdEl.style.width = `${523 * scale}px`;
                    hdEl.style.height = `${992 * scale}px`;
                    hdEl.style.left = `${3120 * scale + bL}px`;
                    hdEl.style.top = `${(1080 - 992 / 2) * scale + bT}px`;
                    document.body.appendChild(hdEl);
                    const infoClone = showOpponentPlayInfo(lpc, scale, bL, bT);

                    setTimeout(async () => {
                        if (hdEl.parentNode) hdEl.parentNode.removeChild(hdEl);
                        if (infoClone && infoClone.parentNode) infoClone.parentNode.removeChild(infoClone);

                        const zipFrom = { ...preview4K };

                        if ((lpc.moc === 'porz' && typeof lpc.punkty !== 'number') || lpc.moc === 'iporz') {
                            const finalSound = getBaseSound(lpc, data);
                            if (window.playSound) window.playSound(finalSound);

                            if (window.lastDestroyedCardsDOM && window.lastDestroyedCardsDOM.length > 0) {
                                await Promise.all(window.lastDestroyedCardsDOM.map(async item => {
                                    const el = (item.elementId ? document.getElementById(item.elementId) : null) || item.el;
                                    if (el) {
                                        await runPorzogaOnCardElement(el, item.card, item.side === 'p1');
                                    }
                                }));
                                window.lastDestroyedCardsDOM = [];
                                boardState = data.board;
                                renderAll(currentNick);
                            }
                        }
                        // Cel liczymy świeżo – layout rzędu mógł się zmienić w trakcie podglądu
                        const freshTo = resolveBoardTarget4K(rowKey, cardIdx, isMe, data, lpc);
                        executeZip(freshTo, lpc, data, rowKey, cardIdx, resolve, zipFrom);
                    }, 2000);
                }, 523, 992);

                flyEl.style.transformOrigin = 'top left';
                flyEl.style.transform = `scale(${180 / 523}, ${240 / 992})`;
                flyEl.style.transition += `, transform ${flyEl._duration}s ease-in-out`;

                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;
                    flyEl.style.left = `${preview4K.x * scale + bL}px`;
                    flyEl.style.top = `${preview4K.y * scale + bT}px`;
                    flyEl.style.transform = `scale(1, 1)`;
                }));
            });
        } else {
            // Gracz: start z realnej pozycji powiększenia
            await new Promise(async resolve => {
                const proposedPreview = document.getElementById('proposed-card-preview');
                let zipFrom = { x: 3120, y: 1080 - 992 / 2 };
                if (proposedPreview && proposedPreview.offsetParent !== null && proposedPreview.style.display !== 'none') {
                    zipFrom = getElement4KPos(proposedPreview);
                }

                if ((lpc.moc === 'porz' && typeof lpc.punkty !== 'number') || lpc.moc === 'iporz') {
                    const finalSound = getBaseSound(lpc, data);
                    if (window.playSound) window.playSound(finalSound);

                    if (window.lastDestroyedCardsDOM && window.lastDestroyedCardsDOM.length > 0) {
                        await Promise.all(window.lastDestroyedCardsDOM.map(async item => {
                            const el = (item.elementId ? document.getElementById(item.elementId) : null) || item.el;
                            if (el) {
                                await runPorzogaOnCardElement(el, item.card, item.side === 'p1');
                            }
                        }));
                        window.lastDestroyedCardsDOM = [];
                        boardState = data.board;
                        renderAll(currentNick);
                    }
                    if (proposedPreview) proposedPreview.style.display = 'none';
                    // po renderze odśwież cel (slot mógł się pojawić)
                    const freshTo = resolveBoardTarget4K(rowKey, cardIdx, isMe, data, lpc);
                    executeZip(freshTo, lpc, data, rowKey, cardIdx, resolve, zipFrom);
                } else {
                    if (proposedPreview) proposedPreview.style.display = 'none';
                    const freshTo = resolveBoardTarget4K(rowKey, cardIdx, isMe, data, lpc);
                    executeZip(freshTo, lpc, data, rowKey, cardIdx, resolve, zipFrom);
                }
            });
        }
    }

    // 2. KARTY WEZWANE
    if (data.musteredDetails && data.musteredDetails.length > 0) {
        if (window.playSound) window.playSound('wezwanieSound');

        // Wszystkie placeholdery (ukryte) mają już stać na finalnych X (po sortowaniu),
        // dzięki temu 3–4 karty lecą na RÓŻNE sloty w tym samym rzędzie.
        boardState = data.board;
        renderAll(currentNick);

        const musterList = data.musteredDetails || [];
        const musterAnimations = musterList.map((m) => {
            return new Promise(resolveMuster => {
                const cardObj = cards.find(c => String(c.numer) === String(m.numer));
                if (!cardObj) return resolveMuster();

                let rowKey = m.row || '';
                let cardIdx = (m.index !== undefined && m.index >= 0) ? m.index : -1;

                if (cardIdx === -1 || !rowKey) {
                    // stary fallback szukania
                    cardIdx = -1;
                    Object.keys(data.board).forEach(rk => {
                        if (cardIdx !== -1) return;
                        const row = data.board[rk];
                        if (Array.isArray(row)) {
                            row.forEach((num, i) => {
                                if (cardIdx !== -1) return;
                                const key = `${rk}_${i}`;
                                if (String(num) === String(m.numer) && !usedSlotsInSequence.has(key) && !window.arrivedBoardCards.has(key)) {
                                    rowKey = rk;
                                    cardIdx = i;
                                    usedSlotsInSequence.add(key);
                                }
                            });
                        }
                    });
                } else {
                    usedSlotsInSequence.add(`${rowKey}_${cardIdx}`);
                }

                // Placeholder w DOM (już rozsunięty) albo awaryjnie policzony z layoutu
                const to4K = resolveBoardTarget4K(rowKey, cardIdx, isMe, data, cardObj);

                let from4K = { x: 2090, y: isMe ? 1811 : -240 };
                if (m.source === 'deck') {
                    from4K = isMe ? { x: 3459, y: 1656 } : { x: 3459, y: 132 };
                } else if (m.source === 'graveyard') {
                    from4K = isMe ? { x: 3110, y: 1682 } : { x: 3110, y: 168 };
                } else if (m.source === 'hand') {
                    const handSlot = isMe ? document.getElementById(`hand-card-${m.numer}`) : null;
                    if (handSlot) {
                        from4K = getElement4KPos(handSlot);
                    } else {
                        from4K = isMe ? { x: 2090, y: 1811 } : { x: 1920, y: -300 };
                    }
                }

                const el = createAnimationCardElement(cardObj, 180, 239);
                animateElement(el, from4K, to4K, 180, 239, () => {
                    // Po dolocie: zamień ukryty placeholder na prawdziwą kartę (konkretny slot po sortcie)
                    if (rowKey && cardIdx >= 0) {
                        markArrivedInState(m.numer, data.lastPlayedBy, data.board, `${rowKey}_${cardIdx}`);
                    } else {
                        markArrivedInState(m.numer, data.lastPlayedBy, data.board);
                    }
                    const surfaceSound = getBaseSound(cardObj, data);
                    if (window.playSound) window.playSound(surfaceSound);
                    resolveMuster();
                });

                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;
                    el.style.left = `${to4K.x * scale + bL}px`;
                    el.style.top = `${to4K.y * scale + bT}px`;
                }));
            });
        });

        await Promise.all(musterAnimations);

        const musteredEls = [];
        musterList.forEach(m => {
            // Preferuj dokładny slot z serwera
            if (m.row && m.index !== undefined && m.index >= 0) {
                const exact = document.getElementById(`slot-placeholder-${m.row}_${m.index}`);
                if (exact && !musteredEls.includes(exact)) {
                    musteredEls.push(exact);
                    return;
                }
            }
            Object.keys(data.board).forEach(rk => {
                const row = data.board[rk];
                if (Array.isArray(row)) {
                    row.forEach((num, idx) => {
                        if (String(num) === String(m.numer)) {
                            const el = document.getElementById(`slot-placeholder-${rk}_${idx}`);
                            if (el && !musteredEls.includes(el)) {
                                musteredEls.push(el);
                            }
                        }
                    });
                }
            });
        });
        if (musteredEls.length > 0) {
            await playWezwanieOnCards(musteredEls);
        }
    }

    // 3. Więź
    if (window.pendingBondGroups && window.pendingBondGroups.size > 0 && window.playSound) {
        await new Promise(r => setTimeout(r, 800));
        window.playSound('wiezSound');
        window.pendingBondGroups.clear();
        renderAll(currentNick);
        await new Promise(r => setTimeout(r, 1500));
    } else if (window.pendingBondGroups) {
        window.pendingBondGroups.clear();
    }
};

const executeZip = (to4K, lpc, data, rowKey, cardIdx, resolve, from4K = null) => {
    const zipEl = createAnimationCardElement(lpc, 180, 239);
    // Start z podglądu / HD – nie ze sztywnego „prawie środka”
    const zipStart4K = from4K || { x: 3120, y: 1080 - 992 / 2 };

    animateElement(zipEl, zipStart4K, to4K, 180, 239, async () => {
        if (data.decoyDetails) {
            const d = data.decoyDetails;
            window.activeDecoySequences.delete(`${d.row}_${d.index}`);
        }

        const isMe = data.lastPlayedBy === (isPlayer1Local ? 'p1' : 'p2');
        const isWeather = lpc.typ === 'pogoda' || ['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(lpc.moc);

        if (isWeather) {
            const isDuplicateWeather = lpc.moc !== 'niebo' && window.oldWeatherList && window.oldWeatherList.some(wStr => {
                const wNum = wStr.split('-')[1];
                const existingCard = cards.find(c => String(c.numer) === String(wNum));
                return existingCard && existingCard.moc === lpc.moc;
            });

            if (lpc.moc === 'niebo') {
                window.arrivedWeatherCards.clear();
            }
            window.animatingWeatherCards.clear();

            const removedWeatherCards = [];
            if (window.oldWeatherCards && window.oldWeatherCards.length > 0) {
                window.oldWeatherCards.forEach(item => {
                    const stillActive = boardState.weather && boardState.weather.includes(item.wstr);
                    if (!stillActive) removedWeatherCards.push(item);
                });
            }

            let myGyCount = 0;
            let oppGyCount = 0;
            if (lpc.moc === 'niebo' || isDuplicateWeather || data.weatherToGraveyard) {
                if (isMe) myGyCount++; else oppGyCount++;
            }
            removedWeatherCards.forEach(item => {
                const isInMyGy = playerGraveyard.some(c => String(c.numer) === String(item.card.numer));
                if (isInMyGy) myGyCount++; else oppGyCount++;
            });

            window.playerGraveyardAnimatingCount = myGyCount;
            window.opponentGraveyardAnimatingCount = oppGyCount;

            if (removedWeatherCards.length > 0) {
                removedWeatherCards.forEach((item) => {
                    const isInMyGy = playerGraveyard.some(c => String(c.numer) === String(item.card.numer));
                    const graveyard4K = isInMyGy ? { x: 3110, y: 1682 } : { x: 3110, y: 168 };

                    const del = createAnimationCardElement(item.card, 180, 239);
                    animateElement(del, item.currentPos4K, graveyard4K, 180, 239, () => {
                        if (graveyard4K.y > 1000) {
                            window.playerGraveyardAnimatingCount = Math.max(0, window.playerGraveyardAnimatingCount - 1);
                        } else {
                            window.opponentGraveyardAnimatingCount = Math.max(0, window.opponentGraveyardAnimatingCount - 1);
                        }
                        renderAll(currentNick);
                    });

                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                        const bL = (window.innerWidth - 3840 * scale) / 2;
                        const bT = (window.innerHeight - 2160 * scale) / 2;
                        del.style.left = `${graveyard4K.x * scale + bL}px`;
                        del.style.top = `${graveyard4K.y * scale + bT}px`;
                    }));
                });
            }
            window.oldWeatherCards = [];

            if (lpc.moc === 'niebo' || isDuplicateWeather || data.weatherToGraveyard) {
                const activeGraveyard4K = isMe ? { x: 3110, y: 1682 } : { x: 3110, y: 168 };
                const clearSkyEl = createAnimationCardElement(lpc, 180, 239);
                animateElement(clearSkyEl, to4K, activeGraveyard4K, 180, 239, () => {
                    if (activeGraveyard4K.y > 1000) {
                        window.playerGraveyardAnimatingCount = Math.max(0, window.playerGraveyardAnimatingCount - 1);
                    } else {
                        window.opponentGraveyardAnimatingCount = Math.max(0, window.opponentGraveyardAnimatingCount - 1);
                    }
                    if (lpc.moc === 'niebo' && window.playSound) window.playSound('czystenieboSound');
                    renderAll(currentNick);
                });
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;
                    clearSkyEl.style.left = `${activeGraveyard4K.x * scale + bL}px`;
                    clearSkyEl.style.top = `${activeGraveyard4K.y * scale + bT}px`;
                }));
           } else {
                   if (lpc.moc === 'mroz' && !isDuplicateWeather) {
                       if (window.playSound) window.playSound('mrozSound');
                       playFrostFx();
                   }
                   if (lpc.moc === 'mgla' && !isDuplicateWeather) {
                       if (window.playSound) window.playSound('mglaSound');
                       playFogFx();
                   }
                   if (lpc.moc === 'deszcz' && !isDuplicateWeather) {
                       if (window.playSound) window.playSound('deszczSound');
                       playRainFx();
                   }
                   if (lpc.moc === 'sztorm' && !isDuplicateWeather) {
                       if (window.playSound) window.playSound('sztormSound'); // tylko dźwięk sztormu
                       playFogFx();
                       playRainFx();
                       playStormFx();
                   }
                   const weatherList = boardState.weather || [];
                   const newWeatherStr = weatherList[weatherList.length - 1];
                   if (newWeatherStr) {
                       window.arrivedWeatherCards.add(newWeatherStr);
                   }
               }

            renderAll(currentNick);
        } else {
            markArrivedInState(data.lastPlayedCard, data.lastPlayedBy, data.board, `${rowKey}_${cardIdx}`);
            const slotEl = document.getElementById(`slot-placeholder-${rowKey}_${cardIdx}`);
            await playLandFxAndSound(slotEl, lpc, data, true);

            // Jeśli to jednostka z pożogą (np. Pirat 510), odpalamy pożogę po wylądowaniu
            if (lpc.moc === 'porz' && typeof lpc.punkty === 'number') {
                const finalSound = getBaseSound(lpc, data);
                if (window.playSound) window.playSound(finalSound);

                const allToDestroy = [...(window.lastDestroyedCardsDOM || [])];
                if (data.scorchDestroyed && data.scorchDestroyed.includes(String(lpc.numer))) {
                    allToDestroy.push({
                        card: lpc,
                        el: slotEl,
                        side: data.lastPlayedBy
                    });
                }
                if (allToDestroy.length > 0) {
                    await Promise.all(allToDestroy.map(async item => {
                        const el = (item.elementId ? document.getElementById(item.elementId) : null) || item.el;
                        if (el) {
                            await runPorzogaOnCardElement(el, item.card, item.side === 'p1');
                        }
                    }));
                    window.lastDestroyedCardsDOM = [];
                    boardState = data.board;
                    renderAll(currentNick);
                }
            }
        }

        if (data.decoyDetails) {
            if (window.playSound) window.playSound('manekinSound');
            await runDecoyFlyBack(data.decoyDetails, to4K);
        }

        resolve();
    }, 180, 239);

    requestAnimationFrame(() => requestAnimationFrame(() => {
        const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
        const bL = (window.innerWidth - 3840 * scale) / 2;
        const bT = (window.innerHeight - 2160 * scale) / 2;
        zipEl.style.left = `${to4K.x * scale + bL}px`;
        zipEl.style.top = `${to4K.y * scale + bT}px`;
        zipEl.style.width = `${180 * scale}px`;
        zipEl.style.height = `${239 * scale}px`;
    }));
};

let playerHand = [];
let drawPile = [];
let playerGraveyard = [];
let opponentGraveyard = []; // Now full array
let opponentHandCount = 10;
let opponentDeckCount = 12;
let isMulliganActive = false;
// Tablica wyników rund: [{myScore, oppScore, result}] (max 3 rundy)
let roundScoresHistory = [];
let isProcessingMove = false; // Flag to prevent rapid clicks / double playing
let swapsCount = 0;
let currentMulliganOptions = null;
let playerLives = 2;
let opponentLives = 2;
let playerPassed = false;
let opponentPassed = false;
let playerLeaderObj = null;
let opponentLeaderObj = null;
let playerLeaderUsed = false;
let opponentLeaderUsed = false;
let playerLeaderBlocked = false;
let opponentLeaderBlocked = false;
let currentTurn = null;
let isMedicPending = false;
let selectedHandIndex = -1;
let currentNick = '';
let isPlayer1Local = false;
let gameCodeLocal = '';
let boardState = {
    p1R1: [], p1R2: [], p1R3: [],
    p2R1: [], p2R2: [], p2R3: [],
    p1S1: null, p1S2: null, p1S3: null, // Horn slots
    p2S1: null, p2S2: null, p2S3: null
};

// Cache walidacji lidera — obliczane raz po każdej zmianie stanu, nie przy każdym renderze
function updateLeaderCache() {
    if (!playerLeaderObj || playerLeaderUsed || playerLeaderBlocked) {
        window.cachedLeaderCanUse = false;
        return;
    }
    try {
        const localState = {
            p1Leader: isPlayer1Local ? (playerLeaderObj ? playerLeaderObj.numer : null) : (opponentLeaderObj ? opponentLeaderObj.numer : null),
            p2Leader: isPlayer1Local ? (opponentLeaderObj ? opponentLeaderObj.numer : null) : (playerLeaderObj ? playerLeaderObj.numer : null),
            p1LeaderUsed: isPlayer1Local ? playerLeaderUsed : opponentLeaderUsed,
            p2LeaderUsed: isPlayer1Local ? opponentLeaderUsed : playerLeaderUsed,
            p1LeaderBlocked: isPlayer1Local ? playerLeaderBlocked : opponentLeaderBlocked,
            p2LeaderBlocked: isPlayer1Local ? opponentLeaderBlocked : playerLeaderBlocked,
            p1Deck: isPlayer1Local ? drawPile.map(c => c.numer) : [],
            p2Deck: isPlayer1Local ? [] : drawPile.map(c => c.numer),
            p1Hand: isPlayer1Local ? playerHand.map(c => c.numer) : [],
            p2Hand: isPlayer1Local ? [] : playerHand.map(c => c.numer),
            oppHandCount: opponentHandCount,
            p1Graveyard: isPlayer1Local ? playerGraveyard.map(c => c.numer) : opponentGraveyard.map(c => c.numer),
            p2Graveyard: isPlayer1Local ? opponentGraveyard.map(c => c.numer) : playerGraveyard.map(c => c.numer),
            board: boardState
        };
        window.cachedLeaderCanUse = isLeaderUsable(playerLeaderObj.numer, localState, isPlayer1Local);
    } catch (e) {
        console.error('[BOARD] updateLeaderCache error:', e);
        window.cachedLeaderCanUse = false;
    }
}

function tryAutoPass() {
    if (!window.socket || !gameCodeLocal) return;
    if (playerPassed || isProcessingMove || isMulliganActive) return;
    if (currentTurn !== window.socket.id) return;
    if (!window.gameStarted || !window.mulliganFinished) return;
    if (isMedicPending || (typeof window.isPowiekOpen !== 'undefined' && window.isPowiekOpen)) return;

    const handEmpty = !playerHand || playerHand.length === 0;
    // Gracz ma jeszcze do zagrania kartę dowódcy tylko jeśli dowódca może być realnie w tym momencie użyty
    const hasLeaderToPlay = !!(playerLeaderObj && !playerLeaderUsed && !playerLeaderBlocked && window.cachedLeaderCanUse === true);

    if (handEmpty && !hasLeaderToPlay) {
        console.log('[BOARD] Auto-pass: pusta ręka + brak możliwości ruchu');
        isProcessingMove = true;
        window.socket.emit('pass-turn', {
            gameCode: gameCodeLocal,
            isPlayer1: isPlayer1Local
        });
    }
}

const factionInfo = {
    "1": { name: t('selection.factions.1.name'), logo: "tpolnoc.webp", reverse: "polnoc_rewers.webp" },
    "2": { name: t('selection.factions.2.name'), logo: "tnilfgaard.webp", reverse: "nilftgard_rewers.webp" },
    "3": { name: t('selection.factions.3.name'), logo: "tscoiatael.webp", reverse: "scoia'tel_rewers.webp" },
    "4": { name: t('selection.factions.4.name'), logo: "tpotwory.webp", reverse: "potwory_rewers.webp" },
    "5": { name: t('selection.factions.5.name'), logo: "tskellige.webp", reverse: "skelige_rewers.webp" }
};
// Konfiguracja fizycznych współrzędnych rzędów na planszy 4K (3840x2160)
const rowCoords = {
    opp3: { x: 1412, y: 29, w: 1609, h: 239 },
    opp2: { x: 1412, y: 294, w: 1609, h: 239 },
    opp1: { x: 1412, y: 565, w: 1609, h: 239 },
    self1: { x: 1412, y: 863, w: 1609, h: 239 },
    self2: { x: 1412, y: 1129, w: 1609, h: 239 },
    self3: { x: 1412, y: 1407, w: 1609, h: 239 }
};

window.leaderAnimated = false;
window.opponentLeaderAnimated = false;
window.cardsAnimated = false;
window.arrivedCards = new Set();
window.arrivedBoardCards = new Set(); // Klucze w formacie: "p1R1_0", "p1R1_1" etc.
window.arrivedWeatherCards = new Set();
window.animatingWeatherCards = new Set();
window.oldWeatherList = [];
window.playerGraveyardAnimatingCount = 0;
window.opponentGraveyardAnimatingCount = 0;
window.proposedCard = null; // Karta wybrana do potwierdzenia propozycji zagrania
window.proposedTargetRow = null;
window.pendingBondGroups = new Set();
window.bondPreviousCounts = {};
window.bondPreviousArrivedCards = new Set();
window.activeDecoySequences = new Map(); // Klucz: "rowKey_index", Wartość: numer_zabieranej_karty

function sortHand() {
    playerHand.sort((a, b) => {
        const isSpecialA = (typeof a.punkty !== 'number' || a.typ === 'specjalna');
        const isSpecialB = (typeof b.punkty !== 'number' || b.typ === 'specjalna');

        if (isSpecialA && !isSpecialB) return -1;
        if (!isSpecialA && isSpecialB) return 1;

        if (isSpecialA && isSpecialB) {
            // Obie specjalne - kolejność z cards.js
            const idxA = cards.findIndex(c => c.numer === a.numer);
            const idxB = cards.findIndex(c => c.numer === b.numer);
            return idxA - idxB;
        }

        // Obie jednostki - sortuj po punktach rosnąco
        if (a.punkty !== b.punkty) {
            return a.punkty - b.punkty;
        }

        // Tyle samo punktów - fallback do cards.js
        const idxA = cards.findIndex(c => c.numer === a.numer);
        const idxB = cards.findIndex(c => c.numer === b.numer);
        return idxA - idxB;
    });
}

let mulliganTimerInterval = null;

function stopMulliganTimer() {
    if (mulliganTimerInterval) {
        clearInterval(mulliganTimerInterval);
        mulliganTimerInterval = null;
    }
    window.mulliganTimerSeconds = null;
    const timerUI = document.getElementById('powiek-timer');
    if (timerUI) timerUI.style.display = 'none';
}

function startMulliganCountdown(seconds) {
    window.mulliganTimerSeconds = seconds;
    const updateUI = () => {
        const timerUI = document.getElementById('powiek-timer');
        if (timerUI) {
            timerUI.textContent = t('game.mulligan.automaticEnd', { seconds: window.mulliganTimerSeconds });
            timerUI.style.display = 'block';
        }
    };
    updateUI();

    if (!mulliganTimerInterval) {
        mulliganTimerInterval = setInterval(() => {
            if (window.mulliganTimerSeconds === null || window.mulliganTimerSeconds === undefined) {
                stopMulliganTimer();
                return;
            }
            if (window.mulliganTimerSeconds > 0) {
                window.mulliganTimerSeconds--;
                updateUI();
            }
            if (window.mulliganTimerSeconds <= 0) {
                stopMulliganTimer();
            }
        }, 1000);
    }
}

export function initGameBoard(socket, gameCode, isPlayer1, nick) {
    isProcessingMove = false;

    // Guard: zapobiegaj wielokrotnemu rejestrowaniu listenerów
    if (window._gameBoardInitialized) {
        console.warn('[BOARD] initGameBoard already called, requesting state only.');
        // Still refresh role/code in case of rejoin into a different lobby
        isPlayer1Local = isPlayer1;
        gameCodeLocal = gameCode;
        window.gameCodeLocal = gameCode;
        window.isPlayer1Local = isPlayer1;
        window.socket = socket;
        socket.emit('get-game-state', { gameCode, isPlayer1 });
        return;
    }
    window._gameBoardInitialized = true;

    window.socket = socket;
    isPlayer1Local = isPlayer1;
    gameCodeLocal = gameCode;
    window.gameCodeLocal = gameCode;
    window.isPlayer1Local = isPlayer1;
    window.playerAvatar = window.playerAvatar || null;
    window.opponentAvatar = window.opponentAvatar || null;

    if (window.gwentAccountReady && typeof window.gwentAccountReady.then === 'function') {
        window.gwentAccountReady.then(accountState => {
            if (accountState && accountState.user && !accountState.user.hideAvatar && accountState.user.avatar && !window.playerAvatar) {
                window.playerAvatar = accountState.user.avatar;
                const gameScreenEl = document.getElementById('gameScreen');
                if (gameScreenEl && gameScreenEl.style.display === 'block') renderAvatars();
            }
        });
    }

    socket.on('opponent-status', (data) => {
        if (!data) return;
        if (gameCodeLocal === 'TEST') return;
        const hasAvatars = Object.prototype.hasOwnProperty.call(data, 'player1Avatar') ||
            Object.prototype.hasOwnProperty.call(data, 'player2Avatar');
        if (!hasAvatars) return;
        window.playerAvatar = isPlayer1Local ? (data.player1Avatar || null) : (data.player2Avatar || null);
        window.opponentAvatar = isPlayer1Local ? (data.player2Avatar || null) : (data.player1Avatar || null);
        const gameScreenEl = document.getElementById('gameScreen');
        if (gameScreenEl && gameScreenEl.style.display === 'block') renderAvatars();
    });

    socket.emit('get-game-state', { gameCode, isPlayer1 });

    socket.on('init-game-state', (data) => {
        if (data.hand) {
            const mapToObjects = (numerArray) => (numerArray || []).map(num => {
                const c = cards.find(card => card.numer === String(num));
                return c ? { ...c, _id: Math.random() } : null;
            }).filter(Boolean);

            playerHand = mapToObjects(data.hand);
            drawPile = mapToObjects(data.deck);
            playerGraveyard = mapToObjects(data.graveyard);
            opponentGraveyard = mapToObjects(data.opponentGraveyard || []);

            // Since it's init, all cards in hand are "arrived"
            playerHand.forEach(c => window.arrivedCards.add(c));
            window.cardsAnimated = true;

            // Sync weather cards
            if (!window.arrivedWeatherCards) window.arrivedWeatherCards = new Set();
            window.arrivedWeatherCards.clear();
            if (data.board && data.board.weather) {
                data.board.weather.forEach(w => window.arrivedWeatherCards.add(w));
            }

            if (data.leader) playerLeaderObj = krole.find(k => k.numer === data.leader);
            if (data.opponentLeader) opponentLeaderObj = krole.find(k => k.numer === data.opponentLeader);

            if (data.opponentHandCount !== undefined && data.opponentHandCount > 0) {
                opponentHandCount = data.opponentHandCount;
            } else if (data.status === 'playing' && (!data.board || Object.values(data.board).every(r => !r || r.length === 0))) {
                const oppHasExtra = opponentLeaderObj && String(opponentLeaderObj.numer) === '3002';
                opponentHandCount = oppHasExtra ? 11 : 10;
            } else if (data.opponentHandCount !== undefined) {
                opponentHandCount = data.opponentHandCount;
            }

            opponentDeckCount = data.opponentDeckCount;
            window.playerFaction = data.faction || localStorage.getItem('faction') || '1';
            window.opponentFaction = data.opponentFaction;
            swapsCount = data.swapsPerformed || 0;
            if (data.opponentNickname) window.opponentNickname = data.opponentNickname;
            if (data.nickname) { nick = data.nickname; currentNick = nick; }
            if (Object.prototype.hasOwnProperty.call(data, 'avatar')) {
                window.playerAvatar = data.avatar || null;
            }
            if (Object.prototype.hasOwnProperty.call(data, 'opponentAvatar')) {
                window.opponentAvatar = data.opponentAvatar || null;
            }
            if (!window.playerAvatar && gameCodeLocal === 'TEST' && window.gwentAccountState &&
                window.gwentAccountState.user && !window.gwentAccountState.user.hideAvatar) {
                window.playerAvatar = window.gwentAccountState.user.avatar || null;
            }

            playerLeaderUsed = isPlayer1Local ? data.p1LeaderUsed : data.p2LeaderUsed;
            opponentLeaderUsed = isPlayer1Local ? data.p2LeaderUsed : data.p1LeaderUsed;
            playerLeaderBlocked = isPlayer1Local ? data.p1LeaderBlocked : data.p2LeaderBlocked;
            opponentLeaderBlocked = isPlayer1Local ? data.p2LeaderBlocked : data.p1LeaderBlocked;

            playerLives = isPlayer1Local ? (data.p1Lives !== undefined ? data.p1Lives : 2) : (data.p2Lives !== undefined ? data.p2Lives : 2);
            opponentLives = isPlayer1Local ? (data.p2Lives !== undefined ? data.p2Lives : 2) : (data.p1Lives !== undefined ? data.p1Lives : 2);
            playerPassed = isPlayer1Local ? data.p1Passed : data.p2Passed;
            opponentPassed = isPlayer1Local ? data.p2Passed : data.p1Passed;

            if (data.currentTurn) currentTurn = data.currentTurn;
            else currentTurn = null;
            isMedicPending = Boolean(data.medicPending);
            isProcessingMove = false;
            if (data.board) boardState = data.board;

            updateLeaderCache();
            sortHand();
            tryAutoPass();
            console.log(`[BOARD] Game state initialized. Local: ${nick}, Opponent: ${window.opponentNickname}, Status: ${data.status}`);
            // Czy to powrót do TRWAJĄCEJ gry (nie start od zera)?
            const boardHasCards = data.board && (
                (data.board.p1R1 && data.board.p1R1.length) ||
                (data.board.p1R2 && data.board.p1R2.length) ||
                (data.board.p1R3 && data.board.p1R3.length) ||
                (data.board.p2R1 && data.board.p2R1.length) ||
                (data.board.p2R2 && data.board.p2R2.length) ||
                (data.board.p2R3 && data.board.p2R3.length) ||
                (data.board.weather && data.board.weather.length) ||
                data.board.p1S1 || data.board.p1S2 || data.board.p1S3 ||
                data.board.p2S1 || data.board.p2S2 || data.board.p2S3
            );
            const handAlreadyDealt = Array.isArray(data.hand) && data.hand.length > 0;
            const midGame = data.status === 'playing' && (boardHasCards || handAlreadyDealt);

            if (midGame) {
                // --- WZNOWIENIE PARTII (F5 / rejoin) ---
                window.gameStarted = true;
                window.leaderAnimated = true;
                window.opponentLeaderAnimated = true;
                window.cardsAnimated = true;
                window.mulliganFinished = true;

                if (!window.arrivedBoardCards) window.arrivedBoardCards = new Set();
                window.arrivedBoardCards.clear();

                // WAŻNE: klucze typu "p1R1_0", nie sam numer karty
                if (typeof reconcileArrivedCards === 'function') {
                    reconcileArrivedCards(data.board || boardState);
                } else if (data.board) {
                    Object.keys(data.board).forEach((rk) => {
                        const row = data.board[rk];
                        if (Array.isArray(row)) {
                            row.forEach((num, idx) => {
                                window.arrivedBoardCards.add(`${rk}_${idx}`);
                            });
                        }
                    });
                }

                // Pogoda
                if (!window.arrivedWeatherCards) window.arrivedWeatherCards = new Set();
                window.arrivedWeatherCards.clear();
                if (data.board && data.board.weather) {
                    data.board.weather.forEach((w) => window.arrivedWeatherCards.add(w));
                }

                // Ręka – wszystkie karty od razu widoczne
                if (!window.arrivedCards) window.arrivedCards = new Set();
                window.arrivedCards.clear();
                (playerHand || []).forEach((c) => window.arrivedCards.add(c));

                hideScoiaUI();
                if (typeof hidePrzejscie === 'function') hidePrzejscie(true);
                if (window.hidePowiek) window.hidePowiek();

                // Podwójny render – na wszelki wypadek po layoutcie
                renderAll(nick);
                requestAnimationFrame(() => renderAll(nick));

                console.log('[BOARD] Wznowiono – arrivedBoardCards:', [...window.arrivedBoardCards]);
            } else if (!window.gameStarted) {
                if (data.status === 'scoia-decision') {
                    renderAll(nick);
                    handleScoiaDecision(socket, gameCode, data.scoiaDecider);
                } else if (data.status === 'playing') {
                    // Prawdziwy START nowej partii (pusta plansza, pierwsze rozdanie)
                    hideScoiaUI();
                    renderAll(nick);

                    let startBanner = null;
                    const isMyTurn = data.currentTurn === window.socket.id;

                    if (data.startReason === 'random') {
                        startBanner = isMyTurn ? 't01' : 't02';
                    } else if (data.startReason === 'scoia') {
                        startBanner = isMyTurn ? 't03' : 't04';
                    }

                    if (startBanner) {
                        window.gameStarted = true;
                        hidePrzejscie(true);

                        if (playerLeaderObj) {
                            animateLeaderFromDeck(playerLeaderObj, () => {
                                window.leaderAnimated = true;
                                renderAll(currentNick);
                            });
                        }
                        if (opponentLeaderObj) {
                            animateOpponentLeaderFromDeck(opponentLeaderObj, () => {
                                window.opponentLeaderAnimated = true;
                                renderAll(currentNick);
                            });
                        }

                        showPrzejscie(startBanner, {
                            customCzas: 2000,
                            onFinish: () => {
                                socket.emit('request-initial-draw', {
                                    gameCode: gameCodeLocal,
                                    isPlayer1: isPlayer1Local
                                });
                            }
                        });
                    } else {
                        window.gameStarted = true;
                        if (playerLeaderObj) {
                            animateLeaderFromDeck(playerLeaderObj, () => {
                                window.leaderAnimated = true;
                                renderAll(currentNick);
                            });
                        }
                        if (opponentLeaderObj) {
                            animateOpponentLeaderFromDeck(opponentLeaderObj, () => {
                                window.opponentLeaderAnimated = true;
                                renderAll(currentNick);
                            });
                        }
                        socket.emit('request-initial-draw', {
                            gameCode: gameCodeLocal,
                            isPlayer1: isPlayer1Local
                        });
                    }
                }
            } else {
                renderAll(nick);
            }
        }
    });

    socket.on('card-moved-to-graveyard', (data) => {
        const { card, side } = data;
        const cardObj = cards.find(c => c.numer === card.numer);
        if (cardObj) {
            if (side === 'p1') {
                playerGraveyard.push(cardObj);
            } else {
                opponentGraveyard.push(cardObj);
            }
        }
    });

    socket.on('initial-cards-dealt', (data) => {
        const { hand } = data;
        const handObjects = hand.map(num => {
            const c = cards.find(card => card.numer === String(num));
            return c ? { ...c, _id: Math.random() } : null;
        }).filter(Boolean);

        // Aktualizacja lokalnej talii (drawPile) - usuń tylko te wystąpienia które doleciały do ręki
        if (drawPile.length > 0) {
            handObjects.forEach(hCard => {
                const idx = drawPile.findIndex(dCard => dCard.numer === hCard.numer);
                if (idx !== -1) drawPile.splice(idx, 1);
            });
        }

        if (!opponentHandCount || opponentHandCount <= 0) {
            const oppHasExtra = opponentLeaderObj && String(opponentLeaderObj.numer) === '3002';
            opponentHandCount = oppHasExtra ? 11 : 10;
        }

        updateLeaderCache();
        // Natychmiast otwórz mulligan (animacje lecą "pod" nim)
        playerHand = handObjects;
        sortHand();

        const hasHero = handObjects.some(c => c.bohater);
        if (window.playSound) {
            window.playSound(hasHero ? 'ohoooooSound' : 'addcardSound');
        }

        const areaLeft = 1163, areaRight = 3018, areaTop = 1691, cardW = 180;
        const count = playerHand.length;
        const totalAreaWidth = (areaRight - areaLeft);

        let cardStep = cardW + 5;
        if (count * cardStep > totalAreaWidth) {
            cardStep = (totalAreaWidth - cardW) / (count - 1);
        }
        const occupiedWidth = (count - 1) * cardStep + cardW;
        const startX = (totalAreaWidth - occupiedWidth) / 2;

        const sortedTargets = playerHand.map((_, i) => ({
            x: areaLeft + startX + i * cardStep,
            y: areaTop
        }));

        window.arrivedCards.clear();

        // Rozpoczynamy animację kart do ręki (w tle)
        animateDeckToHand(playerHand, sortedTargets, () => {
            window.cardsAnimated = true;
            renderAll(currentNick);
        }, (index) => {
            window.arrivedCards.add(playerHand[index]);
            renderAll(currentNick);
        });

        startMulligan(socket, gameCodeLocal, isPlayer1Local);
    });

    socket.on('start-phase-resolved', () => {
        // Serwer zakończył fazę decyzji i rozdał karty, prosimy o nowy stan
        socket.emit('get-game-state', { gameCode, isPlayer1 });
    });

    socket.on('mulligan-swap-success', (data) => {
        const { newCard, swapsLeft, cardIndex } = data;
        const oldCardObj = playerHand[cardIndex]; // Save old card for animation
        const rawCard = cards.find(c => c.numer === String(newCard));
        const cardObj = rawCard ? { ...rawCard, _id: Math.random() } : null;

        if (cardObj) {
            playerHand[cardIndex] = cardObj;
            console.log(`[BOARD] Swap successful: Index ${cardIndex} -> ${cardObj.nazwa}`);

            if (cardObj.bohater && window.playSound) {
                window.playSound('ohoooooSound');
            }

            // Sync local drawPile - remove the card that just arrived in hand
            const dIdx = drawPile.findIndex(c => String(c.numer) === String(newCard));
            if (dIdx !== -1) drawPile.splice(dIdx, 1);

            renderPowiek();
        }
        swapsCount = 2 - swapsLeft;
        updateMulliganSwaps(swapsCount);

        // Visual background animation
        const areaLeft = 1163, areaRight = 3018, areaTop = 1691, cardW = 180;
        const totalCardsWidth = playerHand.length * cardW;
        const startXInHand = areaLeft + (areaRight - areaLeft - totalCardsWidth) / 2 + cardIndex * cardW;

        // Old card back to deck
        if (oldCardObj) {
            animateCardToDeck(oldCardObj, { x: startXInHand, y: areaTop });
        }

        if (swapsLeft <= 0) {
            // Po 2 wymianie dajemy chwilę (800ms) aby gracz zobaczył nową kartę w oknie
            setTimeout(() => {
                if (window.mulliganFinished) return;
                stopMulliganTimer();
                window.mulliganFinished = true;
                if (window.playSound) {
                    window.playSound('wymiana2Sound');
                }
                if (window.hidePowiek) window.hidePowiek();

                sortHand();

                const newIndex = cardObj ? playerHand.findIndex(c => c === cardObj) : -1;
                if (cardObj) window.arrivedCards.delete(cardObj);
                renderAll(currentNick);

                const wrappers = document.querySelectorAll('.hand-card-img');
                const targetEl = (newIndex !== -1) ? Array.from(wrappers).find(el => parseInt(el.dataset.index) === newIndex) : null;

                const GUI_WIDTH = 3840, GUI_HEIGHT = 2160;
                const scale = Math.min(window.innerWidth / GUI_WIDTH, window.innerHeight / GUI_HEIGHT);
                const boardLeft = (window.innerWidth - GUI_WIDTH * scale) / 2;
                const boardTop = (window.innerHeight - 2160 * scale) / 2;

                let finalTarget = { x: startXInHand, y: areaTop };
                if (targetEl) {
                    const rect = targetEl.getBoundingClientRect();
                    finalTarget = {
                        x: (rect.left - boardLeft) / scale,
                        y: (rect.top - boardTop) / scale
                    };
                }

                if (cardObj) {
                    animateDeckToHand([cardObj], [finalTarget], () => {
                        window.arrivedCards.add(cardObj);
                        socket.emit('end-mulligan', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
                        renderAll(currentNick);
                    });
                } else {
                    socket.emit('end-mulligan', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
                    renderAll(currentNick);
                }
            }, 800);
        } else {
            if (currentMulliganOptions) currentMulliganOptions.isSwapPending = false;
            if (cardObj) {
                window.arrivedCards.delete(cardObj);
                renderAll(currentNick);
                animateDeckToHand([cardObj], [{ x: startXInHand, y: areaTop }], () => {
                    window.arrivedCards.add(cardObj);
                    renderAll(currentNick);
                });
            }
        }
    });

    socket.on('start-mulligan-timer', (data) => {
        const secs = (data && typeof data.timeLeft === 'number') ? data.timeLeft : 15;
        startMulliganCountdown(secs);
    });

    socket.on('wait-for-mulligan', (data) => {
        // Ty skończyłeś, czekasz na przeciwnika
        if (window.mulliganFinished) {
            showPrzejscie('t06', { customOpis: t('game.ready.waitingForOpponent', { time: '{czas}' }), countDown: data.timeLeft });
        }
    });

    socket.on('mulligan-timer-expired', () => {
        stopMulliganTimer();
        if (window.hidePowiek) window.hidePowiek();
        sortHand();
        window.mulliganFinished = true;
        socket.emit('end-mulligan', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
        renderAll(currentNick);
    });

    socket.on('mulligan-finished-all', (data) => {
        stopMulliganTimer();
        if (data) {
            const oppCount = isPlayer1Local ? data.p2HandCount : data.p1HandCount;
            if (oppCount !== undefined) opponentHandCount = oppCount;
        }
        renderAll(currentNick);
        hidePrzejscie(true); // Close t06 instantly
        showPrzejscie('t05', {
            onFinish: () => {
                const isMyTurn = currentTurn === window.socket.id;
                showPrzejscie(isMyTurn ? 't07' : 't08');
            }
        });
    });

    socket.on('turn-info', (data) => {
        const { myTurn } = data;
        currentTurn = myTurn ? window.socket.id : 'opponent_id';
        showPrzejscie(myTurn ? 't07' : 't08');
        renderAll(nick);
    });

    socket.on('opponent-game-update', (data) => {
        if (data.handCount !== undefined) opponentHandCount = data.handCount;
        if (data.deckCount !== undefined) opponentDeckCount = data.deckCount;
        if (data.graveyard) {
            const mapToObjects = (numerArray) => (numerArray || []).map(num => cards.find(c => c.numer === String(num))).filter(Boolean);
            opponentGraveyard = mapToObjects(data.graveyard);
        }
        if (data.faction !== undefined) window.opponentFaction = data.faction;
        renderAll(nick);
    });

    socket.on('leader-select-prompt', (data) => {
        isProcessingMove = false;
        const { type, cards: numers } = data;
        if (type === 'discard_two') {
            let selectedToDiscard = [];
            const handObjs = playerHand;

            window.showPowiek(handObjs, 0, 'game', {
                isMedic: true,
                onSelect: (selectedCard) => {
                    if (selectedToDiscard.includes(selectedCard.numer)) {
                        selectedToDiscard = selectedToDiscard.filter(n => n !== selectedCard.numer);
                    } else {
                        selectedToDiscard.push(selectedCard.numer);
                    }

                    if (selectedToDiscard.length >= 2) {
                        socket.emit('leader-select-choice', {
                            gameCode: gameCodeLocal,
                            isPlayer1: isPlayer1Local,
                            choice: selectedToDiscard
                        });
                        if (window.hidePowiek) window.hidePowiek();
                    } else {
                        alert(t('game.mulligan.chooseMore', { count: 2 - selectedToDiscard.length }));
                    }
                }
            });
        } else {
            const selectObjs = numers.map(num => {
                const c = cards.find(card => card.numer === String(num));
                return c ? { ...c, _id: Math.random() } : null;
            }).filter(Boolean);

            if (selectObjs.length > 0) {
                window.showPowiek(selectObjs, 0, 'game', {
                    isMedic: true,
                    onSelect: (selectedCard) => {
                        socket.emit('leader-select-choice', {
                            gameCode: gameCodeLocal,
                            isPlayer1: isPlayer1Local,
                            choice: selectedCard.numer
                        });
                        if (window.hidePowiek) window.hidePowiek();
                    }
                });
            }
        }
    });

    socket.on('update-deck', (data) => {
        if (data.deck) {
            const mapToObjects = (numerArray) => (numerArray || []).map(num => cards.find(c => c.numer === num)).filter(Boolean);
            drawPile = mapToObjects(data.deck);
            updateLeaderCache();
            renderAll(nick);
        }
    });

    socket.on('board-updated', (data) => {
        console.log("[BOARD] Received board-updated:", data);

        // Zbierz karty do animacji zniszczenia przed nadpisaniem stanu
        const oldCards = collectCardsOnBoardDOM(false).map(i => ({ ...i, side: isPlayer1Local ? 'p1' : 'p2' }))
            .concat(collectCardsOnBoardDOM(true).map(i => ({ ...i, side: isPlayer1Local ? 'p2' : 'p1' })));

        // NEW: Collect old weather cards
        window.oldWeatherCards = collectWeatherCardsDOM();
        window.oldWeatherList = [...(boardState.weather || [])];

        const prevTurn = currentTurn;
        const savedPrevBoard = boardState;
        currentTurn = data.currentTurn;
        // Cache musi być odświeżony po zmianie tury (lider dostępny tylko w swojej turze)
        updateLeaderCache();

        // Znajdź usunięte karty (np. przez pożogę)
        const newBoardCounts = {};
        ['p1R1', 'p1R2', 'p1R3', 'p2R1', 'p2R2', 'p2R3'].forEach(r => {
            (data.board[r] || []).forEach(n => {
                newBoardCounts[n] = (newBoardCounts[n] || 0) + 1;
            });
        });
        window.lastDestroyedCardsDOM = [];
        oldCards.forEach(item => {
            if (newBoardCounts[item.card.numer] > 0) {
                newBoardCounts[item.card.numer]--;
            } else {
                const isTransformed = data.berserkTransformed && data.berserkTransformed.some(t => String(t.from) === String(item.card.numer) && t.row === item.row);
                if (!isTransformed && (!data.decoyDetails || String(data.decoyDetails.replacedNumer) !== String(item.card.numer))) {
                    window.lastDestroyedCardsDOM.push(item);
                }
            }
        });

        if (window.lastDestroyedCardsDOM.length > 0 || (data.scorchDestroyed && data.scorchDestroyed.includes(String(data.lastPlayedCard)))) {
            boardState = {
                ...data.board,
                p1R1: [...(savedPrevBoard.p1R1 || [])],
                p1R2: [...(savedPrevBoard.p1R2 || [])],
                p1R3: [...(savedPrevBoard.p1R3 || [])],
                p2R1: [...(savedPrevBoard.p2R1 || [])],
                p2R2: [...(savedPrevBoard.p2R2 || [])],
                p2R3: [...(savedPrevBoard.p2R3 || [])]
            };
            // Jeśli zagrana jednostka z pożogą spaliła samą siebie, tymczasowo wstawiamy ją do rzędu na planszy,
            // aby slot w DOM fizycznie istniał i karta mogła do niego dolecieć przed spaleniem
            if (data.targetSlot && data.targetSlot.row && data.targetSlot.index >= 0 && data.scorchDestroyed && data.scorchDestroyed.includes(String(data.lastPlayedCard))) {
                const rCards = boardState[data.targetSlot.row] ? [...boardState[data.targetSlot.row]] : [];
                rCards.splice(data.targetSlot.index, 0, String(data.lastPlayedCard));
                boardState[data.targetSlot.row] = rCards;
            }
        } else {
            boardState = data.board;
        }

        // --- SYNCHRONIZACJA WIDOCZNOŚCI ---
        // Wyłączamy z natychmiastowej widoczności tylko te karty, które właśnie "lądują" (animacja).
        // Serwer sortuje rzędy po bazowych punktach, więc indeksy slotów po wstawieniu karty
        // się przesuwają – dokładne sloty "lądujących" kart bierzemy z targetSlot / musteredDetails.
        const freshSlotKeys = [];
        if (data.targetSlot && data.targetSlot.row != null && data.targetSlot.index >= 0) {
            freshSlotKeys.push(`${data.targetSlot.row}_${data.targetSlot.index}`);
        }
        if (data.musteredDetails) {
            data.musteredDetails.forEach(m => {
                if (m.row && m.index !== undefined && m.index >= 0) {
                    freshSlotKeys.push(`${m.row}_${m.index}`);
                }
            });
        }

        const excludeList = [];
        if (data.lastPlayedCard) excludeList.push(String(data.lastPlayedCard));
        if (data.musteredDetails) {
            data.musteredDetails.forEach(m => excludeList.push(String(m.numer)));
        }

        if (freshSlotKeys.length > 0) {
            // Dokładne sloty znane: oznacz wszystko jako "dotarło", poza slotami lądujących kart.
            // (stare klucze po indeksach mogły się przesunąć przez sortowanie)
            reconcileArrivedCards(data.board, []);
            freshSlotKeys.forEach(k => window.arrivedBoardCards.delete(k));
        } else {
            reconcileArrivedCards(data.board, excludeList);
        }

        // NEW: Reconcile weather cards
        const weatherList = data.board.weather || [];
        const newWeatherStr = (weatherList.length > 0) ? weatherList[weatherList.length - 1] : null;
        const lpc = cards.find(c => String(c.numer) === String(data.lastPlayedCard));
        const isWeatherLPC = lpc && (lpc.typ === 'pogoda' || ["mroz", "mgla", "deszcz", "sztorm", "niebo"].includes(lpc.moc));

        if (isWeatherLPC) {
            window.animatingWeatherCards.clear();
            const nextWeather = data.board.weather || [];
            window.oldWeatherList.forEach(wStr => {
                if (!nextWeather.includes(wStr)) {
                    window.animatingWeatherCards.add(wStr);
                }
            });

            if (lpc.moc === 'niebo') {
                // Clear sky: do not clear arrived cards immediately so they stay rendered during dollot
            } else {
                reconcileArrivedWeatherCards(weatherList, newWeatherStr);
            }
        } else {
            reconcileArrivedWeatherCards(weatherList, null);
        }
        // ---------------------------------

        const newOppHandCount = isPlayer1Local ? data.p2HandCount : data.p1HandCount;

        // Sync local hand if provided by server
        const serverHand = isPlayer1Local ? data.p1Hand : data.p2Hand;
        if (serverHand) {
            syncHand(serverHand);
        }

        if (data.lastPlayedCard) {
            if (data.isFromGraveyard) {
                // Serwer jawnie mówi że karta wskrzeszona z cmentarza (medyk)
                const isMe = data.lastPlayedBy === (isPlayer1Local ? 'p1' : 'p2');
                data.isOpponentGraveyard = !isMe; // Karta wskrzeszona ze SWOJEGO cmentarza = nie-opponent
            }
        }

        if (data.p1Graveyard) {
            const mapToObjects = (numerArray) => (numerArray || []).map(num => cards.find(c => c.numer === String(num))).filter(Boolean);
            playerGraveyard = mapToObjects(isPlayer1Local ? data.p1Graveyard : data.p2Graveyard);
            opponentGraveyard = mapToObjects(isPlayer1Local ? data.p2Graveyard : data.p1Graveyard);
        }

        if (data.p1Passed !== undefined || data.p2Passed !== undefined) {
            playerLives = isPlayer1Local ? data.p1Lives : data.p2Lives;
            opponentLives = isPlayer1Local ? data.p2Lives : data.p1Lives;
            playerPassed = isPlayer1Local ? data.p1Passed : data.p2Passed;
            opponentPassed = isPlayer1Local ? data.p2Passed : data.p1Passed;
        }

        if (data.p1LeaderUsed !== undefined || data.p2LeaderUsed !== undefined) {
            playerLeaderUsed = isPlayer1Local ? data.p1LeaderUsed : data.p2LeaderUsed;
            opponentLeaderUsed = isPlayer1Local ? data.p2LeaderUsed : data.p1LeaderUsed;
            playerLeaderBlocked = isPlayer1Local ? data.p1LeaderBlocked : data.p2LeaderBlocked;
            opponentLeaderBlocked = isPlayer1Local ? data.p2LeaderBlocked : data.p1LeaderBlocked;
        }

        if (data.medicPending !== undefined) {
            isMedicPending = data.medicPending;
        }
        updateLeaderCache();

        const performUpdateSequence = async () => {
            try {
                opponentHandCount = newOppHandCount;
                if (data.spyDrawn && data.spyDrawn.length > 0 && data.spyPlayer !== (isPlayer1Local ? 'p1' : 'p2')) {
                    opponentDeckCount -= data.spyDrawn.length;
                }

                if (data.leaderPlayed) {
                    await animateLeaderPlay(data.leaderPlayed);
                    await playLeaderAction(data.leaderPlayed, data);
                }

                // Przygotuj (preload) obrazki dobieranych kart w trakcie poprzedzającej animacji
                if (data.spyDrawn && data.spyDrawn.length > 0) {
                    const mappedDrawn = data.spyDrawn.map(num => cards.find(c => c.numer === String(num))).filter(Boolean);
                    mappedDrawn.forEach(c => {
                        if (c && getCardImage(c)) {
                            const img = new Image();
                            img.src = getCardImage(c);
                        }
                    });
                }

                // NOWA UNIFIKOWANA SEKWENCJA ANIMACJI ZAGRANIA KARTY
                if (data.lastPlayedCard) {
                    await handleCardAnimationSequence(data);
                }

                if (data.spyDrawn && data.spyDrawn.length > 0) {
                    const spyHasHero = data.spyDrawn.some(n => {
                        const c = cards.find(x => String(x.numer) === String(n));
                        return !!(c && c.bohater);
                    });
                    if (spyHasHero && window.playSound) {
                        window.playSound('ohoooooSound');
                    }

                    const isLocalSpy = data.spyPlayer === (isPlayer1Local ? 'p1' : 'p2');

                    if (isLocalSpy) {
                        // Jeśli serwer przesłał pełną rękę — użyj jej jako źródła prawdy...
                        const serverHandForSync = isPlayer1Local ? data.p1Hand : data.p2Hand;
                        const mapToObjects = (arr) => (arr || []).map(num => {
                            const c = cards.find(card => card.numer === String(num));
                            return c ? { ...c, _id: Math.random() } : null;
                        }).filter(Boolean);

                        const drawnObjs = mapToObjects(data.spyDrawn);
                        if (serverHandForSync) syncHand(serverHandForSync);
                        else {
                            playerHand.push(...drawnObjs);
                            sortHand();
                        }

                        // Usuń karty szpiega z lokalnej talii
                        const drawnNums = data.spyDrawn.map(n => String(n));
                        drawPile = drawPile.filter(c => !drawnNums.includes(c.numer));

                        renderAll(currentNick);

                        const wrappers = document.querySelectorAll('.hand-card-img');
                        const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                        const boardLeft = (window.innerWidth - 3840 * scale) / 2;
                        const boardTop = (window.innerHeight - 2160 * scale) / 2;

                        const spyNumsLeft = [...data.spyDrawn.map(n => String(n))];
                        const drawnInHand = [];
                        playerHand.forEach(c => {
                            const idx = spyNumsLeft.indexOf(c.numer);
                            if (idx !== -1) {
                                drawnInHand.push(c);
                                spyNumsLeft.splice(idx, 1);
                            }
                        });

                        drawnInHand.forEach(obj => window.arrivedCards.delete(obj));
                        renderAll(currentNick);

                        const targets = drawnInHand.map(obj => {
                            const idx = playerHand.findIndex(c => c === obj);
                            const el = Array.from(wrappers).find(w => parseInt(w.dataset.index) === idx);
                            if (el) {
                                const rect = el.getBoundingClientRect();
                                return { x: (rect.left - boardLeft) / scale, y: (rect.top - boardTop) / scale };
                            }
                            return { x: 2090, y: 1811 };
                        });

                        await new Promise(resolve => {
                            animateDeckToHand(drawnInHand, targets, () => {
                                drawnInHand.forEach(obj => window.arrivedCards.add(obj));
                                if (window.playSound) window.playSound('addCardSpySound');
                                resolve();
                            });
                        });
                    } else {
                        // Dla przeciwnika: brak animacji lotu dobieranych kart do dłoni. 
                        // Zagrał kartę i usłyszał opcjonalnie dźwięk (w handleCardAnimationSequence).
                    }
                }

                updateLeaderCache();
                renderAll(currentNick);

                if (currentTurn && window.gameStarted && window.mulliganFinished && !data.isMedicChain) {
                    if (prevTurn !== currentTurn && !playerPassed && !opponentPassed) {
                        const isMyTurn = currentTurn === window.socket.id;
                        const bannerDelay = Math.max(0, (window._lastSoundEndTime || 0) - Date.now());
                        setTimeout(() => {
                            showPrzejscie(isMyTurn ? 't07' : 't08');
                        }, bannerDelay);
                    }
                }
            } catch (err) {
                console.error("[BOARD] Error in performUpdateSequence:", err);
            } finally {
                // ZAWSZE odblokuj ruch po zakończeniu całej sekwencji
                isProcessingMove = false;
                updateLeaderCache();
                tryAutoPass();
            }
        };

        performUpdateSequence();
    });




    socket.on('medic-revive-prompt', (data) => {
        console.log("[BOARD] Received medic-revive-prompt", data);
        if (!data || !Array.isArray(data.graveyard) || data.graveyard.length === 0) {
            isMedicPending = false;
            if (window.socket && gameCodeLocal) {
                window.socket.emit('medic-cancel', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
            }
            return;
        }

        const graveObjs = data.graveyard.map(num => {
            const c = cards.find(card => String(card.numer) === String(num));
            return c ? { ...c, _id: Math.random() } : null;
        }).filter(Boolean);

        if (graveObjs.length > 0) {
            isMedicPending = true;
            showPowiek(graveObjs, 0, 'graveyard', {
                isMedic: true,
                onSelect: (selectedCard) => {
                    console.log(`[BOARD] Medic revived card ${selectedCard.numer}`);
                    isMedicPending = false;
                    // Dźwięk wybrania karty przez medyka
                    if (window.playSound) window.playSound('medykSound');

                    // Dedykowany mechanizm. Karty lądują domyślnie według ich pozycji, agile na froncie
                    let targetRowStr;
                    const rType = selectedCard.pozycja;
                    const side = isPlayer1Local ? 'p1' : 'p2';
                    if (rType === 1) targetRowStr = `${side}R1`;
                    else if (rType === 2) targetRowStr = `${side}R2`;
                    else if (rType === 3) targetRowStr = `${side}R3`;
                    else targetRowStr = `${side}R1`;

                    window.socket.emit('play-medic-resurrection', {
                        gameCode: gameCodeLocal,
                        isPlayer1: isPlayer1Local,
                        cardNumer: selectedCard.numer,
                        targetRow: targetRowStr
                    });
                    hidePowiek();
                }
            });
        } else {
            isMedicPending = false;
            if (window.socket && gameCodeLocal) {
                window.socket.emit('medic-cancel', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
            }
        }
    });

    socket.on('play-error', (data) => {
        console.error("[BOARD] Play error:", data.error);
        isProcessingMove = false; // Unlock if server failed
        // Re-initialize might be needed here to re-sync
        socket.emit('get-game-state', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
    });

    socket.on('player-passed', (data) => {
        const { isPlayer1 } = data;
        const passedPlayerIsLocal = isPlayer1 === isPlayer1Local;

        if (passedPlayerIsLocal) {
            playerPassed = true;
            // Only show pass banner if opponent hasn't passed yet
            if (!opponentPassed) {
                showPrzejscie('t21', {
                    onFinish: () => {
                        showPrzejscie('t08');
                    }
                });
            }
        } else {
            opponentPassed = true;
            // Only show pass banner if player hasn't passed yet
            if (!playerPassed) {
                showPrzejscie('t20', {
                    onFinish: () => {
                        showPrzejscie('t07');
                    }
                });
            }
        }
        renderAll(currentNick);
    });

    socket.on('round-ended', (data) => {
        // Zapisz wyniki rundy do historii
        const myScore = isPlayer1Local ? data.p1Score : data.p2Score;
        const oppScore = isPlayer1Local ? data.p2Score : data.p1Score;
        roundScoresHistory.push({ myScore, oppScore, result: data.roundResult });
        handleRoundEnd(data);
    });

    socket.on('next-round-started', (data) => {
        console.log("[BOARD] Przejście do nowej rundy...");
        const { board, currentTurn: newTurn, p1Graveyard, p2Graveyard } = data;
        const mapToObjects = (numerArray) => (numerArray || []).map(num => cards.find(c => c.numer === String(num))).filter(Boolean);

        boardState = board;
        currentTurn = newTurn;
        isProcessingMove = false;
        if (p1Graveyard) {
            const gy = isPlayer1Local ? p1Graveyard : p2Graveyard;
            const ogy = isPlayer1Local ? p2Graveyard : p1Graveyard;
            playerGraveyard = mapToObjects(gy);
            opponentGraveyard = mapToObjects(ogy);
        }
        playerPassed = false;
        opponentPassed = false;
        isMedicPending = false;

        // Sync local hand if provided
        const serverHand = isPlayer1Local ? data.p1Hand : data.p2Hand;
        if (serverHand) {
            syncHand(serverHand);
        }

        if (!window.arrivedBoardCards) window.arrivedBoardCards = new Set();
        // Add ALL cards already on the board (summons, kept monsters, Skellige resurrects, etc.)
        // so they are visible immediately without waiting for the next board-updated event.
        if (board) {
            ['p1R1','p1R2','p1R3','p2R1','p2R2','p2R3'].forEach(rk => {
                (board[rk] || []).forEach((_cNum, idx) => {
                    window.arrivedBoardCards.add(`${rk}_${idx}`);
                });
            });
        }

        renderAll(currentNick);
        updateLeaderCache();
        tryAutoPass();

        // Faza startowa rundy - t05, potem ew. Skellige (t15), Potwory (t14), Północ (t11), a na końcu t07/t08
        showPrzejscie('t05', {
            onFinish: () => {
                if (data.cowTransformed && window.playSound) {
                    window.playSound('krowaSound');
                }

                // Kolejka banerów zdolności frakcji
                const abilityBanners = [];

                // 1. Skellige (frakcja 5) - przywrócenie kart w 3. rundzie
                const hasSkellige = data.skelligeResurrect && (
                    (data.skelligeResurrect.p1 && data.skelligeResurrect.p1.length > 0) ||
                    (data.skelligeResurrect.p2 && data.skelligeResurrect.p2.length > 0)
                );
                if (hasSkellige) {
                    abilityBanners.push({
                        code: 't15',
                        action: () => {
                            if (window.playSound) window.playSound('medykSound');
                        }
                    });
                }

                // 2. Potwory (frakcja 4) - jednostka pozostaje na polu bitwy
                const hasMonsters = data.monstersKept && (data.monstersKept.p1 || data.monstersKept.p2);
                if (hasMonsters) {
                    abilityBanners.push({
                        code: 't14',
                        action: () => {
                            if (window.playSound) window.playSound('zagranie2Sound');
                        }
                    });
                }

                // 3. Królestwa Północy (frakcja 1) - dobranie karty po wygranej rundzie
                const p1Nr = data.northernRealmsDraw && data.northernRealmsDraw.p1;
                const p2Nr = data.northernRealmsDraw && data.northernRealmsDraw.p2;
                if (data.northernRealmsDraw && (p1Nr || p2Nr)) {
                    const nrHasHero = (p1Nr && cards.find(c => String(c.numer) === String(p1Nr))?.bohater) ||
                                      (p2Nr && cards.find(c => String(c.numer) === String(p2Nr))?.bohater);
                    abilityBanners.push({
                        code: 't11',
                        action: () => {
                            if (window.playSound) {
                                window.playSound(nrHasHero ? 'ohoooooSound' : 'addcardSound');
                            }
                        }
                    });
                }

                const runNextBanner = (idx) => {
                    if (idx >= abilityBanners.length) {
                        const isMyTurn = currentTurn === window.socket.id;
                        isProcessingMove = false;
                        updateLeaderCache();
                        renderAll(currentNick);
                        showPrzejscie(isMyTurn ? 't07' : 't08');
                        return;
                    }
                    const b = abilityBanners[idx];
                    if (b.action) b.action();
                    showPrzejscie(b.code, {
                        onFinish: () => runNextBanner(idx + 1)
                    });
                };

                runNextBanner(0);
            }
        });
    });

    socket.on('board-clearing', (data) => {
        if (data.klikZabranie && window.playSound) {
            window.playSound('klikZabranieSound');
        }
    });

    socket.on('game-over', (data) => {
        // Poczekaj na zakończenie komunikatu spasowania/banera przed pokazaniem ekranu końcowego
        setTimeout(() => {
            showEndGameScreen(data.gameResult, currentNick, window.opponentNickname || 'PRZECIWNIK');
        }, 3500);
    });

    socket.on('rematch-starting', () => {
        // Usuń ekran końcowy i zresetuj stan gry
        const endScreen = document.getElementById('end-game-screen');
        if (endScreen) endScreen.remove();

        // Reset lokalnego stanu
        roundScoresHistory = [];
        playerHand = [];
        drawPile = [];
        playerGraveyard = [];
        opponentGraveyard = [];
        boardState = {
            p1R1: [], p1R2: [], p1R3: [], p2R1: [], p2R2: [], p2R3: [],
            p1S1: null, p1S2: null, p1S3: null, p2S1: null, p2S2: null, p2S3: null
        };
        playerLives = 2;
        opponentLives = 2;
        playerPassed = false;
        opponentPassed = false;
        isMedicPending = false;
        currentTurn = null;
        window.gameStarted = false;
        window._gameBoardInitialized = false;
        window.leaderAnimated = false;
        window.opponentLeaderAnimated = false;
        window.cardsAnimated = false;
        window.arrivedCards = new Set();
        window.arrivedBoardCards = new Set();
        window.proposedCard = null;
        window.mulliganFinished = false;

        // Poproś o nowy stan gry
        socket.emit('get-game-state', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
    });

    window.addEventListener('resize', () => {
        renderAll(currentNick);
    });
}

let scoiaTimerInterval = null;

function hideScoiaUI() {
    const overlay = document.getElementById('scoia-decision-overlay');
    if (overlay) overlay.remove();
    if (scoiaTimerInterval) clearInterval(scoiaTimerInterval);
    hidePrzejscie(true);
}

function handleScoiaDecision(socket, gameCode, deciderId) {
    // Zapobiegaj wielokrotnemu tworzeniu
    if (document.getElementById('scoia-decision-overlay')) return;

    if (deciderId === window.socket.id) {
        // Ja decyduję
        const overlay = document.createElement('div');
        overlay.id = 'scoia-decision-overlay';

        const box = document.createElement('div');
        box.id = 'scoia-decision-box';

        const title = document.createElement('div');
        title.id = 'scoia-decision-title';
        title.textContent = t('game.scoiatael.chooseStarter.title');

        const btnsBox = document.createElement('div');

        const btnFirst = document.createElement('button');
        btnFirst.className = 'scoia-btn';
        btnFirst.textContent = t('game.scoiatael.chooseStarter.me');

        const btnSecond = document.createElement('button');
        btnSecond.className = 'scoia-btn';
        btnSecond.textContent = t('game.scoiatael.chooseStarter.opponent');

        let timerText = document.createElement('div');
        timerText.id = 'scoia-decision-timer';

        box.appendChild(title);
        btnsBox.appendChild(btnFirst);
        btnsBox.appendChild(btnSecond);
        box.appendChild(btnsBox);
        box.appendChild(timerText);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        let timeLeft = 10;
        timerText.textContent = t('game.scoiatael.chooseStarter.timeLeft', { seconds: timeLeft });

        const makeDecision = (startFirst) => {
            if (scoiaTimerInterval) clearInterval(scoiaTimerInterval);
            socket.emit('scoia-decision-made', { gameCode, startFirst });
            hideScoiaUI();
        };

        btnFirst.onclick = () => makeDecision(true);
        btnSecond.onclick = () => makeDecision(false);

        scoiaTimerInterval = setInterval(() => {
            timeLeft--;
            timerText.textContent = t('game.scoiatael.chooseStarter.timeLeft', { seconds: timeLeft });
            if (timeLeft <= 0) {
                makeDecision(Math.random() < 0.5); // Przypadkowy wybór po czasie
            }
        }, 1000);
    } else {
        // Przeciwnik decyduje - wymuś pokazanie komunikatu t13 twardo aż do start-phase-resolved
        showPrzejscie('t13', { customCzas: 15000 });
    }
}

function startMulligan(socket, gameCode, isPlayer1, selectedIndex = 0) {
    swapsCount = 0;
    stopMulliganTimer();

    currentMulliganOptions = {
        isMulligan: true,
        swapsLeft: 2,
        swapsCount: 0,
        isSwapPending: false,
        onSwap: (idx) => {
            if (currentMulliganOptions.isSwapPending || swapsCount >= 2) return;
            currentMulliganOptions.isSwapPending = true;

            if (window.playSound) {
                window.playSound('wymiana1Sound');
            }

            socket.emit('mulligan-swap', { gameCode, isPlayer1, cardIndex: idx });
        },
        onClose: () => {
            stopMulliganTimer();
            if (window.mulliganFinished) return;
            if (window.playSound) {
                window.playSound('wymiana2Sound');
            }
            sortHand();
            window.mulliganFinished = true;
            socket.emit('end-mulligan', { gameCode, isPlayer1 });
            renderAll();
        }
    };

    showPowiek(playerHand, selectedIndex, 'hand', currentMulliganOptions);
}

export function renderAll(nick) {
    if (nick) currentNick = nick;
    const overlay = document.querySelector('#gameScreen .overlay');
    if (!overlay) return;

    // Nie usuwamy wszystkiego (overlay.innerHTML = ''), 
    // aby zachować kontenery i umożliwić animacje CSS.
    // Zamiast tego usuwamy tylko nie-persystentne elementy
    const toRemove = Array.from(overlay.children).filter(c => !c.classList.contains('persistent'));
    toRemove.forEach(c => overlay.removeChild(c));


    // Turn indicator using images
    if (currentTurn) {
        const turnDiv = document.createElement('div');
        turnDiv.style.position = 'absolute';
        turnDiv.style.inset = '0';
        const isMyTurn = currentTurn === window.socket.id;
        turnDiv.style.background = `url('assets/asety/${isMyTurn ? 'ytruch.webp' : 'przeciwnikruch.webp'}') no-repeat center`;
        turnDiv.style.backgroundSize = 'contain';
        turnDiv.style.pointerEvents = 'none';
        turnDiv.style.zIndex = '1000'; // High z-index to stay above piled cards
        overlay.appendChild(turnDiv);
    }

    renderHand();
    renderProposedCard(overlay); // Nowy krok: wizualizacja potwierdzenia zagrania
    renderAvatars();
    renderNicknames(overlay, nick);
    renderStats(overlay);
    renderScores(overlay);
    renderLives(overlay);
    renderGraveyards(overlay);
    renderPiles(overlay);
    renderLeaders(overlay);
    renderRows(overlay);
    renderWeather(overlay); // Dodajemy renderowanie pogody
    renderPassButton(overlay);
    renderPassIndicators(overlay);
}

function showOpponentPlayInfo(card, scale, boardLeft, boardTop) {
    if (!card) return null;
    const hasAbility = !!(card.moc || card.umiejetnosc || Number(card.pozycja) === 4);
    if (!hasAbility) return null;

    const infoH = 303 * scale;
    const infoW = (303 * (1123 / 305)) * scale;
    const infoLeft = 2609 * scale + boardLeft;
    const infoTop = 1656 * scale + boardTop;
    const infoScale = infoH / 305;

    let titleText = '';
    let descText = '';
    if (card.moc) {
        const mocData = moce[card.moc];
        let variant = null;
        if (card.moc === 'wezwanie') {
            const n = String(card.numer);
            if (n === '009' || n === '010') variant = mocData?.plotka;
            else if (n === '503') variant = mocData?.cerys;
            else variant = mocData?.default;
        } else if (card.moc === 'iporz') {
            variant = mocData ? (mocData[card.pozycja] || mocData[1]) : null;
        } else {
            variant = mocData;
        }
        titleText = variant?.nazwa || '';
        descText = variant?.opis || '';
    } else if (Number(card.pozycja) === 4) {
        titleText = moce.zrecznosc?.nazwa || t('powers.n.zrecznosc');
        descText = moce.zrecznosc?.opis || '';
    }

    const powerImage = getPowerImage(card);
    const box = document.createElement('div');
    box.id = 'opponent-play-infobox';
    box.style.cssText = `position:fixed;z-index:5001;left:${infoLeft}px;top:${infoTop}px;width:${infoW}px;height:${infoH}px;pointer-events:none;`;
    box.innerHTML = `
        <img src="assets/asety/infor.webp" style="position:absolute;left:0;top:0;width:100%;height:100%;z-index:1;">
        ${powerImage ? `<img src="assets/dkarty/${powerImage}" style="position:absolute;left:${29 * infoScale}px;top:${-221 * infoScale}px;height:${594 * infoScale}px;width:auto;z-index:2;">` : ''}
        <div style="position:absolute;left:0;top:${54 * infoScale}px;width:100%;text-align:center;font-family:PFDinTextCondPro-Bold,sans-serif;font-size:${45 * infoScale}px;color:#be9c58;z-index:4;">${titleText}</div>
        <div style="position:absolute;left:0;top:${151 * infoScale}px;width:100%;text-align:center;font-family:PFDinTextCondPro,sans-serif;font-size:${43 * infoScale}px;color:#c29f5a;white-space:pre-line;z-index:4;">${descText}</div>
    `;
    document.body.appendChild(box);
    return box;
}

function renderProposedCard(overlay) {
    let wrapper = overlay.querySelector('#proposed-card-preview');
    let infoBoxWrapper = overlay.querySelector('#proposed-card-infobox');
    if (!window.proposedCard) {
        window._activeProposedId = null;
        if (wrapper) wrapper.style.display = 'none';
        if (infoBoxWrapper) infoBoxWrapper.style.display = 'none';
        return;
    }
    if (window.proposedCancelling) return;
    if (wrapper) wrapper.style.display = 'block';

    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const card = window.proposedCard;
    // 3082,456 do 1626 (wysokość 1170, proporcja 523/992)
    const targetH = 1170 * scale;
    const targetW = (1170 * (523 / 992)) * scale;
    const targetLeft = 3082 * scale + boardLeft;
    const targetTop = 456 * scale + boardTop;

    const isNew = (!wrapper || window._activeProposedId !== card._id);

    if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.id = 'proposed-card-preview';
        wrapper.className = 'persistent';
        wrapper.style.position = 'absolute';
        wrapper.style.zIndex = '6000';
        wrapper.style.cursor = 'default';
        wrapper.style.transition = 'all 0.4s cubic-bezier(0.165, 0.84, 0.44, 1)';
        overlay.appendChild(wrapper);
    }
    window._activeProposedId = card._id;

    if (isNew && window.lastProposedStartRect) {
        wrapper.style.transition = 'none';
        wrapper.style.left = `${window.lastProposedStartRect.left}px`;
        wrapper.style.top = `${window.lastProposedStartRect.top}px`;
        wrapper.style.width = `${window.lastProposedStartRect.width}px`;
        wrapper.style.height = `${window.lastProposedStartRect.height}px`;
        wrapper.style.transform = 'none';
        wrapper.style.opacity = '0.5';

        wrapper.offsetHeight; // force reflow

        wrapper.style.transition = 'all 0.4s cubic-bezier(0.165, 0.84, 0.44, 1)';
        wrapper.style.left = `${targetLeft}px`;
        wrapper.style.top = `${targetTop}px`;
        wrapper.style.width = `${targetW}px`;
        wrapper.style.height = `${targetH}px`;
        wrapper.style.transform = 'none';
        wrapper.style.opacity = '1';
    } else {
        wrapper.style.left = `${targetLeft}px`;
        wrapper.style.top = `${targetTop}px`;
        wrapper.style.width = `${targetW}px`;
        wrapper.style.height = `${targetH}px`;
        wrapper.style.transform = 'none';
    }

    wrapper.style.boxShadow = 'none';

    const isCardLeader = Boolean(card.umiejetnosc) || (card.numer && parseInt(card.numer) >= 1000 && parseInt(card.numer) <= 6000) || (window.proposedCard === playerLeaderObj);
    const factionId = window.playerFaction || '1';
    wrapper.innerHTML = renderCardHTML(card, { playerFaction: factionId, isLargeView: true, isKing: isCardLeader });

    // Dopasowanie stylów podglądu karty
    const content = wrapper.querySelector('.card-content');
    if (content) {
        content.style.width = '100%';
        content.style.height = '100%';

        const points = content.querySelector('.points');
        if (points) {
            points.style.fontSize = (targetH * 0.10) + 'px';
            points.style.fontFamily = 'PFDinTextCondPro, sans-serif';
        }

        const name = content.querySelector('.name');
        if (name) {
            name.style.fontFamily = 'PFDinTextCondPro-Bold, sans-serif';
            name.style.fontSize = (targetH * (36 / 992)) + 'px';
            name.style.letterSpacing = (targetW * (0.6 / 523)) + 'px';
            name.style.color = '#484848';
            name.style.whiteSpace = 'pre-line';
            name.style.wordBreak = 'normal';
            name.style.textAlign = 'center';
            name.style.top = (targetH * (768 / 992)) + 'px';
            name.style.height = 'auto';

            if (isCardLeader) {
                name.style.left = '0';
                name.style.width = '100%';
            } else {
                name.style.left = (targetW * (122 / 523)) + 'px';
                name.style.width = (targetW * ((521 - 122) / 523)) + 'px';
            }
        }

        const description = content.querySelector('.description');
        if (description) {
            description.style.display = 'block';
            description.style.fontFamily = 'PFDinTextCondPro, sans-serif';
            description.style.fontSize = (targetH * (33 / 992)) + 'px';
            description.style.letterSpacing = (targetW * (0.4 / 523)) + 'px';
            description.style.color = '#030303';
            description.style.whiteSpace = 'pre';
            description.style.wordBreak = 'normal';
            description.style.textAlign = 'center';
            description.style.left = (targetW * (-8 / 523)) + 'px';
            description.style.top = (targetH * (878 / 992)) + 'px';
            description.style.width = (targetW * (539 / 523)) + 'px';
            description.style.height = 'auto';
        }
    }

    // Ramka z mocą / opisem zdolności (pozycja 2609, 1656 do 1959 -> H=303, W=303*(1123/305)≈1115.65)
    const hasZrecznoscOnly = !isCardLeader && Number(card.pozycja) === 4 && !card.moc;
    const hasAbility = Boolean(card.moc || (isCardLeader && card.umiejetnosc) || hasZrecznoscOnly);

    if (hasAbility) {
        const infoH = 303 * scale;
        const infoW = (303 * (1123 / 305)) * scale;
        const infoLeft = 2609 * scale + boardLeft;
        const infoTop = 1656 * scale + boardTop;
        const infoScale = infoH / 305;

        if (!infoBoxWrapper) {
            infoBoxWrapper = document.createElement('div');
            infoBoxWrapper.id = 'proposed-card-infobox';
            infoBoxWrapper.className = 'persistent';
            infoBoxWrapper.style.position = 'absolute';
            infoBoxWrapper.style.zIndex = '6000';
            infoBoxWrapper.style.cursor = 'default';
            overlay.appendChild(infoBoxWrapper);
        }
        infoBoxWrapper.style.display = 'block';
        infoBoxWrapper.style.left = `${infoLeft}px`;
        infoBoxWrapper.style.top = `${infoTop}px`;
        infoBoxWrapper.style.width = `${infoW}px`;
        infoBoxWrapper.style.height = `${infoH}px`;
        infoBoxWrapper.style.overflow = 'visible';

        const specialMocs = ['deszcz', 'grzybki', 'manek', 'mgla', 'mroz', 'niebo', 'porz', 'rog', 'sztorm'];
        const isSpecialCard = !isCardLeader && specialMocs.includes(card.moc) && typeof card.punkty !== 'number';
        let powerImage = !isCardLeader ? getPowerImage(card) : null;
        if (!powerImage && hasZrecznoscOnly) {
            powerImage = 'zrecznosci.webp';
        }

        let titleText = '';
        let descText = '';
        if (isCardLeader) {
            titleText = t('game.leaderAbility');
            descText = card.umiejetnosc || '';
        } else if (card.moc) {
            const mocData = moce[card.moc];
            let variant = null;
            if (card.moc === 'wezwanie') {
                const n = String(card.numer);
                if (n === '009' || n === '010') variant = mocData?.plotka;
                else if (n === '503') variant = mocData?.cerys;
                else variant = mocData?.default;
            } else if (card.moc === 'iporz') {
                variant = mocData ? (mocData[card.pozycja] || mocData[1]) : null;
            } else {
                variant = mocData;
            }
            titleText = variant?.nazwa || '';
            descText = variant?.opis || '';
        } else if (Number(card.pozycja) === 4) {
            titleText = moce.zrecznosc?.nazwa || t('powers.n.zrecznosc');
            descText = moce.zrecznosc?.opis || '';
        }

        let powerIconHtml = '';
        if (isSpecialCard) {
            powerIconHtml = `
                <img src="assets/dkarty/mocempty.webp" style="position: absolute; left: ${29 * infoScale}px; top: ${-221 * infoScale}px; height: ${594 * infoScale}px; width: auto; object-fit: contain; z-index: 2;">
                ${powerImage ? `<img src="assets/dkarty/${powerImage}" style="position: absolute; left: ${30 * infoScale}px; top: ${33 * infoScale}px; height: ${564 * infoScale}px; width: auto; object-fit: contain; z-index: 3;">` : ''}
            `;
        } else if (powerImage) {
            powerIconHtml = `
                <img src="assets/dkarty/${powerImage}" style="position: absolute; left: ${29 * infoScale}px; top: ${-221 * infoScale}px; height: ${594 * infoScale}px; width: auto; object-fit: contain; z-index: 2;">
            `;
        }

        infoBoxWrapper.innerHTML = `
            <img src="assets/asety/infor.webp" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 1;">
            ${powerIconHtml}
            <div style="position: absolute; left: 0; top: ${54 * infoScale}px; width: 100%; height: ${45 * infoScale}px; line-height: ${45 * infoScale}px; text-align: center; font-family: PFDinTextCondPro-Bold, sans-serif; font-size: ${45 * infoScale}px; letter-spacing: ${-1.1 * infoScale}px; color: #be9c58; z-index: 4;">${titleText}</div>
            <div style="position: absolute; left: 0; top: ${151 * infoScale}px; width: 100%; text-align: center; font-family: PFDinTextCondPro, sans-serif; font-size: ${43 * infoScale}px; letter-spacing: ${-1.5 * infoScale}px; color: #c29f5a; white-space: pre-line; z-index: 4;">${descText}</div>
        `;
    } else if (infoBoxWrapper) {
        infoBoxWrapper.style.display = 'none';
    }

    // Pozwala odkliknąć wybór lub zagrać lidera
       overlay.onmousedown = (e) => {
        if (window.proposedCancelling) return;
        if (window.proposedCard && window.proposedCard === playerLeaderObj) {
            if (e.button !== 0) return;
            const s = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
            const y4 = (e.clientY - (window.innerHeight - 2160 * s) / 2) / s;
            if (y4 >= 1650) return;   // dolna strefa = anulowanie (obsługuje je 'click')
            e.stopPropagation();
            confirmPlayLeader();
            return;
        }
        if (e.target === overlay && window.proposedCard) {
            cancelProposedCard();
        }
    };
}

function renderStats(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const createStat = (val, x, y) => {
        const div = document.createElement('div');
        div.className = 'game-stat-number';
        div.style.position = 'absolute';
        div.style.left = `${x * scale + boardLeft}px`;
        div.style.top = `${y * scale + boardTop}px`;
        div.style.minWidth = `${100 * scale}px`;
        div.style.textAlign = 'center';
        div.style.fontSize = `${70 * scale}px`;
        div.style.color = '#b28a41';
        div.style.fontFamily = 'PFDinTextCondPro-Bold, sans-serif';
        div.style.letterSpacing = '0';
        div.style.textAlign = 'left';
        div.textContent = val;
        return div;
    };

    overlay.appendChild(createStat(opponentHandCount, 548, 705));
    overlay.appendChild(createStat(playerHand.length, 548, 1382));
}

function calculateScores() {
    const scores = {
        p1: { R1: 0, R2: 0, R3: 0, total: 0 },
        p2: { R1: 0, R2: 0, R3: 0, total: 0 }
    };

    if (!boardState) return scores;

    // Helper: sprawdza czy pogoda danego typu jest aktywna
    const checkWeather = (type) => {
        return boardState.weather && boardState.weather.some(wNum => {
            const wCard = cards.find(c => String(c.numer) === String(wNum.split('-')[1]));
            return wCard && (wCard.moc === type || (wCard.moc === 'sztorm' && (type === 'mgla' || type === 'deszcz')));
        });
    };

    const calculateRowScore = (rowKey, specialSlotVal, weatherActive) => {
        const rowCards = boardState[rowKey] || [];
        if (!rowCards || rowCards.length === 0) return 0;

        let specialSlotHorn = false;
        if (specialSlotVal) {
            const sCard = cards.find(c => String(c.numer) === String(specialSlotVal));
            if (sCard && sCard.moc === 'rog') specialSlotHorn = true;
        }

        let moraleCount = 0;
        let unitHornCount = 0;

        rowCards.forEach((cardNum, i) => {
            const key = `${rowKey}_${i}`;
            if (!window.arrivedBoardCards.has(key)) return;
            const card = cards.find(c => String(c.numer) === String(cardNum));
            if (card && typeof card.punkty === 'number') {
                if (card.moc === 'morale') moraleCount++;
                if (!card.bohater && card.moc === 'rog') unitHornCount++;
            }
        });

        const isMyRow = rowKey.startsWith(isPlayer1Local ? 'p1' : 'p2');
        const leaderObj = isMyRow ? playerLeaderObj : opponentLeaderObj;
        const leaderBlocked = isMyRow ? playerLeaderBlocked : opponentLeaderBlocked;
        const hasBran = leaderObj && String(leaderObj.numer) === '5001' && !leaderBlocked;

        let sum = 0;
        rowCards.forEach((cardNum, i) => {
            const key = `${rowKey}_${i}`;
            if (!window.arrivedBoardCards.has(key)) return;

            const card = cards.find(c => String(c.numer) === String(cardNum));
            if (!card || typeof card.punkty !== 'number') return;

            if (card.bohater) {
                sum += card.punkty;
            } else {
                let pts = (weatherActive && card.punkty > 0) ? (hasBran ? Math.max(1, Math.floor(card.punkty / 2)) : 1) : card.punkty;

                // 1. Więź
                if (card.moc === 'wiez') {
                    const bondIds = new Set([String(card.numer)]);
                    if (card.summon) {
                        card.summon.split(',').map(s => s.trim()).forEach(id => bondIds.add(String(id)));
                    }
                    let bondCount = 0;
                    rowCards.forEach((cn, idx) => {
                        if (window.arrivedBoardCards.has(`${rowKey}_${idx}`) && bondIds.has(String(cn))) {
                            bondCount++;
                        }
                    });

                    const bKey = `${rowKey}_bond_${[...bondIds].sort().join('_')}`;
                    const isPending = window.pendingBondGroups && window.pendingBondGroups.has(bKey);
                    let effectiveCount = bondCount;
                    if (isPending) {
                        const prevCount = (window.bondPreviousCounts && window.bondPreviousCounts[bKey]) || 1;
                        effectiveCount = (window.bondPreviousArrivedCards && window.bondPreviousArrivedCards.has(key))
                            ? Math.max(1, prevCount)
                            : 1;
                    }

                    if (effectiveCount > 1) pts *= effectiveCount;
                }

                // 2. Morale (+1 do bazowej/pogodowej wartości za KAŻDĄ jednostkę morale w rzędzie EXCLUDING self)
                let mBuff = (card.moc === 'morale') ? (moraleCount - 1) : moraleCount;
                if (mBuff > 0) pts += mBuff;

                // 3. Róg (jednostka z rogiem podwaja inne jednostki, ale nie samą siebie, chyba że jest inny róg)
                const receivesHorn = specialSlotHorn || (card.moc === 'rog' ? unitHornCount > 1 : unitHornCount > 0);
                if (receivesHorn) pts *= 2;

                sum += pts;
            }
        });

        return sum;
    };

    const mrozActive = checkWeather('mroz');
    const mglaActive = checkWeather('mgla');
    const deszczActive = checkWeather('deszcz');

    scores.p1.R1 = calculateRowScore('p1R1', boardState.p1S1, mrozActive);
    scores.p1.R2 = calculateRowScore('p1R2', boardState.p1S2, mglaActive);
    scores.p1.R3 = calculateRowScore('p1R3', boardState.p1S3, deszczActive);
    scores.p1.total = scores.p1.R1 + scores.p1.R2 + scores.p1.R3;

    scores.p2.R1 = calculateRowScore('p2R1', boardState.p2S1, mrozActive);
    scores.p2.R2 = calculateRowScore('p2R2', boardState.p2S2, mglaActive);
    scores.p2.R3 = calculateRowScore('p2R3', boardState.p2S3, deszczActive);
    scores.p2.total = scores.p2.R1 + scores.p2.R2 + scores.p2.R3;

    return scores;
}

function renderScores(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const scores = calculateScores();
    const isP1 = isPlayer1Local;
    const myScores = isP1 ? scores.p1 : scores.p2;
    const oppScores = isP1 ? scores.p2 : scores.p1;

    const createScoreValue = (val, x, y, isTotal) => {
        const div = document.createElement('div');
        div.className = 'game-score-number';
        div.style.position = 'absolute';
        div.style.left = `${x * scale + boardLeft}px`;
        div.style.top = `${y * scale + boardTop}px`;
        div.style.textAlign = 'center';
        div.style.fontSize = isTotal ? `${56 * 1.25 * scale}px` : `${44 * 1.25 * scale}px`;
        div.style.color = '#000000';
        div.style.fontFamily = 'PFDinTextCondPro-Bold, sans-serif';
        div.style.transform = 'translate(-50%, -50%)';
        div.style.fontWeight = isTotal ? 'bold' : 'normal';
        div.style.pointerEvents = 'none';
        div.style.textShadow = `0 0 ${10 * scale}px #ffffff, 0 0 ${20 * scale}px #ffffff`;
        div.textContent = val;
        return div;
    };

    // Opponent rows
    overlay.appendChild(createScoreValue(oppScores.R3, 1071, 146, false));
    overlay.appendChild(createScoreValue(oppScores.R2, 1071, 410, false));
    overlay.appendChild(createScoreValue(oppScores.R1, 1071, 686, false));
    overlay.appendChild(createScoreValue(oppScores.total, 907, 663, true));

    // Player rows (Zamienione 1 z 3)
    overlay.appendChild(createScoreValue(myScores.R1, 1071, 982, false));
    overlay.appendChild(createScoreValue(myScores.R2, 1071, 1247, false));
    overlay.appendChild(createScoreValue(myScores.R3, 1071, 1524, false));
    overlay.appendChild(createScoreValue(myScores.total, 907, 1467, true));
}

function renderLives(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const createLive = (x, y) => {
        const img = document.createElement('img');
        img.src = 'assets/asety/live.webp';
        img.style.position = 'absolute';
        img.style.left = `${x * scale + boardLeft}px`;
        img.style.top = `${y * scale + boardTop}px`;
        img.style.width = `${100 * scale}px`;
        img.style.height = `${100 * scale}px`;
        return img;
    };

    if (opponentLives >= 1) overlay.appendChild(createLive(721, 695));
    if (opponentLives >= 2) overlay.appendChild(createLive(636, 695));
    if (playerLives >= 1) overlay.appendChild(createLive(721, 1369));
    if (playerLives >= 2) overlay.appendChild(createLive(636, 1369));
}

/**
 * Dodaje dynamiczną nakładkę punktową na kartach na planszy i w ręce.
 */
export function addCardPointsOverlay(wrapper, card, cardW, cardH, effectiveScore = null) {
    if (typeof card.punkty !== 'number') return;

    const cardScale = cardW / 180;

    const pointsDiv = document.createElement('div');
    pointsDiv.className = 'card-points-overlay';
    pointsDiv.style.position = 'absolute';
    pointsDiv.style.left = `${30 * cardScale}px`;
    pointsDiv.style.top = `${30 * cardScale}px`;
    pointsDiv.style.transform = 'translate(-50%, -50%)';
    pointsDiv.style.fontFamily = 'PFDinTextCondPro, sans-serif';
    pointsDiv.style.fontSize = `${44 * cardScale}px`;

    // Logika kolorowania punktów (proponowana przez GURU)
    const actualScore = effectiveScore !== null ? effectiveScore : card.punkty;
    let baseColor = card.bohater ? '#fcfdfc' : '#000000';

    if (!card.bohater) {
        if (actualScore > card.punkty) {
            baseColor = '#329420'; // zielony - wzmocnienie
        } else if (actualScore < card.punkty) {
            baseColor = '#942020'; // czerwony - osłabienie
        }
    }

    pointsDiv.style.color = baseColor;
    pointsDiv.style.textShadow = card.bohater ? '0 1px 3px rgba(0,0,0,0.8)' : '0 1px 2px rgba(255,255,255,0.3)';
    pointsDiv.style.pointerEvents = 'none';
    pointsDiv.style.zIndex = '3';
    pointsDiv.style.lineHeight = '1';
    pointsDiv.textContent = actualScore;

    wrapper.appendChild(pointsDiv);

    // Jeśli bohater, dodajemy ikonkę tarczy po lewo od punktów (lub na pod punkty)
    if (card.bohater) {
        const heroIcon = document.createElement('img');
        heroIcon.src = 'assets/karty/bohater.webp';
        heroIcon.className = 'card-points-overlay';
        heroIcon.style.position = 'absolute';
        heroIcon.style.left = `${-8 * cardScale}px`;
        heroIcon.style.top = `${-8 * cardScale}px`;
        heroIcon.style.width = `${124 * cardScale}px`;
        heroIcon.style.height = `${126 * cardScale}px`;
        heroIcon.style.pointerEvents = 'none';
        heroIcon.style.zIndex = '2';
        wrapper.appendChild(heroIcon);
    }
}

function renderHand() {
    const overlay = document.querySelector('#gameScreen .overlay');
    if (!overlay) return;

    // Blokada podczas animacji ruchów jeśli potrzebna
    if (window.isProcessingMove) return;

    // Jeśli jeszcze nie doleciały karty z animacji na wejście, wstrzymaj render
    if (!window.cardsAnimated && window.arrivedCards.size === 0) return;

    const GUI_WIDTH = 3840;
    const GUI_HEIGHT = 2160;
    const areaLeft = 1163;
    const areaTop = 1691;
    const areaRight = 3018;
    const areaBottom = 1932;

    const scale = Math.min(window.innerWidth / GUI_WIDTH, window.innerHeight / GUI_HEIGHT);
    const boardLeft = (window.innerWidth - GUI_WIDTH * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    let container = overlay.querySelector('.hand-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'hand-container persistent';
        container.style.position = 'absolute';
        overlay.appendChild(container);
    }

    container.style.left = `${areaLeft * scale + boardLeft}px`;
    container.style.top = `${areaTop * scale + boardTop}px`;
    container.style.width = `${(areaRight - areaLeft) * scale}px`;
    container.style.height = `${(areaBottom - areaTop) * scale}px`;

    const count = playerHand.length;
    if (selectedHandIndex >= count) selectedHandIndex = -1;

    const totalAreaWidth = (areaRight - areaLeft) * scale;
    const cardW = 180 * scale;
    const cardH = 240 * scale;

    let cardStep = cardW + (5 * scale);
    if (count * cardStep > totalAreaWidth) {
        cardStep = (totalAreaWidth - cardW) / (count - 1);
    }
    const occupiedWidth = (count > 0 ? (count - 1) * cardStep + cardW : 0);
    const startX = (totalAreaWidth - occupiedWidth) / 2;

    // Reconciliation: usuwamy tylko te których nie ma w playerHand
    const currentWrappers = Array.from(container.querySelectorAll('.hand-card-img'));
    const handCardIds = playerHand.map(c => c._id);
    currentWrappers.forEach(w => {
        if (!handCardIds.includes(parseFloat(w.dataset.id))) {
            container.removeChild(w);
        }
    });

    playerHand.forEach((card, i) => {
        const isProposed = window.proposedCard === card;
        let wrapper = container.querySelector(`.hand-card-img[data-id="${card._id}"]`);

        if (!wrapper) {
            wrapper = document.createElement('div');
            wrapper.className = 'hand-card-img';
            wrapper.dataset.id = card._id;
            wrapper.id = `hand-card-${card.numer}`; // ID do namierzania przez getElement4KPos
            wrapper.style.position = 'absolute';
            wrapper.style.cursor = 'pointer';
            wrapper.style.transition = 'transform 0.2s ease-out, top 0.2s ease-out';

            const img = document.createElement('img');
            img.src = getCardImage(card);
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.display = 'block';
            wrapper.appendChild(img);
        }

        // Punkty nakładka
        const oldPoints = wrapper.querySelectorAll('.card-points-overlay');
        oldPoints.forEach(p => p.remove());
        addCardPointsOverlay(wrapper, card, cardW, cardH);

        wrapper.style.width = `${cardW}px`;
        wrapper.style.height = `${cardH}px`;
        wrapper.dataset.index = i;
        wrapper.style.left = `${startX + i * cardStep}px`;
        wrapper.style.zIndex = i + 1;

        const isHovered = (i === selectedHandIndex);
        wrapper.style.top = isHovered ? '25%' : '50%';
        wrapper.style.transform = isHovered ? 'translateY(-75%)' : 'translateY(-50%)';

        // Ukrywamy kartę w łapie jeśli jest "w locie" lub właśnie ją wybieramy do zagrania (proponujemy)
        if (!window.arrivedCards.has(card) || isProposed) {
            wrapper.style.visibility = 'hidden';
            wrapper.style.pointerEvents = 'none';
        } else {
            wrapper.style.visibility = 'visible';
            wrapper.style.pointerEvents = 'auto';
        }

        wrapper.onmouseenter = () => {
            selectedHandIndex = i;
            updateHandVisuals(container, scale);
        };
        wrapper.onmouseleave = () => {
            selectedHandIndex = -1;
            updateHandVisuals(container, scale);
        };

        wrapper.oncontextmenu = (e) => {
            e.preventDefault();
            showPowiek(playerHand, i, 'hand');
        };

        wrapper.onclick = (e) => {
            e.stopPropagation();
            if (isMulliganActive) return;

            const isMyTurn = (currentTurn === window.socket.id);
            if (!isMyTurn || playerPassed || isProcessingMove || isMedicPending) return;

            // Toggle: kliknięcie na wybraną kartę odznacza ją
            if (window.proposedCard === card) {
                window.proposedCard = null;
                window.lastProposedStartRect = null;
                renderAll(currentNick);
                return;
            }

            // Rejestrujemy ostatnie wymiary dla animacji podglądu
            const rect = wrapper.getBoundingClientRect();
            window.lastProposedStartRect = {
                left: rect.left, top: rect.top, width: rect.width, height: rect.height
            };

            window.proposedCard = card;
            renderAll(currentNick);
        };

        container.appendChild(wrapper);
    });
}

function updateHandVisuals(container, scale) {
    if (!container) return;
    const wrappers = container.querySelectorAll('.hand-card-img');
    wrappers.forEach((wrapper, idx) => {
        if (idx === selectedHandIndex) {
            wrapper.style.transform = 'translateY(-75%)';
            wrapper.style.zIndex = '5000';
            wrapper.style.boxShadow = `0 0 ${20 * scale}px #c7a76e`;
        } else {
            wrapper.style.transform = 'translateY(-50%)';
            wrapper.style.zIndex = idx + 1;
            wrapper.style.boxShadow = 'none';
        }
    });
}

/**
 * Logika kliknięcia ENTER lub bezpośredniego zagrania (fallback)
 */
function playCardAtIndex(index) {
    if (isProcessingMove) return;
    if (index < 0 || index >= playerHand.length) return;

    const isMyTurn = currentTurn === window.socket.id;
    if (!isMyTurn) return;
    if (getIsShowing() || playerPassed) return;

    const card = playerHand[index];
    if (!card) return;

    // Proste zagranie bez potwierdzenia (np. z klawiatury)
    isProcessingMove = true;
    if (card.moc === 'medyk') {
        const EXCLUDED_NUMERS = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
        const hasReviveable = playerGraveyard && playerGraveyard.some(c => {
            return c && !c.bohater && !EXCLUDED_NUMERS.includes(String(c.numer)) && !['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(c.moc) && c.typ !== 'specjalna' && c.moc !== 'rog';
        });
        if (hasReviveable) {
            isMedicPending = true;
        }
    }
    const isSpecial = card.numer === "002" || card.numer === "000" || ["mroz", "mgla", "deszcz", "sztorm", "niebo", "manek", "porz"].includes(card.moc);
    let posToPlay = card.pozycja || 1;

    // Fallback dla agile (4) -> na przód (1)
    if (!isSpecial && posToPlay === 4) posToPlay = 1;

    window.socket.emit('play-card', {
        gameCode: gameCodeLocal,
        isPlayer1: isPlayer1Local,
        cardNumer: card.numer,
        pozycja: posToPlay,
        isSpecial: isSpecial
    });

    currentTurn = null; // optimistic lock
    playerHand.splice(index, 1);
    selectedHandIndex = -1;
    renderAll();
}

window.addEventListener('keydown', (e) => {
    if (!window.gameStarted || window.isPowiekOpen) return;

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (e.key === 'ArrowRight') {
            selectedHandIndex = Math.min(selectedHandIndex + 1, playerHand.length - 1);
        } else {
            selectedHandIndex = Math.max(selectedHandIndex - 1, 0);
        }
        if (selectedHandIndex < 0 && playerHand.length > 0) selectedHandIndex = 0;

        const container = document.querySelector('.hand-container');
        if (container) {
            const GUI_WIDTH = 3840;
            const GUI_HEIGHT = 2160;
            const scale = Math.min(window.innerWidth / GUI_WIDTH, window.innerHeight / GUI_HEIGHT);
            updateHandVisuals(container, scale);
        }
    } else if (e.key === 'Enter') {
        if (selectedHandIndex !== -1) {
            playCardAtIndex(selectedHandIndex);
        }
    }
});

function renderAvatars() {
    const gameScreen = document.getElementById('gameScreen');
    if (!gameScreen) return;
    const overlay = gameScreen.querySelector('.overlay');
    if (!overlay) return;

    let layer = document.getElementById('game-avatars-layer');
    if (!layer) {
        layer = document.createElement('div');
        layer.id = 'game-avatars-layer';
        layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;';
        gameScreen.insertBefore(layer, overlay);
    }

    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const slots = [
        { id: 'game-avatar-opponent', x: 247, y: 575, w: 213, h: 213, url: window.opponentAvatar || null },
        { id: 'game-avatar-player', x: 244, y: 1362, w: 213, h: 213, url: window.playerAvatar || null }
    ];

    slots.forEach(({ id, x, y, w, h, url }) => {
        let slot = layer.querySelector('#' + id);
        let avatarImg;
        let shadowImg;
        if (!slot) {
            slot = document.createElement('div');
            slot.id = id;
            slot.style.cssText = 'position:absolute;overflow:hidden;border-radius:50%;pointer-events:none;';

            avatarImg = document.createElement('img');
            avatarImg.className = 'game-avatar-img';
            avatarImg.alt = '';
            avatarImg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:1;';

            shadowImg = document.createElement('img');
            shadowImg.className = 'game-avatar-shadow';
            shadowImg.src = 'assets/asety/shadow.webp';
            shadowImg.alt = '';
            shadowImg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:2;';

            slot.appendChild(avatarImg);
            slot.appendChild(shadowImg);
            layer.appendChild(slot);
        } else {
            avatarImg = slot.querySelector('.game-avatar-img');
            shadowImg = slot.querySelector('.game-avatar-shadow');
        }

        slot.style.left = `${x * scale + boardLeft}px`;
        slot.style.top = `${y * scale + boardTop}px`;
        slot.style.width = `${w * scale}px`;
        slot.style.height = `${h * scale}px`;

        const key = url || '__default__';
        if (slot.dataset.avatarKey !== key) {
            slot.dataset.avatarKey = key;
            if (url) {
                shadowImg.style.display = 'block';
                avatarImg.onerror = () => {
                    avatarImg.onerror = null;
                    avatarImg.src = 'assets/asety/avatar.webp';
                    shadowImg.style.display = 'none';
                    slot.dataset.avatarKey = '__default__';
                };
                avatarImg.src = url;
            } else {
                avatarImg.onerror = null;
                avatarImg.src = 'assets/asety/avatar.webp';
                shadowImg.style.display = 'none';
            }
        }
    });
}

function renderNicknames(overlay, nick) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    // Wszystkie pozycje to lewy górny róg elementu (4K px)
    const createNick = (name, nickX, nickY, factX, factY, shieldX, shieldY, factionId) => {
        const fInfo = factionInfo[factionId] || factionInfo["1"];

        // --- Tarcza frakcji ---
        const logo = document.createElement('img');
        logo.src = `assets/asety/${fInfo.logo}`;
        logo.style.position = 'absolute';
        logo.style.left = `${shieldX * scale + boardLeft}px`;
        logo.style.top = `${shieldY * scale + boardTop}px`;
        logo.style.width = `${80 * scale}px`;
        logo.style.height = 'auto';
        logo.style.zIndex = '10';
        overlay.appendChild(logo);

        // --- Nick gracza ---
        const nickDiv = document.createElement('div');
        nickDiv.className = 'game-nick';
        nickDiv.style.position = 'absolute';
        nickDiv.style.left = `${nickX * scale + boardLeft}px`;
        nickDiv.style.top = `${nickY * scale + boardTop}px`;
        nickDiv.style.fontSize = `${45 * scale}px`;
        nickDiv.style.letterSpacing = '0';
        nickDiv.style.color = '#b28a41';
        nickDiv.style.fontFamily = 'PFDinTextCondPro-Bold, sans-serif';
        nickDiv.style.fontWeight = 'bold';
        nickDiv.style.whiteSpace = 'nowrap';
        nickDiv.style.zIndex = '10';
        nickDiv.textContent = name;
        overlay.appendChild(nickDiv);

        // --- Nazwa frakcji ---
        const factDiv = document.createElement('div');
        factDiv.style.position = 'absolute';
        factDiv.style.left = `${factX * scale + boardLeft}px`;
        factDiv.style.top = `${factY * scale + boardTop}px`;
        factDiv.style.fontSize = `${40 * scale}px`;
        factDiv.style.letterSpacing = '0';
        factDiv.style.color = '#a8855b';
        factDiv.style.fontFamily = 'PFDinTextCondPro, sans-serif';
        factDiv.style.whiteSpace = 'nowrap';
        factDiv.style.zIndex = '10';
        factDiv.textContent = fInfo.name;
        overlay.appendChild(factDiv);
    };

    //                   name                           nickX  nickY  factX  factY  shieldX shieldY  factionId
    createNick(window.opponentNickname || 'PRZECIWNIK', 481,   567,   481,   620,   210,    562,     window.opponentFaction);
    createNick(nick,                                    481,   1497,  481,   1555,  201,    1495,    window.playerFaction);
}

function renderGraveyards(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const renderGraveyardGroup = (x, y, cardList, animatingCount = 0) => {
        const count = Math.max(0, cardList.length - animatingCount);
        if (count === 0) return;

        // Renderujemy stos (warstwy)
        for (let i = 0; i < count; i++) {
            const cardObj = cardList[i];
            const cardW = 179 * scale;
            const cardH = 239 * scale;

            const wrapper = document.createElement('div');
            wrapper.style.position = 'absolute';
            wrapper.style.left = `${(x - i) * scale + boardLeft}px`;
            wrapper.style.top = `${(y - i) * scale + boardTop}px`;
            wrapper.style.width = `${cardW}px`;
            wrapper.style.height = `${cardH}px`;
            wrapper.style.zIndex = 5 + i;

            const img = document.createElement('img');
            img.src = getCardImage(cardObj);
            img.style.width = '100%';
            img.style.height = '100%';
            wrapper.appendChild(img);

            // Wierzch stosu clickable
            if (i === count - 1) {
                wrapper.style.cursor = 'pointer';
                wrapper.onclick = () => {
                    if (window.showPowiek) window.showPowiek(cardList, cardList.length - 1, 'game');
                };
                addCardPointsOverlay(wrapper, cardObj, cardW, cardH);
            }

            overlay.appendChild(wrapper);
        }
    };

    renderGraveyardGroup(3110, 1682, playerGraveyard, window.playerGraveyardAnimatingCount || 0);
    renderGraveyardGroup(3110, 168, opponentGraveyard, window.opponentGraveyardAnimatingCount || 0);
}

function confirmPlayLeader() {
    if (isProcessingMove) return;
    isProcessingMove = true;

    window.socket.emit('play-leader', {
        gameCode: gameCodeLocal,
        isPlayer1: isPlayer1Local
    });

    window.proposedCard = null;
    renderAll(currentNick);
}

async function animateLeaderPlay(leaderPlayed) {
    const leaderObj = krole.find(k => k.numer === String(leaderPlayed.leader));
    if (!leaderObj) return;

    const isMe = leaderPlayed.playedBy === (isPlayer1Local ? 'p1' : 'p2');
    const start4K = isMe ? { x: 286, y: 1679 } : { x: 286, y: 174 };
    const preview4K = { x: 3120, y: 1080 - 992 / 2 };

        if (window.playSound) window.playSound(String(leaderPlayed.leader) === '5002' ? 'dowodca5002Sound' : 'dowodcaSound');

    await new Promise(resolve => {
        const flyEl = createAnimationCardElement(leaderObj, 523, 992, true, true);
        animateElement(flyEl, start4K, preview4K, 523, 992, () => {
            const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
            const bL = (window.innerWidth - 3840 * scale) / 2;
            const bT = (window.innerHeight - 2160 * scale) / 2;

            const hdEl = createAnimationCardElement(leaderObj, 523, 992, true, true);
            hdEl.style.position = 'fixed';
            hdEl.style.zIndex = '5000';
            hdEl.style.width = `${523 * scale}px`;
            hdEl.style.height = `${992 * scale}px`;
            hdEl.style.left = `${3120 * scale + bL}px`;
            hdEl.style.top = `${(1080 - 992 / 2) * scale + bT}px`;
            document.body.appendChild(hdEl);

            setTimeout(() => {
                if (hdEl.parentNode) hdEl.parentNode.removeChild(hdEl);

                const returnEl = createAnimationCardElement(leaderObj, 180, 240);
                animateElement(returnEl, preview4K, start4K, 180, 240, () => {
                    resolve();
                }, 180, 240);

                returnEl.style.transformOrigin = 'top left';
                returnEl.style.transform = `scale(${523 / 180}, ${992 / 240})`;
                returnEl.style.transition += `, transform ${returnEl._duration}s ease-in-out`;

                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
                    const bL = (window.innerWidth - 3840 * scale) / 2;
                    const bT = (window.innerHeight - 2160 * scale) / 2;
                    returnEl.style.left = `${start4K.x * scale + bL}px`;
                    returnEl.style.top = `${start4K.y * scale + bT}px`;
                    returnEl.style.transform = `scale(1, 1)`;
                }));

            }, 1500);
        }, 523, 992);

        flyEl.style.transformOrigin = 'top left';
        flyEl.style.transform = `scale(${180 / 523}, ${240 / 992})`;
        flyEl.style.transition += `, transform ${flyEl._duration}s ease-in-out`;

        requestAnimationFrame(() => requestAnimationFrame(() => {
            const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
            const bL = (window.innerWidth - 3840 * scale) / 2;
            const bT = (window.innerHeight - 2160 * scale) / 2;
            flyEl.style.left = `${preview4K.x * scale + bL}px`;
            flyEl.style.top = `${preview4K.y * scale + bT}px`;
            flyEl.style.transform = `scale(1, 1)`;
        }));
    });
}

// Lot pojedynczej karty z punktu A do B (4K)
function flyCardSimple(card, from4K, to4K) {
    return new Promise(resolve => {
        const el = createAnimationCardElement(card, 180, 239);
        animateElement(el, from4K, to4K, 180, 239, resolve);
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (el._targetPos) {
                el.style.left = `${el._targetPos.x}px`;
                el.style.top = `${el._targetPos.y}px`;
            }
        }));
    });
}

// Animacja + dźwięk efektu użytego dowódcy
async function playLeaderAction(lp, data) {
    const res = lp.result || {};
    const isMe = lp.playedBy === (isPlayer1Local ? 'p1' : 'p2');
    const leaderPos = isMe ? { x: 286, y: 1679 } : { x: 286, y: 174 };
    const pilePos = isMe ? { x: 3459, y: 1656 } : { x: 3459, y: 132 };

    if (res.action === 'horn') {
        // róg dowódcy pojawia się niezależnie od talii – leci z karty dowódcy
        const hornCard = cards.find(c => String(c.numer) === '002');
        const slot = document.getElementById(`special-slot-${lp.playedBy}-${res.row}`);
        if (hornCard && slot) await flyCardSimple(hornCard, leaderPos, getElement4KPos(slot));
        if (window.playSound) window.playSound('rogDowodcySound');
        renderAll(currentNick);

    } else if (res.action === 'weather' && res.card) {
        // pogoda z talii – leci z kupki
        const wCard = cards.find(c => String(c.numer) === String(res.card));
        if (wCard) {
            const to4K = resolveBoardTarget4K('weather', 0, isMe, data, wCard);
            await flyCardSimple(wCard, pilePos, to4K);
            const sounds = { mroz: 'mrozSound', mgla: 'mglaSound', deszcz: 'deszczSound', sztorm: 'sztormSound' };
            if (window.playSound && sounds[wCard.moc]) window.playSound(sounds[wCard.moc]);
            if (wCard.moc === 'mroz') playFrostFx();
            else if (wCard.moc === 'mgla') playFogFx();
            else if (wCard.moc === 'deszcz') playRainFx();
            renderAll(currentNick);
        }

    } else if (res.action === 'clear_weather') {
        if (window.playSound) window.playSound('czystenieboSound');

    } else if (res.action === 'scorch') {
        if (window.playSound) window.playSound('porzogaSound');
        if (window.lastDestroyedCardsDOM && window.lastDestroyedCardsDOM.length > 0) {
            await Promise.all(window.lastDestroyedCardsDOM.map(async item => {
                const el = (item.elementId ? document.getElementById(item.elementId) : null) || item.el;
                if (el) await runPorzogaOnCardElement(el, item.card, item.side === 'p1');
            }));
            window.lastDestroyedCardsDOM = [];
            boardState = data.board;
            renderAll(currentNick);
        }
    } else if (res.action === 'take_deck_card' && res.card) {
        const c = cards.find(x => String(x.numer) === String(res.card));
        if (c && c.bohater && window.playSound) {
            window.playSound('ohoooooSound');
        }
    }
}

// Anulowanie zagrania: karta wraca animacją do ręki / na miejsce dowódcy
function cancelProposedCard() {
    if (!window.proposedCard || window.proposedCancelling) return;
    const wrapper = document.getElementById('proposed-card-preview');
    const info = document.getElementById('proposed-card-infobox');
    if (info) info.style.display = 'none';
    const r = window.lastProposedStartRect;
    if (!wrapper || !r) {
        window.proposedCard = null;
        renderAll(currentNick);
        return;
    }
    window.proposedCancelling = true;
    wrapper.style.transition = 'all 0.3s cubic-bezier(0.165, 0.84, 0.44, 1)';
    wrapper.style.left = `${r.left}px`;
    wrapper.style.top = `${r.top}px`;
    wrapper.style.width = `${r.width}px`;
    wrapper.style.height = `${r.height}px`;
    wrapper.style.opacity = '0.6';
    setTimeout(() => {
        window.proposedCard = null;
        window.lastProposedStartRect = null;
        window.proposedCancelling = false;
        wrapper.style.opacity = '1';
        renderAll(currentNick);
    }, 320);
}

// Prawy klik = anuluj
window.addEventListener('contextmenu', (e) => {
    if (window.proposedCard && !window.isPowiekOpen && !window.proposedCancelling) {
        e.preventDefault();
        e.stopPropagation();
        cancelProposedCard();
    }
}, true);

// Esc = anuluj
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && window.proposedCard && !window.isPowiekOpen) cancelProposedCard();
});

// Telefon / mysz: kliknięcie w dolną strefę (ręka, dowódca) = anuluj
window.addEventListener('click', (e) => {
    if (!window.proposedCard || window.isPowiekOpen || window.proposedCancelling) return;
    if (e.target.closest && e.target.closest('#proposed-card-preview, #proposed-card-infobox')) return;
    const s = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const y4 = (e.clientY - (window.innerHeight - 2160 * s) / 2) / s;
    if (y4 >= 1650) cancelProposedCard();
});

function confirmPlayProposed(targetData = {}) {
    if (!window.proposedCard) return;
    if (window.proposedCancelling) return;

    // Zablokuj natychmiast — zapobiega podwójnym wywołaniom przy szybkich kliknięciach
    if (isProcessingMove || isMedicPending) {
        console.log("[BOARD] Blocked: isProcessingMove or isMedicPending already true.");
        return;
    }
    isProcessingMove = true;

    // Sprawdź turę i stan gry
    const isMyTurn = (currentTurn === window.socket.id);
    if (!isMyTurn || playerPassed) {
        console.log("[BOARD] Blocked play attempt: Not your turn or passed.");
        isProcessingMove = false;
        return;
    }

    const card = window.proposedCard;
    if (card && card.moc === 'medyk') {
        const EXCLUDED_NUMERS = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
        const hasReviveable = playerGraveyard && playerGraveyard.some(c => {
            return c && !c.bohater && !EXCLUDED_NUMERS.includes(String(c.numer)) && !['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(c.moc) && c.typ !== 'specjalna' && c.moc !== 'rog';
        });
        if (hasReviveable) {
            isMedicPending = true;
        }
    }
    let finalPos = targetData.rowIdx || (card.pozycja === 4 ? 1 : card.pozycja);
    const isSpecial = card.numer === "002" || card.numer === "000" || ["mroz", "mgla", "deszcz", "sztorm", "niebo", "manek"].includes(card.moc) || (card.moc === "porz" && typeof card.punkty !== 'number');



    // --- NOWA LOGIKA ANIMACJI ZIP Z SERWERA ---
    // Natychmiast emitujemy zagranie do serwera. Serwer odpowie board-updated,
    // który uruchomi handleCardAnimationSequence i właściwy dolot karty do zarezerwowanego slota.

    // Zostawiamy element podglądu nietknięty (zostanie ukryty w handleCardAnimationSequence),
    // żeby animacja gracza miała punkt startowy.
    window.socket.emit('play-card', {
        gameCode: gameCodeLocal,
        isPlayer1: isPlayer1Local,
        cardNumer: card.numer,
        pozycja: finalPos,
        isSpecial: isSpecial,
        targetCardNumer: targetData.targetCardNumer,
        targetRow: targetData.targetRow
    });

    const handIdx = playerHand.findIndex(c => c._id === card._id);
    if (handIdx !== -1) playerHand.splice(handIdx, 1);

    window.proposedCard = null;
    renderAll(currentNick);
}

function renderWeather(overlay) {
    if (!boardState) return;

    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const weatherW = 549 * scale;
    const weatherH = 239 * scale;
    const cardW = weatherH * (180 / 240);

    let container = overlay.querySelector('#weather-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'weather-container';
        container.style.position = 'absolute';
        container.style.zIndex = 40; // Ma być pod dużym podglądem karty
        container.style.pointerEvents = 'none'; // Domyślnie klikanie przelatuje pod spód
        overlay.appendChild(container);
    }

    container.style.left = `${286 * scale + boardLeft}px`;
    container.style.top = `${917 * scale + boardTop}px`;
    container.style.width = `${weatherW}px`;
    container.style.height = `${weatherH}px`;

    // Drop area dla kart pogody
    const isMyTurn = (currentTurn === window.socket.id);
    if (isMyTurn && window.proposedCard && ["mroz", "mgla", "deszcz", "sztorm", "niebo"].includes(window.proposedCard.moc)) {
        container.style.backgroundColor = 'rgba(199, 167, 110, 0.2)';
        container.style.pointerEvents = 'auto';
        container.style.cursor = 'pointer';
        container.onclick = (e) => {
            e.stopPropagation();
            confirmPlayProposed({ rowIdx: 1 }); // Weather always targets 1 on server for convention
        };
    } else {
        container.style.backgroundColor = 'transparent';
        container.style.pointerEvents = 'none';
        container.style.cursor = 'default';
        container.onclick = null;
    }

    let weatherList = boardState.weather || [];
    let count = Math.min(weatherList.length, 3);

    // NEW: If weather cards are animating (removing), keep rendering the old list!
    const isAnimating = window.animatingWeatherCards && window.animatingWeatherCards.size > 0;
    if (isAnimating && window.oldWeatherList && window.oldWeatherList.length > 0) {
        weatherList = window.oldWeatherList;
        count = Math.min(weatherList.length, 3);
    }

    let cardStep = cardW + (5 * scale);
    if (count * cardStep > weatherW) {
        cardStep = (weatherW - cardW) / Math.max(1, count - 1);
    }
    const startX = (weatherW - (count > 0 ? (count - 1) * cardStep + cardW : 0)) / 2;

    container.innerHTML = '';
    weatherList.slice(-3).forEach((wStr, i) => {
        // ONLY RENDER IF ARRIVED!
        if (window.arrivedWeatherCards && !window.arrivedWeatherCards.has(wStr)) return;

        const wNum = wStr.split('-')[1];
        const card = cards.find(c => String(c.numer) === String(wNum));
        if (card) {
            const wrapper = document.createElement('div');
            wrapper.className = 'weather-card-wrapper';
            wrapper.dataset.wstr = wStr;
            wrapper.dataset.numer = card.numer;
            wrapper.style.position = 'absolute';
            wrapper.style.height = '100%';
            wrapper.style.width = `${cardW}px`;
            wrapper.style.left = `${startX + i * cardStep}px`;
            wrapper.style.zIndex = i + 1;

            const img = document.createElement('img');
            img.src = getCardImage(card);
            img.style.height = '100%';
            img.style.width = '100%';
            wrapper.appendChild(img);
            container.appendChild(wrapper);
        }
    });

           const frostActive = (boardState.weather || []).some(w => {
           const c = cards.find(x => String(x.numer) === String(w.split('-')[1]));
           return c && c.moc === 'mroz' && window.arrivedWeatherCards.has(w);
       });
    syncFrostFx(frostActive);
           const fogActive = (boardState.weather || []).some(w => {
           const c = cards.find(x => String(x.numer) === String(w.split('-')[1]));
           return c && (c.moc === 'mgla' || c.moc === 'sztorm') && window.arrivedWeatherCards.has(w);
       });
    syncFogFx(fogActive);
           const rainActive = (boardState.weather || []).some(w => {
           const c = cards.find(x => String(x.numer) === String(w.split('-')[1]));
           return c && (c.moc === 'deszcz' || c.moc === 'sztorm') && window.arrivedWeatherCards.has(w);
       });
    syncRainFx(rainActive);
}   

function openRowPreview(targetRowKey, clickedIdx) {
    if (!boardState) return;
    const rowNums = boardState[targetRowKey] || [];
    const rowCards = rowNums.map((n, idx) => {
        const ck = targetRowKey + '_' + idx;
        const effNum = (window.activeDecoySequences && window.activeDecoySequences.has(ck))
            ? window.activeDecoySequences.get(ck)
            : String(n);
        return cards.find(c => String(c.numer) === effNum);
    }).filter(Boolean);

    if (rowCards.length === 0) return;
    const targetIdx = Math.max(0, Math.min(rowCards.length - 1, clickedIdx));
    showPowiek(rowCards, targetIdx, 'row');
}

function renderRows(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const isP1 = isPlayer1Local;

    const renderRowCards = (rowKey, coords) => {
        const cardsInRowNumers = boardState[rowKey] || [];
        const count = cardsInRowNumers.length;

        const totalRowWidth = coords.w * scale;
        const cardH = coords.h * scale;
        const cardW = cardH * (180 / 240);

        let cardStep = cardW + (5 * scale);
        if (count * cardStep > totalRowWidth) {
            cardStep = (totalRowWidth - cardW) / (count - 1);
        }
        const occupiedWidth = (count > 0 ? (count - 1) * cardStep + cardW : 0);
        const startX = (totalRowWidth - occupiedWidth) / 2;

        let rowDiv = overlay.querySelector(`.row-container[data-row="${rowKey}"]`);
        if (!rowDiv) {
            rowDiv = document.createElement('div');
            rowDiv.className = 'row-container persistent';
            rowDiv.dataset.row = rowKey;
            rowDiv.style.position = 'absolute';
            overlay.appendChild(rowDiv);
        }
        rowDiv.style.left = `${coords.x * scale + boardLeft}px`;
        rowDiv.style.top = `${coords.y * scale + boardTop}px`;
        rowDiv.style.width = `${totalRowWidth}px`;
        rowDiv.style.height = `${cardH}px`;

        const isMelee = rowKey.endsWith('1');
        const isRanged = rowKey.endsWith('2');
        const isSiege = rowKey.endsWith('3');
        const isMySide = rowKey.startsWith(isP1 ? 'p1' : 'p2');
        let isValidRow = false;
        const isMyTurn = (currentTurn === window.socket.id);

        // Podświetlanie rzędów przy zagrywaniu karty
        if (window.proposedCard) {
            const pCard = window.proposedCard;

            // Logika walidacji rzędu
            const isWeather = ["mroz", "mgla", "deszcz", "sztorm", "niebo"].includes(pCard.moc);
            const isHornSpecial = (pCard.typ === 'specjalna' && pCard.moc === 'rog') || isSpecialSlotCard(pCard);
            const isPorz = (pCard.moc === 'porz' && typeof pCard.punkty !== 'number');      // Porzoga ogólna (specjalna)
            const isIporz = (pCard.moc === 'iporz');     // Porzoga rzędowa

            if (isPorz) {
                // Porzoga ogólna: aktywuje się na DOWOLNYM własnym rzędzie (jako trigger)
                isValidRow = isMySide;
            } else if (isIporz) {
                // Porzoga rzędowa (iporz): karta jednostki trafia na WŁASNY rząd o tej samej pozycji co karta
                // pozycja karty iporz determinuje dostępny rząd
                isValidRow = isMySide && (parseInt(rowKey.slice(-1)) === pCard.pozycja);
                // WYJĄTEK JASKIER/INNI Z ROGIEM JEDNOSTKI
            } else if (pCard.moc === 'rog_jednostki' || pCard.numer === '021' || pCard.numer === '522') {
                isValidRow = isMySide && (parseInt(rowKey.slice(-1)) === pCard.pozycja);
            }
            // Karty jednostek, szpiedzy, medyk itd.
            else if (!isWeather && !isHornSpecial) {
                const isSpy = (pCard.moc === 'szpieg');
                // Szpieg trafia na stronę przeciwnika, reszta na swoją
                const isTargetSide = isSpy ? !isMySide : isMySide;

                if (isTargetSide) {
                    if (pCard.pozycja === 1 && isMelee) isValidRow = true;
                    if (pCard.pozycja === 2 && isRanged) isValidRow = true;
                    if (pCard.pozycja === 3 && isSiege) isValidRow = true;
                    if (pCard.pozycja === 4 && (isMelee || isRanged)) isValidRow = true;

                    // Dowódca jako róg w rzędzie (specyficzne karty)
                    if (pCard.numer === "002" || pCard.moc === "rog") isValidRow = true;
                }
            }

            if (isMyTurn && isValidRow) {
                rowDiv.style.backgroundColor = (isPorz || isIporz || pCard.moc === 'porz')
                    ? 'rgba(180, 60, 30, 0.25)'
                    : 'rgba(199, 167, 110, 0.2)';
                rowDiv.style.cursor = 'pointer';
                rowDiv.onclick = (e) => {
                    e.stopPropagation();
                    const rowIdx = isMelee ? 1 : (isRanged ? 2 : 3);
                    confirmPlayProposed({ rowIdx });
                };
            } else {
                rowDiv.style.backgroundColor = 'transparent';
                rowDiv.style.cursor = 'default';
                rowDiv.onclick = null;
            }
        } else {
            rowDiv.style.backgroundColor = 'transparent';
            rowDiv.style.cursor = 'default';
            rowDiv.onclick = null;
        }

        // Czyszczenie rzędu (lub reconciliation)
        rowDiv.innerHTML = '';
        cardsInRowNumers.forEach((numer, i) => {
            const cardKey = `${rowKey}_${i}`;
            let effectiveNumer = String(numer);
            let isArrived = window.arrivedBoardCards.has(cardKey);

            // Jeśli trwa animacja manekina, w tym slocie wizualnie wciąż jest stara karta
            if (window.activeDecoySequences.has(cardKey)) {
                effectiveNumer = window.activeDecoySequences.get(cardKey);
                isArrived = true; // Stara karta jest już na planszy
            }

            const card = cards.find(c => c.numer === effectiveNumer);
            if (card) {
                const wrapper = document.createElement('div');
                wrapper.className = 'board-card-wrapper';
                // Jeśli karta jeszcze "leci", rezerwujemy miejsce, ale jest niewidzialna (idziemy na kompromis visibility: hidden)
                // Dodajemy unikalne ID placaholdera dla łatwego namierzania
                wrapper.id = `slot-placeholder-${cardKey}`;
                if (!isArrived) {
                    wrapper.style.visibility = 'hidden';
                }

                wrapper.style.position = 'absolute';
                wrapper.style.height = '100%';
                wrapper.style.width = `${cardW}px`;
                wrapper.style.left = `${startX + i * cardStep}px`;
                wrapper.style.zIndex = i + 1;
                wrapper.dataset.numer = card.numer;
                wrapper.dataset.side = rowKey.startsWith('p1') ? 'p1' : 'p2';
                wrapper.dataset.row = rowKey;

                const img = document.createElement('img');
                img.src = getCardImage(card);
                img.style.height = '100%';
                img.style.width = '100%';
                wrapper.appendChild(img);

                // Liczenie rzeczywistej siły karty (podgląd)
                let cardScore = card.punkty;
                if (!card.bohater && typeof card.punkty === 'number') {
                    const checkW = (t) => boardState.weather && boardState.weather.some(w => {
                        const wc = cards.find(c => String(c.numer) === String(w.split('-')[1]));
                        return wc && (wc.moc === t || (wc.moc === 'sztorm' && (t === 'mgla' || t === 'deszcz')));
                    });
                    const rowNum = parseInt(rowKey.slice(-1));
                    const isMyRow = rowKey.startsWith(isP1 ? 'p1' : 'p2');
                    const leaderObj = isMyRow ? playerLeaderObj : opponentLeaderObj;
                    const leaderBlocked = isMyRow ? playerLeaderBlocked : opponentLeaderBlocked;
                    const hasBran = leaderObj && String(leaderObj.numer) === '5001' && !leaderBlocked;

                    if ((rowNum === 1 && checkW('mroz')) || (rowNum === 2 && checkW('mgla')) || (rowNum === 3 && checkW('deszcz'))) {
                        if (card.punkty > 0) cardScore = hasBran ? Math.max(1, Math.floor(card.punkty / 2)) : 1;
                    }
                    // Więź: własny numer + partnerzy z summon
                    let bondCnt = 0;
                    if (card.moc === 'wiez') {
                        const bondIds = new Set([String(card.numer)]);
                        if (card.summon) {
                            card.summon.split(',').map(s => s.trim()).forEach(id => bondIds.add(String(id)));
                        }
                        bondCnt = cardsInRowNumers.filter(n => bondIds.has(String(n))).length;

                        const bKey = `${rowKey}_bond_${[...bondIds].sort().join('_')}`;
                        const isPending = window.pendingBondGroups && window.pendingBondGroups.has(bKey);
                        let effectiveCount = bondCnt;
                        if (isPending) {
                            const prevCount = (window.bondPreviousCounts && window.bondPreviousCounts[bKey]) || 1;
                            effectiveCount = (window.bondPreviousArrivedCards && window.bondPreviousArrivedCards.has(cardKey))
                                ? Math.max(1, prevCount)
                                : 1;
                        }

                        if (effectiveCount > 1) cardScore *= effectiveCount;
                    }
                    // Morale i Rogi
                    let moraleCnt = 0;
                    let unitHornCount = 0;
                    cardsInRowNumers.forEach(cn => {
                        const co = cards.find(c => String(c.numer) === String(cn));
                        if (co) {
                            if (co.moc === 'morale') moraleCnt++;
                            if (!co.bohater && co.moc === 'rog') unitHornCount++;
                        }
                    });
                    const mBuff = (card.moc === 'morale') ? (moraleCnt - 1) : moraleCnt;
                    if (mBuff > 0) cardScore += mBuff;
                    const sSlot = boardState[rowKey.substring(0, 2) + 'S' + rowKey.slice(-1)];
                    const specialSlotHorn = sSlot && cards.find(c => String(c.numer) === String(sSlot))?.moc === 'rog';
                    const receivesHorn = specialSlotHorn || (card.moc === 'rog' ? unitHornCount > 1 : unitHornCount > 0);
                    if (receivesHorn) {
                        cardScore *= 2;
                    }
                }

                addCardPointsOverlay(wrapper, card, cardW, cardH, cardScore);

                // Obsługa manekina (tylko na swoje karty nie-bohaterów, wyłączając specjalne 000-008)
                const EXCLUDED_DECOY = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
                const isManekinTargetValid = window.proposedCard &&
                    window.proposedCard.moc === 'manek' &&
                    !card.bohater &&
                    !EXCLUDED_DECOY.includes(String(card.numer)) &&
                    rowKey.startsWith(isP1 ? 'p1' : 'p2');

                if (isManekinTargetValid) {
                    wrapper.style.cursor = 'pointer';
                    wrapper.style.filter = 'brightness(1.5) drop-shadow(0 0 10px #c7a76e)';
                    wrapper.onclick = (e) => {
                        e.stopPropagation();
                        if (isProcessingMove) return;
                        confirmPlayProposed({ targetCardNumer: card.numer, targetRow: rowKey });
                    };
                } else if (isMyTurn && isValidRow && window.proposedCard) {
                    wrapper.style.cursor = 'pointer';
                    wrapper.onclick = (e) => {
                        e.stopPropagation();
                        const rowIdx = isMelee ? 1 : (isRanged ? 2 : 3);
                        confirmPlayProposed({ rowIdx });
                    };
                } else {
                    wrapper.style.cursor = 'pointer';
                    wrapper.onclick = (e) => {
                        e.stopPropagation();
                        openRowPreview(rowKey, i);
                    };
                }

                wrapper.oncontextmenu = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openRowPreview(rowKey, i);
                };

                // Hover effect (blokowany podczas animacji manekina)
                wrapper.onmouseenter = () => {
                    if (window.activeDecoySequences.has(cardKey)) return;
                    wrapper.style.zIndex = '5000';
                    wrapper.style.transform = 'translateY(-15%)';
                    wrapper.style.boxShadow = `0 0 ${15 * scale}px #c7a76e`;
                };
                wrapper.onmouseleave = () => {
                    wrapper.style.zIndex = i + 1;
                    wrapper.style.transform = 'none';
                    wrapper.style.boxShadow = 'none';
                };

                rowDiv.appendChild(wrapper);
            }
        });
    };

    const renderSpecialSlot = (rowIdx, sidePrefix, yCoord) => {
        let slot = overlay.querySelector(`#special-slot-${sidePrefix}-${rowIdx}`);
        if (!slot) {
            slot = document.createElement('div');
            slot.id = `special-slot-${sidePrefix}-${rowIdx}`;
            slot.style.position = 'absolute';
            overlay.appendChild(slot);
        }
        slot.style.left = `${1182 * scale + boardLeft}px`;
        slot.style.top = `${yCoord * scale + boardTop}px`;
        slot.style.width = `${179 * scale}px`;
        slot.style.height = `${239 * scale}px`;

        const num = boardState[`${sidePrefix}S${rowIdx}`];
        const isSlotEmpty = !num;

        const isMyTurn = (currentTurn === window.socket.id);
        if (isMyTurn && window.proposedCard && isSpecialSlotCard(window.proposedCard) && sidePrefix === (isP1 ? 'p1' : 'p2') && isSlotEmpty) {
            slot.style.backgroundColor = 'rgba(199, 167, 110, 0.4)';
            slot.style.cursor = 'pointer';
            slot.onclick = (e) => {
                e.stopPropagation();
                confirmPlayProposed({ rowIdx: rowIdx, isSpecial: true });
            };
        } else {
            slot.style.backgroundColor = 'transparent';
            slot.style.cursor = 'default';
            slot.onclick = null;
        }

        slot.innerHTML = '';
        if (num) {
            const card = cards.find(c => String(c.numer) === String(num));
            if (card) {
                const img = document.createElement('img');
                img.src = getCardImage(card);
                img.style.width = '100%';
                img.style.height = '100%';
                slot.appendChild(img);

                slot.style.cursor = 'pointer';
                const showSpecialSlot = (e) => {
                    e.stopPropagation();
                    if (e.type === 'contextmenu') e.preventDefault();
                    showPowiek([card], 0, 'row');
                };
                slot.onclick = showSpecialSlot;
                slot.oncontextmenu = showSpecialSlot;
            }
        }
    };

    if (isP1) {
        renderRowCards('p2R3', rowCoords.opp3);
        renderRowCards('p2R2', rowCoords.opp2);
        renderRowCards('p2R1', rowCoords.opp1);
        renderRowCards('p1R1', rowCoords.self1);
        renderRowCards('p1R2', rowCoords.self2);
        renderRowCards('p1R3', rowCoords.self3);

        renderSpecialSlot(3, 'p2', 29);
        renderSpecialSlot(2, 'p2', 294);
        renderSpecialSlot(1, 'p2', 565);
        renderSpecialSlot(1, 'p1', 863);
        renderSpecialSlot(2, 'p1', 1129);
        renderSpecialSlot(3, 'p1', 1407);
    } else {
        renderRowCards('p1R3', rowCoords.opp3);
        renderRowCards('p1R2', rowCoords.opp2);
        renderRowCards('p1R1', rowCoords.opp1);
        renderRowCards('p2R1', rowCoords.self1);
        renderRowCards('p2R2', rowCoords.self2);
        renderRowCards('p2R3', rowCoords.self3);

        renderSpecialSlot(3, 'p1', 29);
        renderSpecialSlot(2, 'p1', 294);
        renderSpecialSlot(1, 'p1', 565);
        renderSpecialSlot(1, 'p2', 863);
        renderSpecialSlot(2, 'p2', 1129);
        renderSpecialSlot(3, 'p2', 1407);
    }
}

function renderPiles(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const renderPileGroup = (x, y, count, factionId, isOpponent) => {
        const reverseSrc = `assets/asety/${(factionInfo[factionId || '1'] || factionInfo["1"]).reverse}`;
        for (let i = 0; i < count; i++) {
            const pile = document.createElement('img');
            pile.src = reverseSrc;
            pile.style.position = 'absolute';
            pile.style.left = `${(x - i) * scale + boardLeft}px`;
            pile.style.top = `${(y - i) * scale + boardTop}px`;
            pile.style.width = `${175 * scale}px`;
            pile.style.height = `${300 * scale}px`;
            pile.style.zIndex = 100 + i;
            overlay.appendChild(pile);

            if (i === count - 1 && !isOpponent) {
                pile.style.cursor = 'pointer';
                pile.oncontextmenu = (e) => {
                    e.preventDefault();
                    if (window.showPowiek) window.showPowiek(drawPile, 0, 'game');
                };
            }
        }

        // Overlay licznika
        const boxX = isOpponent ? 3484 : 3493;
        const boxY = isOpponent ? 358 : 1901;
        const boxW = isOpponent ? 99 : 98;
        const boxH = isOpponent ? 74 : 73;

        const box = document.createElement('div');
        box.style.position = 'absolute';
        box.style.left = `${boxX * scale + boardLeft}px`;
        box.style.top = `${boxY * scale + boardTop}px`;
        box.style.width = `${boxW * scale}px`;
        box.style.height = `${boxH * scale}px`;
        box.style.backgroundColor = 'rgba(0, 0, 0, 0.95)';
        box.style.display = 'flex';
        box.style.justifyContent = 'center';
        box.style.alignItems = 'center';
        box.style.zIndex = 200;

        const countText = document.createElement('div');
        box.appendChild(countText);
        countText.style.color = '#c7a76e';
        countText.style.fontSize = `${boxH * 0.5 * scale}px`;
        countText.style.fontFamily = 'PFDinTextCondPro-Bold, sans-serif';
        countText.textContent = count;
        overlay.appendChild(box);
    };

    renderPileGroup(3459, 1656, drawPile.length, window.playerFaction, false);
    renderPileGroup(3459, 132, opponentDeckCount, window.opponentFaction, true);
}

const crownImgs = {};
['bkorona', 'rkorona'].forEach(n => {
    const i = new Image();
    i.src = `assets/asety/${n}.webp`;
    i.onload = () => { if (window.socket) renderAll(currentNick); };
    crownImgs[n] = i;
});

function renderLeaders(overlay) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const createLeader = (leaderObj, x, y, isOpponent) => {
        if (!leaderObj || (!isOpponent && !window.leaderAnimated) || (isOpponent && !window.opponentLeaderAnimated)) return;
        const img = document.createElement('img');
        img.src = getCardImage(leaderObj);
        img.style.position = 'absolute';
        img.style.left = `${x * scale + boardLeft}px`;
        img.style.top = `${y * scale + boardTop}px`;
        img.style.width = `${180 * scale}px`;
        img.style.height = `${240 * scale}px`;
        img.style.cursor = 'pointer';

        const used = isOpponent ? opponentLeaderUsed : playerLeaderUsed;
        const blocked = isOpponent ? opponentLeaderBlocked : playerLeaderBlocked;
        const isMyTurn = (currentTurn === window.socket.id);
        const noLeader = !!(used || blocked);
        const canUse = !isOpponent && isMyTurn && !noLeader && (window.cachedLeaderCanUse === true);

        // brak karty (użyty / zablokowany) = wyszarzenie, bez korony szary król tu je
        img.style.filter = noLeader ? 'grayscale(60%) brightness(0.7)' : 'none';

        // korona: brak = tura przeciwnika, rkorona = mam, ale nie mogę użyć, bkorona = mogę użyć
        const turnOfOwner = isOpponent ? (!!currentTurn && !isMyTurn) : isMyTurn;
                if (!noLeader && turnOfOwner && window.gameStarted && window.mulliganFinished) {
            const crownPos = isOpponent ? { x: 506, y: 250 } : { x: 506, y: 1755 };
            const isBlue = isOpponent ? true : canUse;
            const ci = crownImgs[isBlue ? 'bkorona' : 'rkorona'];
            if (ci.complete && ci.naturalWidth > 0) {
                const crown = document.createElement('img');
                crown.src = ci.src;
                crown.style.position = 'absolute';
                crown.style.left = `${crownPos.x * scale + boardLeft}px`;
                crown.style.top = `${crownPos.y * scale + boardTop}px`;
                crown.style.width = `${(ci.naturalWidth / 0.5) * scale}px`;
                crown.style.height = `${(ci.naturalHeight / 0.5) * scale}px`;
                crown.style.pointerEvents = 'none';
                overlay.appendChild(crown);
            }
        }

        img.oncontextmenu = (e) => {
            e.preventDefault();
            if (window.showPowiek) window.showPowiek([leaderObj], 0, 'game');
        };

        img.onclick = (e) => {
            e.stopPropagation();
            if (isOpponent || !canUse) {
                showPowiek([leaderObj], 0, 'game');
                return;
            }
            if (isMedicPending) return;
            if (window.proposedCard === leaderObj) {
                window.proposedCard = null;
                window.lastProposedStartRect = null;
            } else {
                const rect = img.getBoundingClientRect();
                window.lastProposedStartRect = {
                    left: rect.left, top: rect.top, width: rect.width, height: rect.height
                };
                window.proposedCard = leaderObj;
            }
            renderAll(currentNick);
        };

        if (window.proposedCard === leaderObj) {
            img.style.visibility = 'hidden';
            img.style.pointerEvents = 'none';
        } else {
            img.style.visibility = 'visible';
            img.style.pointerEvents = 'auto';
        }

        overlay.appendChild(img);
    };
    createLeader(playerLeaderObj, 286, 1679, false);
    createLeader(opponentLeaderObj, 286, 174, true);
}

// ========================================
// PRZYCISK PASOWANIA + NAPIS "Pas"
// ========================================
const PASS_HOLD_MS = 1000; // Zmniejszono czas trzymania spacji do 1 sekundy (1000 ms)
const PASS_BTN = { x: 243, y: 1219, w: 869 - 243, h: 1302 - 1219 };
// pozycje sum punktów (z renderScores) i parametry napisu "Pas"
const PASS_IND = { x: 907, oppTotalY: 663, myTotalY: 1467, totalHalfH: 35, gap: 58, textH: 68 };

let passHoldStart = null;
let passHoldRaf = null;
let passSending = false;

function canPassNow() {
    return !!(window.socket && window.gameStarted && window.mulliganFinished &&
        !playerPassed && currentTurn === window.socket.id &&
        !window.isPowiekOpen && !isMulliganActive);
}

function ensurePassStyles() {
    if (document.getElementById('pass-ui-styles')) return;
    const st = document.createElement('style');
    st.id = 'pass-ui-styles';
    st.textContent = `
        #pass-button { position:absolute; z-index:1200; box-sizing:border-box; cursor:pointer;
            background:transparent; user-select:none; }
        #pass-button .pass-btn-inner { position:relative; width:100%; height:100%;
            background:#000009; overflow:hidden; }
        #pass-button .pass-btn-fill { position:absolute; left:0; top:0; height:100%; width:0%;
            background:linear-gradient(90deg, rgba(255,255,255,0.04), rgba(255,255,255,0.18));
            pointer-events:none; }
        #pass-button .pass-btn-text { position:absolute; inset:0; display:flex; align-items:center;
            justify-content:center; white-space:nowrap; font-family:'PFDinTextCondPro', sans-serif;
            pointer-events:none; }
        .pass-indicator { position:absolute; z-index:900; display:none; align-items:center;
            justify-content:center; pointer-events:none; transform:translate(-50%,-50%); }
        .pass-indicator .pass-glow { position:absolute; inset:0;
            background:radial-gradient(ellipse closest-side, rgba(207, 182, 132, 0.43) 0%, rgba(207,182,132,0) 100%);
            animation:pas-pulse 3s linear infinite; }
        .pass-indicator .pass-text { position:relative; color:#cfb684; line-height:1;
            font-family:'PFDinTextCondPro-Bold', sans-serif; white-space:nowrap; }
        /* 0.5s pojawienie, 1s trwa, 0.5s zanik, 2s przerwy = 4s */
        @keyframes pas-pulse {
            0%     { opacity:0; }
            12.5%  { opacity:1; }
            37.5%  { opacity:1; }
            50%    { opacity:0; }
            100%   { opacity:0; }
        }`;
    document.head.appendChild(st);
}

function setPassFill(p) {
    const f = document.querySelector('#pass-button .pass-btn-fill');
    if (f) f.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`;
}

function cancelPassHold() {
    passHoldStart = null;
    if (passHoldRaf) { cancelAnimationFrame(passHoldRaf); passHoldRaf = null; }
    setPassFill(0);
}

function doPass() {
    if (!canPassNow() || passSending) return;
    passSending = true;
    setTimeout(() => { passSending = false; }, 1500);
    window.proposedCard = null;
    window.socket.emit('pass-turn', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
    renderAll(currentNick);
}

function startPassHold() {
    if (passHoldStart !== null) return;
    passHoldStart = performance.now();
    const tick = (now) => {
        if (passHoldStart === null) return;
        if (!canPassNow()) { cancelPassHold(); return; }
        const p = Math.min(1, (now - passHoldStart) / PASS_HOLD_MS);
        setPassFill(p);
        if (p >= 1) {
            cancelPassHold();
            doPass();
            return;
        }
        passHoldRaf = requestAnimationFrame(tick);
    };
    passHoldRaf = requestAnimationFrame(tick);
}

window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    if (!canPassNow() || getIsShowing()) return;   // przy banerze spacja je pomija
    e.preventDefault();
    if (!e.repeat) startPassHold();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') cancelPassHold(); });
window.addEventListener('blur', cancelPassHold);

function renderPassButton(overlay) {
    ensurePassStyles();
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    let btn = overlay.querySelector('#pass-button');
    if (!btn) {
        btn = document.createElement('div');
        btn.id = 'pass-button';
        btn.className = 'persistent';
        btn.innerHTML = `
            <div class="pass-btn-inner">
                <div class="pass-btn-fill"></div>
                <div class="pass-btn-text">
                    <span style="color:#beab89">[SPACJA]</span>&nbsp;
                    <span style="color:#ffffff">[PRZYTRZYMAJ]</span>&nbsp;
                    <span style="color:#b4753d">Spasuj</span>
                </div>
            </div>`;
        btn.onclick = (e) => { e.stopPropagation(); doPass(); };   // myszka = od razu
        overlay.appendChild(btn);
    }

    const show = canPassNow();
    btn.style.display = show ? 'block' : 'none';
    if (!show) { cancelPassHold(); return; }

    const border = Math.max(1, 2 * scale);
    const gap = 4 * scale;
    btn.style.left = `${PASS_BTN.x * scale + boardLeft}px`;
    btn.style.top = `${PASS_BTN.y * scale + boardTop}px`;
    btn.style.width = `${PASS_BTN.w * scale}px`;
    btn.style.height = `${PASS_BTN.h * scale}px`;
    btn.style.border = `${border}px solid #000009`;   // ramka = kolor wypełnienia
    btn.style.padding = `${gap}px`;                    // 4px przezroczystej przerwy

    const text = btn.querySelector('.pass-btn-text');
    text.style.fontSize = `${45 * scale}px`;
    text.style.letterSpacing = `${0.2 * scale}px`;
}

function renderPassIndicators(overlay) {
    ensurePassStyles();
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const make = (id, show, centerY) => {
        let el = overlay.querySelector('#' + id);
        if (!el) {
            el = document.createElement('div');
            el.id = id;
            el.className = 'persistent pass-indicator';
            el.innerHTML = `<div class="pass-glow"></div><div class="pass-text">${t('game.pass')}</div>`;
            overlay.appendChild(el);
        }
        el.style.display = show ? 'flex' : 'none';
        el.style.left = `${PASS_IND.x * scale + boardLeft}px`;
        el.style.top = `${centerY * scale + boardTop}px`;
        el.style.width = `${480 * scale}px`;     // promień 240 px
        el.style.height = `${100 * scale}px`;    // promień 50 px
        const passText = el.querySelector('.pass-text');
        const sh = Math.max(1, scale);
        passText.style.fontSize = `${68 * scale}px`;
        passText.style.letterSpacing = `${0.2 * scale}px`;
        passText.style.textShadow = `${sh}px ${sh}px 0 #000`;
    };

    // Gracz (my): napis "Pas" nad sumą pk
    //   dolna krawędź napisu = górna krawędź sumy pk − gap
    //   górna krawędź sumy pk = myTotalY − totalHalfH
    //   środek napisu (element z transform:-50%) = myTotalY − totalHalfH − gap − textH/2
    const myY = PASS_IND.myTotalY - PASS_IND.totalHalfH - PASS_IND.gap - PASS_IND.textH / 2;

    // Przeciwnik (opp): napis "Pas" pod sumą pk
    //   górna krawędź napisu = dolna krawędź sumy pk + gap
    //   dolna krawędź sumy pk = oppTotalY + totalHalfH
    //   środek napisu = oppTotalY + totalHalfH + gap + textH/2
    const oppY = PASS_IND.oppTotalY + PASS_IND.totalHalfH + PASS_IND.gap + PASS_IND.textH / 2;

    make('pass-indicator-me', playerPassed, myY);
    make('pass-indicator-opp', opponentPassed, oppY);
}


function collectCardsOnBoardDOM(isOpponent, keptCard) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const boardCards = [];
    let keptExcluded = false;
    document.querySelectorAll('.board-card-wrapper').forEach(w => {
        const side = w.dataset.side;
        const isActuallyOpponent = (isPlayer1Local && side === 'p2') || (!isPlayer1Local && side === 'p1');
        if (isActuallyOpponent === isOpponent) {
            const cardRow = w.dataset.row || (w.parentElement && w.parentElement.dataset.row);
            if (keptCard && !keptExcluded && String(w.dataset.numer) === String(keptCard.numer) && cardRow === keptCard.row) {
                keptExcluded = true;
                return;
            }
            const rect = w.getBoundingClientRect();
            const cardObj = cards.find(c => c.numer === w.dataset.numer);
            if (cardObj) {
                boardCards.push({
                    card: cardObj,
                    elementId: w.id,
                    el: w,
                    row: cardRow,
                    currentPos4K: {
                        x: (rect.left - boardLeft) / scale,
                        y: (rect.top - boardTop) / scale
                    }
                });
            }
        }
    });
    return boardCards;
}

function collectWeatherCardsDOM() {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const boardLeft = (window.innerWidth - 3840 * scale) / 2;
    const boardTop = (window.innerHeight - 2160 * scale) / 2;

    const weatherCards = [];
    document.querySelectorAll('.weather-card-wrapper').forEach(w => {
        const rect = w.getBoundingClientRect();
        const cardObj = cards.find(c => String(c.numer) === String(w.dataset.numer));
        if (cardObj) {
            weatherCards.push({
                card: cardObj,
                wstr: w.dataset.wstr,
                currentPos4K: {
                    x: (rect.left - boardLeft) / scale,
                    y: (rect.top - boardTop) / scale
                }
            });
        }
    });
    return weatherCards;
}

function handleRoundEnd(data) {
    const { roundResult, p1Lives, p2Lives } = data;

    // Play win/draw sounds
    if (window.playSound) {
        if (roundResult === 'draw') {
            window.playSound('remisRundaSound');
        } else if (roundResult === (isPlayer1Local ? 'p1' : 'p2')) {
            window.playSound('winRundaSound');
        } else {
            window.playSound('przeciwnikWygralSound');
        }
    }
    const winner = roundResult;

    const myKept = data.monstersKept && (isPlayer1Local ? data.monstersKept.p1 : data.monstersKept.p2);
    const oppKept = data.monstersKept && (isPlayer1Local ? data.monstersKept.p2 : data.monstersKept.p1);

    const myBoardCards = collectCardsOnBoardDOM(false, myKept);
    const oppBoardCards = collectCardsOnBoardDOM(true, oppKept);

    let bannerCode = 't24'; // remis
        if (roundResult === 'draw') {
           bannerCode = 't24';
        } else if (roundResult === (isPlayer1Local ? 'p1' : 'p2')) {
            bannerCode = 't23'; // wygrana
        } else {
            bannerCode = 't22'; // przegrana
        }

    // Jeśli to wygrana dzięki Nilfgaardowi (zamiast remisu)
    const isMyNilfWin = data.nilfgaardDrawWin && (isPlayer1Local ? data.nilfgaardDrawWin.p1 : data.nilfgaardDrawWin.p2);
    const isOppNilfWin = data.nilfgaardDrawWin && (isPlayer1Local ? data.nilfgaardDrawWin.p2 : data.nilfgaardDrawWin.p1);

    const showRoundResultBanner = () => {
        showPrzejscie(bannerCode, {
            onFinish: () => {
                playerLives = isPlayer1Local ? p1Lives : p2Lives;
                opponentLives = isPlayer1Local ? p2Lives : p1Lives;
                renderAll(currentNick);
            }
        });
    };

    if (isMyNilfWin || isOppNilfWin) {
        showPrzejscie('t12', {
            onFinish: () => {
                showRoundResultBanner();
            }
        });
    } else {
        showRoundResultBanner();
    }

    const myGYPos = { x: 3110, y: 1682 };
    const oppGYPos = { x: 3110, y: 168 };

    animateBoardToGraveyard(myBoardCards, myGYPos, () => {
        if (playerGraveyard) playerGraveyard.push(...myBoardCards.map(c => c.card));
        if (!window.arrivedBoardCards) window.arrivedBoardCards = new Set();
        window.arrivedBoardCards.clear(); // Czyścimy po Round End
        if (window.pendingBondGroups) window.pendingBondGroups.clear();
        window.bondPreviousCounts = {};
        window.bondPreviousArrivedCards = new Set();
        if (myKept) {
            window.arrivedBoardCards.add(`${myKept.row}_0`);
        }
        if (oppKept) {
            window.arrivedBoardCards.add(`${oppKept.row}_0`);
        }
        renderAll(currentNick);
    });
    animateBoardToGraveyard(oppBoardCards, oppGYPos, () => {
        if (opponentGraveyard) opponentGraveyard.push(...oppBoardCards.map(c => c.card));
        renderAll(currentNick);
    });
}

function syncHand(serverHandNums) {
    const newHand = [];
    serverHandNums.forEach(num => {
        const existingCard = playerHand.find(c => c.numer === String(num));
        if (existingCard) {
            newHand.push(existingCard);
            playerHand = playerHand.filter(c => c !== existingCard);
        } else {
            const cardData = cards.find(c => c.numer === String(num));
            if (cardData) {
                newHand.push({ ...cardData, _id: Math.random() });
            }
        }
    });
    playerHand = newHand;
    playerHand.forEach(c => window.arrivedCards.add(c));
    sortHand();
    renderHand();
}

/**
 * Tworzy element karty do animacji (identyczny jak w animacje.js ale bez zliczania).
 */
function createAnimationCardElement(card, w4K, h4K, isLarge = false, isOpponent = false) {
    const scale = Math.min(window.innerWidth / 3840, window.innerHeight / 2160);
    const wrapper = document.createElement('div');
    wrapper.className = 'moving-card-muster';
    wrapper.style.width = `${w4K * scale}px`;
    wrapper.style.height = `${h4K * scale}px`;
    wrapper.style.position = 'relative';

    if (isLarge) {
        const factionId = (isOpponent ? window.opponentFaction : window.playerFaction) || '1';
        wrapper.innerHTML = renderCardHTML(card, { playerFaction: factionId, isLargeView: true });
        // Dopasowanie czcionek
        const content = wrapper.querySelector('.card-content');
        if (content) {
            content.style.width = '100%';
            content.style.height = '100%';
            const points = content.querySelector('.points');
            if (points) points.style.fontSize = (h4K * scale * 0.1) + 'px';
            const name = content.querySelector('.name');
            if (name) name.style.fontSize = (h4K * scale * 0.044) + 'px';
            const desc = content.querySelector('.description');
            if (desc) {
                desc.style.display = 'block';
                desc.style.fontSize = (h4K * scale * 0.0363) + 'px';
            }
        }
    } else {
        const img = document.createElement('img');
        img.src = getCardImage(card);
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.display = 'block';
        wrapper.appendChild(img);
        addCardPointsOverlay(wrapper, card, w4K * scale, h4K * scale);
    }
    return wrapper;
}

// ========================================
// EKRAN KOŃCOWY GRY
// ========================================
function showEndGameScreen(gameResult, myNick, oppNick) {
    if (document.getElementById('end-game-screen')) return;

    let localResult;
    if (gameResult === 'draw') {
        localResult = 'draw';
    } else if (gameResult === (isPlayer1Local ? 'p1' : 'p2')) {
        localResult = 'win';
    } else {
        localResult = 'loss';
    }

    const soundMap = { win: 'winGraSound', loss: 'lossGraSound', draw: 'remisGraSound' };
    if (window.playSound) window.playSound(soundMap[localResult]);

    const screen = document.createElement('div');
    screen.id = 'end-game-screen';
    screen.style.cssText = `
        position: fixed; inset: 0; z-index: 99000;
        pointer-events: auto; overflow: hidden;
        background: rgba(0, 0, 0, 0.95);
        backdrop-filter: grayscale(0.5);
        -webkit-backdrop-filter: grayscale(0.5);
        animation: endScreenFadeIn 0.8s ease forwards;
    `;

    // Ustawienie na body, by omijać inne kontenery
    document.body.appendChild(screen);

    const inner = document.createElement('div');
    inner.id = 'end-game-inner';
    inner.style.cssText = `
        position: absolute;
        width: 3840px; height: 2160px;
        transform-origin: left top;
    `;
    screen.appendChild(inner);

    const updateScale = () => {
        const innerEl = document.getElementById('end-game-inner');
        if (!innerEl) {
            window.removeEventListener('resize', updateScale);
            return;
        }
        const GUI_WIDTH = 3840;
        const GUI_HEIGHT = 2160;
        const scale = Math.min(window.innerWidth / GUI_WIDTH, window.innerHeight / GUI_HEIGHT);
        const boardLeft = (window.innerWidth - GUI_WIDTH * scale) / 2;
        const boardTop = (window.innerHeight - GUI_HEIGHT * scale) / 2;

        innerEl.style.left = boardLeft + 'px';
        innerEl.style.top = boardTop + 'px';
        innerEl.style.transform = `scale(${scale})`;
    };
    window.addEventListener('resize', updateScale);
    updateScale();

    const resultImgSrc = localResult === 'win' ? 'assets/asety/win.webp'
        : localResult === 'loss' ? 'assets/asety/lost.webp'
            : 'assets/asety/remis.webp';

    const resultImg = document.createElement('img');
    resultImg.src = resultImgSrc;
    resultImg.style.cssText = `
        position: absolute;
        left: 924px; top: 292px;
        animation: endImgPop 0.5s 0.3s ease backwards;
    `;
    inner.appendChild(resultImg);

    const resultTextMap = {
        win: { text: t('game.results.win'), color: '#d19c59' },
        loss: { text: t('game.results.loss'), color: '#9b2424' },
        draw: { text: t('game.results.draw'), color: '#7b7b7b' }
    };
    const rtInfo = resultTextMap[localResult];
    const resultText = document.createElement('div');
    resultText.style.cssText = `
        position: absolute;
        left: 0; width: 3840px; text-align: center;
        top: 835px;
        font-family: 'PFDinTextCondPro-Bold', sans-serif;
        font-size: 96px;
        color: ${rtInfo.color};
        text-shadow: 0 0 40px ${rtInfo.color}88, 0 4px 12px #000;
        letter-spacing: 6px;
        animation: endTextSlide 0.6s 0.5s ease backwards;
    `;
    resultText.textContent = rtInfo.text;
    inner.appendChild(resultText);

    const tableDiv = document.createElement('div');
    tableDiv.style.cssText = `
        position: absolute;
        left: 0; top: 0; width: 3840px; height: 2160px;
        font-family: 'PFDinTextCondPro', sans-serif;
        animation: endTableFade 0.7s 0.7s ease backwards;
    `;
    inner.appendChild(tableDiv);

    const fontNormal = "'PFDinTextCondPro', sans-serif";
    const fontBold = "'PFDinTextCondPro-Bold', sans-serif";

    const renderTableText = (text, xCent, yCent, color, size, align = 'center', customFontFam = fontNormal) => {
        const d = document.createElement('div');
        d.style.cssText = `
            position: absolute;
            left: 0; top: ${yCent}px;
            width: 3840px; text-align: left;
            font-family: ${customFontFam};
            font-size: ${size}px;
            color: ${color};
        `;

        const innerSpan = document.createElement('span');
        innerSpan.textContent = text;
        innerSpan.style.position = 'absolute';

        if (align === 'center') {
            innerSpan.style.left = `${xCent}px`;
            innerSpan.style.transform = 'translate(-50%, -50%)';
        } else if (align === 'right') {
            innerSpan.style.right = `${3840 - xCent}px`;
            innerSpan.style.transform = 'translate(0, -50%)';
        }

        d.appendChild(innerSpan);
        tableDiv.appendChild(d);
    };

    const headerY = 1262;
    renderTableText(t('game.results.round', { number: 1 }), 1477, headerY, '#736f6f', 38, 'center');
    renderTableText(t('game.results.round', { number: 2 }), 1949, headerY, '#736f6f', 38, 'center');
    renderTableText(t('game.results.round', { number: 3 }), 2422, headerY, '#736f6f', 38, 'center');

    const myY = 1417;
    renderTableText(myNick, 1100, myY, '#c29f5a', 45, 'right', fontBold);

    const oppY = 1574;
    renderTableText(oppNick, 1100, oppY, '#c29f5a', 45, 'right', fontBold);

    const getScoreColor = (myScore, oppScore, isMe) => {
        const myR = myScore ?? 0;
        const oppR = oppScore ?? 0;
        if (myR > oppR) return isMe ? '#e6b552' : '#cdcccc';
        if (myR < oppR) return isMe ? '#cdcccc' : '#e6b552';
        return '#cdcccc';
    };

    [1477, 1949, 2422].forEach((xVal, index) => {
        const rd = roundScoresHistory[index];
        let myVal = '—', oppVal = '—';
        let myColor = '#736f6f', oppColor = '#736f6f';

        if (rd !== undefined) {
            myVal = String(rd.myScore);
            oppVal = String(rd.oppScore);
            myColor = getScoreColor(rd.myScore, rd.oppScore, true);
            oppColor = getScoreColor(rd.myScore, rd.oppScore, false);
        }

        renderTableText(myVal, xVal, myY, myColor, 50, 'center');
        renderTableText(oppVal, xVal, oppY, oppColor, 50, 'center');
    });

    const btnContainer = document.createElement('div');
    btnContainer.style.cssText = `
        position: absolute;
        top: 1750px;
        left: 0; width: 3840px;
        display: flex; gap: 60px;
        justify-content: center; align-items: center;
    `;
    inner.appendChild(btnContainer);

    const makeBtn = (label, onClick, isPrimary = false) => {
        const btn = document.createElement('button');
        btn.style.cssText = `
            font-family: 'PFDinTextCondPro-Bold', sans-serif;
            font-size: 40px;
            color: ${isPrimary ? '#1a1108' : '#c7a76e'};
            background: ${isPrimary ? 'linear-gradient(135deg, #d4a74a, #a0782a)' : 'rgba(10, 8, 4, 0.85)'};
            border: 2px solid ${isPrimary ? '#e8c060' : '#7d6a45'};
            border-radius: 8px;
            padding: 20px 60px;
            cursor: pointer;
            letter-spacing: 2px;
            text-transform: uppercase;
            box-shadow: 0 6px 24px rgba(0,0,0,0.6), ${isPrimary ? 'inset 0 1px 0 rgba(255,220,120,0.3)' : ''};
            transition: transform 0.15s ease, filter 0.15s ease;
        `;
        btn.textContent = label;
        btn.onmouseenter = () => { btn.style.transform = 'scale(1.05)'; btn.style.filter = 'brightness(1.2)'; };
        btn.onmouseleave = () => { btn.style.transform = 'scale(1)'; btn.style.filter = 'brightness(1)'; };
        btn.onclick = onClick;
        return btn;
    };

    const rematchBtn = makeBtn(t('game.results.rematch'), () => {
        rematchBtn.disabled = true;
        rematchBtn.style.opacity = '0.6';
        rematchBtn.textContent = t('game.results.waiting');
        window.socket.emit('request-rematch', { gameCode: gameCodeLocal, isPlayer1: isPlayer1Local });
    }, true);

    const lobbyBtn = makeBtn(t('game.results.backToLobby'), () => {
        window.location.href = 'https://gwent-1vs1.uk';
    }, false);

    btnContainer.appendChild(lobbyBtn);
    btnContainer.appendChild(rematchBtn);

    if (window.socket) {
        window.socket.once('opponent-wants-rematch', () => {
            const notice = document.createElement('div');
            notice.style.cssText = `
                position: absolute; top: 1880px;
                left: 0; width: 3840px; text-align: center;
                color: #c29f5a; font-family: 'PFDinTextCondPro-Bold', sans-serif;
                font-size: 36px; letter-spacing: 2px;
                text-shadow: 0 2px 4px #000;
                animation: endTextSlide 0.4s ease backwards;
            `;
            notice.textContent = t('game.results.opponentWantsRematch');
            inner.appendChild(notice);
        });
        window.socket.once('ended-lobby-closed', () => {
            rematchBtn.disabled = true;
            rematchBtn.style.opacity = '0.45';
            rematchBtn.style.cursor = 'not-allowed';
        });
    }

    if (!document.getElementById('end-screen-keyframes')) {
        const style = document.createElement('style');
        style.id = 'end-screen-keyframes';
        style.textContent = `
            @keyframes endScreenFadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes endImgPop { from { opacity: 0; transform: scale(0.7); } to { opacity: 1; transform: scale(1); } }
            @keyframes endTextSlide { from { opacity: 0; transform: translateY(40px); } to { opacity: 1; transform: translateY(0); } }
            @keyframes endTableFade { from { opacity: 0; transform: translateY(25px); } to { opacity: 1; transform: translateY(0); } }
        `;
        document.head.appendChild(style);
    }
}

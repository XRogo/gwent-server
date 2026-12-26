const fs = require('fs');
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

// Wczytywanie kart używanych przez backend do zliczania punktów
let cards = [];
try {
    let cardsSource = fs.readFileSync(__dirname + '/public/tryby/klasyczny_gwint/cards.js', 'utf8');
    cardsSource = cardsSource.replace('export default cards;', 'return cards;');
    const getCards = new Function(cardsSource);
    cards = getCards();
    const polishLocale = JSON.parse(fs.readFileSync(
        __dirname + '/public/tryby/klasyczny_gwint/locales/pl.json',
        'utf8'
    ));
    cards.forEach(card => {
        const name = polishLocale.cards && polishLocale.cards[`n${card.numer}`];
        const description = polishLocale.cards && polishLocale.cards[`o${card.numer}`];
        if (typeof name !== 'string' || typeof description !== 'string') {
            throw new Error(`Missing Polish card text for card ${card.numer}`);
        }
        card.nazwa = name;
        card.opis = description;
    });
    slog('G CLS', { actor: serverActor(), msg: `loaded ${cards.length} cards` });
} catch (e) {
    slogError('G CLS', { actor: serverActor(), msg: 'failed to load cards.js', err: e });
}

// Wczytywanie umiejętności królów (liderów)
let isLeaderUsable = () => false;
let executeLeaderEffect = () => ({ action: 'none' });
try {
    let leaderCodeSource = fs.readFileSync(__dirname + '/public/tryby/klasyczny_gwint/krol_code.js', 'utf8');
    // Usuń linie import i bloki export dla czystej interpretacji w new Function
    leaderCodeSource = leaderCodeSource.replace(/^import\s+.*$/gm, '');
    leaderCodeSource = leaderCodeSource.replace(/^export\s*\{[^}]*\};?/gm, '');
    leaderCodeSource += '\nreturn { isLeaderUsable, executeLeaderEffect };';
    const getLeaderCode = new Function('cards', 'calculateEffectivePower', leaderCodeSource);
    const api = getLeaderCode(cards, calculateEffectivePower);
    isLeaderUsable = api.isLeaderUsable;
    executeLeaderEffect = api.executeLeaderEffect;
    slog('G CLS', { actor: serverActor(), msg: 'loaded leader code' });
} catch (e) {
    slogError('G CLS', { actor: serverActor(), msg: 'failed to load krol_code.js', err: e });
}

function sortHandForPlayer(hand) {
    hand.sort((aNum, bNum) => {
        const cardA = cards.find(c => String(c.numer) === String(aNum));
        const cardB = cards.find(c => String(c.numer) === String(bNum));
        if (!cardA || !cardB) return 0;

        const isSpecialA = (typeof cardA.punkty !== 'number' || cardA.typ === 'specjalna');
        const isSpecialB = (typeof cardB.punkty !== 'number' || cardB.typ === 'specjalna');

        if (isSpecialA && !isSpecialB) return -1;
        if (!isSpecialA && isSpecialB) return 1;

        if (isSpecialA && isSpecialB) {
            const idxA = cards.findIndex(c => c.numer === cardA.numer);
            const idxB = cards.findIndex(c => c.numer === cardB.numer);
            return idxA - idxB;
        }

        if (cardA.punkty !== cardB.punkty) {
            return cardA.punkty - cardB.punkty;
        }

        const idxA = cards.findIndex(c => c.numer === cardA.numer);
        const idxB = cards.findIndex(c => c.numer === cardB.numer);
        return idxA - idxB;
    });
}

/** Sort rzędu: rosnąco po BAZOWYCH punktach (bez rogu/więzi/morale/pogody). */
function sortRowByBasePower(rowArr) {
    if (!Array.isArray(rowArr) || rowArr.length < 2) return rowArr;
    rowArr.sort((aNum, bNum) => {
        const a = cards.find(c => String(c.numer) === String(aNum));
        const b = cards.find(c => String(c.numer) === String(bNum));
        if (!a || !b) return 0;
        const pa = typeof a.punkty === 'number' ? a.punkty : 9999;
        const pb = typeof b.punkty === 'number' ? b.punkty : 9999;
        if (pa !== pb) return pa - pb;
        return cards.findIndex(c => c.numer === a.numer) - cards.findIndex(c => c.numer === b.numer);
    });
    return rowArr;
}

/** Sortuje wszystkie 6 rzędów jednostek planszy. */
function sortAllRows(board) {
    ['p1R1', 'p1R2', 'p1R3', 'p2R1', 'p2R2', 'p2R3'].forEach(rk => {
        if (board && Array.isArray(board[rk])) sortRowByBasePower(board[rk]);
    });
}

/** Po sortcie: indeksy musteredDetails (obsługa duplikatów). */
function reindexMusteredDetails(musteredDetails, board) {
    if (!musteredDetails || !musteredDetails.length) return musteredDetails || [];
    const used = new Set();
    return musteredDetails.map(m => {
        const row = board[m.row] || [];
        let idx = -1;
        for (let i = 0; i < row.length; i++) {
            const key = `${m.row}_${i}`;
            if (String(row[i]) === String(m.numer) && !used.has(key)) {
                used.add(key);
                idx = i;
                break;
            }
        }
        return { numer: String(m.numer), source: m.source, row: m.row, index: idx };
    });
}

function findCardIndexInRow(row, cardNumer, preferLast = false) {
    if (!Array.isArray(row)) return -1;
    if (preferLast) {
        for (let i = row.length - 1; i >= 0; i--) {
            if (String(row[i]) === String(cardNumer)) return i;
        }
        return -1;
    }
    return row.findIndex(n => String(n) === String(cardNumer));
}

/**
 * Indeks zagranej karty w rzędzie, z pominięciem slotów zajętych przez karty wezwane
 * (przy duplikatach numeru zagrana karta i wezwane kopie muszą mieć RÓŻNE sloty).
 */
function findPlayedCardIndex(row, cardNumer, musteredDetails, rowKey) {
    if (!Array.isArray(row)) return -1;
    const taken = new Set(
        (musteredDetails || [])
            .filter(m => m.row === rowKey && m.index >= 0)
            .map(m => m.index)
    );
    for (let i = 0; i < row.length; i++) {
        if (String(row[i]) === String(cardNumer) && !taken.has(i)) return i;
    }
    return findCardIndexInRow(row, cardNumer);
}

/**
 * Sprawdza linie planszy pod kątem obecności Grzybków (karta 000 w slocie S lub karta 504 w rzędzie)
 * i przekształca obecne w tej linii karty berserka w ich odpowiedniki z summon w miejscu (bez ponownego sortowania).
 */
function checkAndApplyBerserkTransformations(board) {
    const transformed = [];
    if (!board) return transformed;
    const sides = ['p1', 'p2'];
    const rows = [1, 2, 3];

    sides.forEach(side => {
        rows.forEach(r => {
            const rowKey = `${side}R${r}`;
            const sSlotKey = `${side}S${r}`;
            const rowCards = board[rowKey];
            if (!Array.isArray(rowCards) || rowCards.length === 0) return;

            const sCardNum = board[sSlotKey];
            const sCard = sCardNum ? cards.find(x => String(x.numer) === String(sCardNum)) : null;
            const hasSlotGrzybki = sCard && sCard.moc === 'grzybki';

            const hasUnitGrzybki = rowCards.some(cNum => {
                const c = cards.find(x => String(x.numer) === String(cNum));
                return c && c.moc === 'grzybki';
            });

            if (hasSlotGrzybki || hasUnitGrzybki) {
                for (let i = 0; i < rowCards.length; i++) {
                    const cNum = rowCards[i];
                    const c = cards.find(x => String(x.numer) === String(cNum));
                    if (c && c.moc === 'berserk' && c.summon) {
                        rowCards[i] = String(c.summon);
                        transformed.push({
                            row: rowKey,
                            index: i,
                            from: String(c.numer),
                            to: String(c.summon)
                        });
                        slog('G CLS', { actor: serverActor(), msg: `berserk ${c.numer} -> ${c.summon} on ${rowKey}` });
                    }
                }
            }
        });
    });

    return transformed;
}

/**
 * Oblicza efektywną siłę karty uwzględniając buffy (róg, więź, morale, pogoda).
 * @param {string} cardNum - numer karty
 * @param {string} rowKey - klucz rzędu np. 'p1R1'
 * @param {object} board - stan planszy
 * @param {object} state - pełny stan gry
 * @returns {number} efektywna siła lub -1 jeśli bohater/specjalna
 */
function calculateEffectivePower(cardNum, rowKey, board, state) {
    const card = cards.find(c => String(c.numer) === String(cardNum));
    if (!card || typeof card.punkty !== 'number') return -1;
    if (card.bohater) return -1; // Bohaterów nie można niszczyć

    const rowCards = board[rowKey] || [];
    const rowNum = parseInt(rowKey.slice(-1)); // 1, 2 lub 3
    const rowSide = rowKey.startsWith('p1') ? 'p1' : 'p2';
    const specialSlot = `${rowSide}S${rowNum}`;
    const specialCardNum = board[specialSlot];

    // Pogoda
    const weatherMap = { 1: 'mroz', 2: 'mgla', 3: 'deszcz' };
    const weatherType = weatherMap[rowNum];
    const weatherActive = (state.board.weather || []).some(wStr => {
        const wNum = wStr.split('-')[1];
        const wCard = cards.find(c => String(c.numer) === String(wNum));
        return wCard && (wCard.moc === weatherType || (wCard.moc === 'sztorm' && (weatherType === 'mgla' || weatherType === 'deszcz')));
    });

    // Róg aktywny?
    let specialSlotHorn = false;
    if (specialCardNum) {
        const sCard = cards.find(c => String(c.numer) === String(specialCardNum));
        if (sCard && sCard.moc === 'rog') specialSlotHorn = true;
    }
    let unitHornCount = 0;
    rowCards.forEach(n => {
        const c = cards.find(x => String(x.numer) === String(n));
        if (c && !c.bohater && c.moc === 'rog') unitHornCount++;
    });
    const receivesHorn = specialSlotHorn || (card.moc === 'rog' ? unitHornCount > 1 : unitHornCount > 0);

    // Morale Count
    const moraleCount = rowCards.reduce((acc, n) => {
        const c = cards.find(x => String(x.numer) === String(n));
        return (c && c.moc === 'morale') ? acc + 1 : acc;
    }, 0);

    // Więź: ten sam numer ALBO partner z pola summon
    let wiezCount = 1;
    if (card.moc === 'wiez') {
        const bondIds = new Set([String(cardNum)]);
        if (card.summon) {
            card.summon.split(',').map(s => s.trim()).forEach(id => bondIds.add(String(id)));
        }
        wiezCount = rowCards.filter(n => bondIds.has(String(n))).length;
    }

    // King Bran 5001 check
    const leaderForSide = rowSide === 'p1' ? state.p1Leader : state.p2Leader;
    const leaderBlocked = rowSide === 'p1' ? state.p1LeaderBlocked : state.p2LeaderBlocked;
    const hasBran = String(leaderForSide) === '5001' && !leaderBlocked;

    let pts = card.punkty;
        if (weatherActive && card.punkty > 0) {
        if (hasBran) {
            pts = Math.max(1, Math.floor(card.punkty / 2));
        } else {
            pts = 1;
        }
    }

    // Eredin 4005 check
    const isEredin4005Active = String(state.p1Leader) === '4005' || String(state.p2Leader) === '4005';
    if (isEredin4005Active && card.moc === 'szpieg') {
        pts *= 2;
    }

    // Więź: mnożnik bazowy razy ilość
    if (card.moc === 'wiez') pts *= wiezCount;

    // Morale
    const mBuff = (card.moc === 'morale') ? (moraleCount - 1) : moraleCount;
    if (mBuff > 0) pts += mBuff;

    // Róg
    if (receivesHorn) pts *= 2;

    return pts;
}

function initializeGameLeaders(game) {
    if (!game || !game.gameState) return;
    const state = game.gameState;

    // Zainicjuj flagi użycia liderów, jeśli nie istnieją
    if (state.p1Leader === undefined) state.p1Leader = game.player1Leader;
    if (state.p2Leader === undefined) state.p2Leader = game.player2Leader;
    if (state.p1LeaderUsed === undefined) state.p1LeaderUsed = false;
    if (state.p2LeaderUsed === undefined) state.p2LeaderUsed = false;
    if (state.p1LeaderBlocked === undefined) state.p1LeaderBlocked = false;
    if (state.p2LeaderBlocked === undefined) state.p2LeaderBlocked = false;

    // Sprawdź czy któryś z liderów to Emhyr 2003 (blokuje lidera wroga)
    if (String(game.player1Leader) === '2003') {
        state.p2LeaderBlocked = true;
        state.p1LeaderUsed = true; // Emhyr 2003 jest automatycznie zużywany/zagrywany
    }
    if (String(game.player2Leader) === '2003') {
        state.p1LeaderBlocked = true;
        state.p2LeaderUsed = true;
    }
}

function getReviveableCards(grave) {
    const EXCLUDED_NUMERS = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
    return (grave || []).filter(gNum => {
        const c = cards.find(x => String(x.numer) === String(gNum));
        return c && !c.bohater && !EXCLUDED_NUMERS.includes(String(gNum)) &&
            !['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(c.moc) &&
            c.typ !== 'specjalna' && c.moc !== 'rog';
    });
}

function executeMedicResurrection(game, gameCode, socket, io, isPlayer1, cardNumer, targetRow) {
    const state = game.gameState;
    const grave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;
    const cardIdx = grave.findIndex(gNum => String(gNum) === String(cardNumer));
    if (cardIdx !== -1) {
        grave.splice(cardIdx, 1);
        let finalRow = targetRow || `${isPlayer1 ? 'p1' : 'p2'}R1`;

        const revivedCardObj = cards.find(c => String(c.numer) === String(cardNumer));
        let spyDrawn = [];
        let spyPlayer = null;

        if (revivedCardObj && revivedCardObj.moc === 'szpieg') {
            finalRow = finalRow.startsWith('p1') ? finalRow.replace('p1', 'p2') : finalRow.replace('p2', 'p1');
            const deck = isPlayer1 ? state.p1Deck : state.p2Deck;
            const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
            for (let i = 0; i < 2 && deck.length > 0; i++) {
                const randIdx = Math.floor(Math.random() * deck.length);
                spyDrawn.push(deck.splice(randIdx, 1)[0]);
            }
            hand.push(...spyDrawn);
            spyPlayer = isPlayer1 ? 'p1' : 'p2';
        }

        if (state.board[finalRow]) {
            state.board[finalRow].push(cardNumer);
            sortRowByBasePower(state.board[finalRow]);
        }
        slog('G CLS', {
            lobby: gameCode,
            actor: resolveSideLabel(game, isPlayer1),
            msg: `medic revived ${cardNumer} on ${finalRow}`
        });
        const berserkTransformed = checkAndApplyBerserkTransformations(state.board);

        // Iporz po revive medykiem - ta sama logika co przy zagraniu z reki
        let scorchDestroyed = [];
        if (revivedCardObj && revivedCardObj.moc === 'iporz') {
            const oppSideKey = isPlayer1 ? 'p2' : 'p1';
            const rowPos = revivedCardObj.pozycja || parseInt(String(finalRow).slice(-1), 10);
            const oppRow = `${oppSideKey}R${rowPos}`;
            const rowsToCheck = state.board[oppRow] ? [oppRow] : [];

            let maxVal = -1;
            let targets = [];
            rowsToCheck.forEach(rKey => {
                (state.board[rKey] || []).forEach((cNum, idx) => {
                    const effPts = calculateEffectivePower(cNum, rKey, state.board, state);
                    if (effPts < 0) return;
                    if (effPts > maxVal) {
                        maxVal = effPts;
                        targets = [{ row: rKey, index: idx, num: cNum }];
                    } else if (effPts === maxVal) {
                        targets.push({ row: rKey, index: idx, num: cNum });
                    }
                });
            });

            let proceedScorch = true;
            if (rowsToCheck.length === 1) {
                let rowSum = 0;
                (state.board[rowsToCheck[0]] || []).forEach(n => {
                    const c = cards.find(x => String(x.numer) === String(n));
                    if (!c) return;
                    if (c.bohater) rowSum += (typeof c.punkty === 'number' ? c.punkty : 0);
                    else {
                        const effPts = calculateEffectivePower(n, rowsToCheck[0], state.board, state);
                        if (effPts >= 0) rowSum += effPts;
                    }
                });
                if (rowSum < 10) {
                    proceedScorch = false;
                    slogDebug('G CLS', { actor: serverActor(), msg: `iporz: opp row sum ${rowSum} < 10` });
                }
            }

            if (proceedScorch && maxVal >= 0) {
                targets.sort((a, b) => b.index - a.index).forEach(t => {
                    state.board[t.row].splice(t.index, 1);
                    if (t.row.startsWith('p1')) state.p1Graveyard.push(t.num);
                    else state.p2Graveyard.push(t.num);
                    scorchDestroyed.push(t.num);
                });
            }
        }

        // Indeks wskrzeszonej karty PO sortowaniu (i ewentualnej pożodze / przemianie)
        let searchCardNumer = cardNumer;
        if (revivedCardObj && revivedCardObj.moc === 'berserk' && revivedCardObj.summon) {
            const wasTransformed = berserkTransformed.some(t => String(t.from) === String(cardNumer) && t.row === finalRow);
            if (wasTransformed) searchCardNumer = revivedCardObj.summon;
        }
        const revivedIndex = findCardIndexInRow(state.board[finalRow], searchCardNumer);

        let chainMedic = false;
        if (revivedCardObj && revivedCardObj.moc === 'medyk') {
            const reviveable = getReviveableCards(grave);
            if (reviveable.length > 0) {
                // Czy Emhyr 2005 jest aktywny i to nie jest bohater?
                const isEmhyr2005Active = String(game.player1Leader) === '2005' || String(game.player2Leader) === '2005';
                if (isEmhyr2005Active && !revivedCardObj.bohater) {
                    const randIdx = Math.floor(Math.random() * reviveable.length);
                    const randomCardNumer = reviveable[randIdx];
                    slog('G CLS', { actor: serverActor(), msg: `Emhyr chain revived ${randomCardNumer}` });

                    io.to(gameCode).emit('board-updated', {
                        board: state.board,
                        currentTurn: state.currentTurn,
                        p1HandCount: state.p1Hand.length,
                        p2HandCount: state.p2Hand.length,
                        p1Lives: state.p1Lives,
                        p2Lives: state.p2Lives,
                        p1Passed: state.p1Passed,
                        p2Passed: state.p2Passed,
                        p1LeaderUsed: state.p1LeaderUsed,
                        p2LeaderUsed: state.p2LeaderUsed,
                        p1LeaderBlocked: state.p1LeaderBlocked,
                        p2LeaderBlocked: state.p2LeaderBlocked,
                        medicPending: !!state.medicPending,
                        p1Graveyard: state.p1Graveyard,
                        p2Graveyard: state.p2Graveyard,
                        spyDrawn: spyDrawn,
                        spyPlayer: spyPlayer,
                        p1Hand: state.p1Hand,
                        p2Hand: state.p2Hand,
                        lastPlayedCard: cardNumer,
                        lastPlayedBy: isPlayer1 ? 'p1' : 'p2',
                        isFromGraveyard: true,
                        isMedicChain: true,
                        scorchDestroyed: scorchDestroyed,
                        porzogaDestroyed: scorchDestroyed,
                        berserkTransformed: berserkTransformed,
                        targetSlot: {
                            row: finalRow,
                            index: revivedIndex
                        }
                    });

                    setTimeout(() => {
                        executeMedicResurrection(game, gameCode, socket, io, isPlayer1, randomCardNumer, null);
                    }, 1000);
                    return;
                } else {
                    chainMedic = true;
                    state.medicPending = true;

                    io.to(gameCode).emit('board-updated', {
                        board: state.board,
                        currentTurn: state.currentTurn,
                        p1HandCount: state.p1Hand.length,
                        p2HandCount: state.p2Hand.length,
                        p1Lives: state.p1Lives,
                        p2Lives: state.p2Lives,
                        p1Passed: state.p1Passed,
                        p2Passed: state.p2Passed,
                        p1LeaderUsed: state.p1LeaderUsed,
                        p2LeaderUsed: state.p2LeaderUsed,
                        p1LeaderBlocked: state.p1LeaderBlocked,
                        p2LeaderBlocked: state.p2LeaderBlocked,
                        medicPending: !!state.medicPending,
                        p1Graveyard: state.p1Graveyard,
                        p2Graveyard: state.p2Graveyard,
                        spyDrawn: spyDrawn,
                        spyPlayer: spyPlayer,
                        p1Hand: state.p1Hand,
                        p2Hand: state.p2Hand,
                        lastPlayedCard: cardNumer,
                        lastPlayedBy: isPlayer1 ? 'p1' : 'p2',
                        isFromGraveyard: true,
                        isMedicChain: true,
                        scorchDestroyed: scorchDestroyed,
                        porzogaDestroyed: scorchDestroyed,
                        berserkTransformed: berserkTransformed,
                        targetSlot: {
                            row: finalRow,
                            index: revivedIndex
                        }
                    });

                    setTimeout(() => {
                        socket.emit('medic-revive-prompt', { graveyard: reviveable });
                    }, 500);
                }
            }
        }

        if (!chainMedic) {
            state.medicPending = false;
            state._pendingMedicReviveable = null;
            const oppSide = isPlayer1 ? 'p2' : 'p1';
            if (!state[oppSide + 'Passed']) {
                const nextPlayer = isPlayer1 ? game.player2 : game.player1;
                state.currentTurn = nextPlayer;
            }

            io.to(gameCode).emit('board-updated', {
                board: state.board,
                currentTurn: state.currentTurn,
                p1HandCount: state.p1Hand.length,
                p2HandCount: state.p2Hand.length,
                p1Lives: state.p1Lives,
                p2Lives: state.p2Lives,
                p1Passed: state.p1Passed,
                p2Passed: state.p2Passed,
                p1LeaderUsed: state.p1LeaderUsed,
                p2LeaderUsed: state.p2LeaderUsed,
                p1LeaderBlocked: state.p1LeaderBlocked,
                p2LeaderBlocked: state.p2LeaderBlocked,
                medicPending: !!state.medicPending,
                p1Graveyard: state.p1Graveyard,
                p2Graveyard: state.p2Graveyard,
                spyDrawn: spyDrawn,
                spyPlayer: spyPlayer,
                p1Hand: state.p1Hand,
                p2Hand: state.p2Hand,
                lastPlayedCard: cardNumer,
                lastPlayedBy: isPlayer1 ? 'p1' : 'p2',
                isFromGraveyard: true,
                scorchDestroyed: scorchDestroyed,
                porzogaDestroyed: scorchDestroyed,
                berserkTransformed: berserkTransformed,
                targetSlot: {
                    row: finalRow,
                    index: revivedIndex
                }
            });
        }
    } else {
        slogWarn('G CLS', { lobby: gameCode, actor: serverActor(), msg: `medic ${cardNumer} not in graveyard, cleared pending` });
        state.medicPending = false;
        state._pendingMedicReviveable = null;
        const oppSide = isPlayer1 ? 'p2' : 'p1';
        if (!state[oppSide + 'Passed']) {
            state.currentTurn = isPlayer1 ? game.player2 : game.player1;
        }
        io.to(gameCode).emit('board-updated', {
            board: state.board,
            currentTurn: state.currentTurn,
            p1HandCount: state.p1Hand.length,
            p2HandCount: state.p2Hand.length,
            p1Lives: state.p1Lives,
            p2Lives: state.p2Lives,
            p1Passed: state.p1Passed,
            p2Passed: state.p2Passed,
            p1LeaderUsed: state.p1LeaderUsed,
            p2LeaderUsed: state.p2LeaderUsed,
            p1LeaderBlocked: state.p1LeaderBlocked,
            p2LeaderBlocked: state.p2LeaderBlocked,
            medicPending: false,
            p1Graveyard: state.p1Graveyard,
            p2Graveyard: state.p2Graveyard,
            p1Hand: state.p1Hand,
            p2Hand: state.p2Hand
        });
    }
}

function autofillDeckToMinUnits(deckNumbers, factionId, playerName, gameCode) {
    let currentDeck = Array.isArray(deckNumbers) ? [...deckNumbers] : [];
    
    // Zlicz ile jednostek gracz już ma w talii
    const isUnitCard = (c) => c && typeof c.punkty === 'number';
    let unitCount = currentDeck.filter(num => {
        const c = cards.find(item => item.numer === num);
        return isUnitCard(c);
    }).length;

    if (unitCount >= 22) {
        return currentDeck;
    }

    const needed = 22 - unitCount;
    slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `autofilling ${formatNick(playerName)} +${needed} units (${unitCount}/22)` });

    // Zlicz ile kopii każdego numeru gracz już ma w wybranej talii
    const chosenCounts = {};
    for (const num of currentDeck) {
        chosenCounts[num] = (chosenCounts[num] || 0) + 1;
    }

    // Pula dostępnych kart jednostek (frakcja gracza + neutralne "nie")
    // Respektujemy limit 'ilosc' dla każdej karty
    const availablePool = [];
    for (const card of cards) {
        if (!isUnitCard(card)) continue;
        if (card.frakcja !== String(factionId) && card.frakcja !== 'nie') continue;

        const maxAllowed = typeof card.ilosc === 'number' ? card.ilosc : 1;
        const alreadyInDeck = chosenCounts[card.numer] || 0;
        const canAdd = maxAllowed - alreadyInDeck;

        for (let i = 0; i < canAdd; i++) {
            availablePool.push(card.numer);
        }
    }

    // Tasowanie puli dostępnych kart (Fisher-Yates)
    for (let i = availablePool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [availablePool[i], availablePool[j]] = [availablePool[j], availablePool[i]];
    }

    // Dobierz brakujące karty jednostek
    const addedCards = availablePool.slice(0, needed);
    currentDeck.push(...addedCards);

    slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `autofilled ${formatNick(playerName)} +${addedCards.length} units: ${cardsList(addedCards)} (${unitCount}/22 -> ${unitCount + addedCards.length}/22)` });
    return currentDeck;
}

function registerClassicGwentEvents(socket, io, games) {
    socket.on('save-full-deck', (data) => {
        const { gameCode, isPlayer1, deck, factionId, leader } = data;
        if (games[gameCode]) {
            const game = games[gameCode];
            if (isPlayer1) {
                game.player1FullDeck = deck;
                game.player1Faction = factionId;
                game.player1Leader = leader;
            } else {
                game.player2FullDeck = deck;
                game.player2Faction = factionId;
                game.player2Leader = leader;
            }
            slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `saved deck (${deck.length} cards, faction ${factionId}, leader ${leader})` });
        }
    });

    socket.on('force-start-game', (data) => {
        const { gameCode } = data;
        slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: 'forcing game start' });
        if (games[gameCode]) {
            const game = games[gameCode];

            // Guard: jeśli gra już została zainicjalizowana, nie rób tego ponownie
            if (game.gameState && (game.status === 'playing' || game.status === 'scoia-decision')) {
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `already initialized (status: ${game.status}), skipping` });
                return;
            }

            // Nie startuj, dopóki obie talie nie są na serwerze
            if (!game.player1FullDeck || !game.player2FullDeck) {
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `waiting for both decks P1=${!!game.player1FullDeck} (${game.player1FullDeck?.length || 0}) P2=${!!game.player2FullDeck} (${game.player2FullDeck?.length || 0})` });

                return; // NIE ustawiaj status=playing, NIE emituj start-game-now
            }

            // Dopełnienie talii graczy do min. 22 kart jednostek (jeśli brakuje)
            game.player1FullDeck = autofillDeckToMinUnits(
                game.player1FullDeck,
                game.player1Faction || '1',
                game.player1Nickname || 'P1',
                gameCode
            );
            game.player2FullDeck = autofillDeckToMinUnits(
                game.player2FullDeck,
                game.player2Faction || '1',
                game.player2Nickname || 'P2',
                gameCode
            );

            // 1. Inicjalizacja pustego stanu gry (jeśli nie istnieje)
            if (!game.gameState) {
                game.gameState = {
                    roundNumber: 1,
                    p1Hand: [], p1Deck: [], p1Graveyard: [], p1MulliganRejects: [],
                    p1Faction: game.player1Faction,
                    p1Leader: game.player1Leader,
                    p2Hand: [], p2Deck: [], p2Graveyard: [], p2MulliganRejects: [],
                    p2Faction: game.player2Faction,
                    p2Leader: game.player2Leader,
                    p1Lives: 2, p2Lives: 2,
                    p1Passed: false, p2Passed: false,
                    currentTurn: null,
                    scoiaDecider: null,
                    scoiaDeciderSide: null,
                    startReason: null,
                    board: {
                        p1R1: [], p1R2: [], p1R3: [],
                        p2R1: [], p2R2: [], p2R3: [],
                        p1S1: null, p1S2: null, p1S3: null,
                        p2S1: null, p2S2: null, p2S3: null,
                        weather: []
                    }
                };
            }

            // 2. Kto zaczyna? (Losowanie vs Scoia'tael)
            game.gameStarted = true;
            game.gameEnded = false;
            const p1Scoia = game.player1Faction === "3";
            const p2Scoia = game.player2Faction === "3";

            if (p1Scoia && !p2Scoia) {
                game.status = 'scoia-decision';
                game.gameState.scoiaDecider = game.player1;
                game.gameState.scoiaDeciderSide = 'p1';
            } else if (!p1Scoia && p2Scoia) {
                game.status = 'scoia-decision';
                game.gameState.scoiaDecider = game.player2;
                game.gameState.scoiaDeciderSide = 'p2';
            } else {
                // Losowo
                game.status = 'playing';
                game.gameState.startReason = 'random';
                game.gameState.currentTurn = Math.random() < 0.5 ? game.player1 : game.player2;
            }

            if (game.status === 'scoia-decision') {
                const side = game.gameState.scoiaDeciderSide === 'p1';
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `game started (Scoia'tael decision: ${resolveSideLabel(game, side)})` });
            } else {
                const firstIsP1 = game.gameState.currentTurn === game.player1;
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `game started (random start: ${resolveSideLabel(game, firstIsP1)} first)` });
            }

            // 3. Zainicjuj talie (pełne) - losowanie nastąpi później na żądanie klienta
            if (game.player1FullDeck && game.player2FullDeck) {
                game.gameState.p1Hand = [];
                game.gameState.p1Deck = [...game.player1FullDeck];
                game.gameState.p2Hand = [];
                game.gameState.p2Deck = [...game.player2FullDeck];
                initializeGameLeaders(game);
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: 'state initialized, waiting for draw request' });
            }

            io.to(gameCode).emit('start-game-now');
        }
    });

    socket.on('request-initial-draw', (data) => {
        const { gameCode, isPlayer1 } = data;
        const game = games[gameCode];
        if (game && game.gameState) {
            const state = game.gameState;
            const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
            const deck = isPlayer1 ? state.p1Deck : state.p2Deck;

            // Jeśli już rozdano karty, wyślij te co są
            if (hand.length > 0) {
                socket.emit('initial-cards-dealt', { hand });
                return;
            }

            // Losujemy 10 kart (lub 11 dla Franceski 3002)
            const hasExtraCard = String(isPlayer1 ? game.player1Leader : game.player2Leader) === '3002';
            const drawCount = hasExtraCard ? 11 : 10;
            let drawn = [];
            for (let i = 0; i < drawCount && deck.length > 0; i++) {
                const randIdx = Math.floor(Math.random() * deck.length);
                drawn.push(deck.splice(randIdx, 1)[0]);
            }

            if (isPlayer1) {
                state.p1Hand = drawn;
                sortHandForPlayer(state.p1Hand);
            } else {
                state.p2Hand = drawn;
                sortHandForPlayer(state.p2Hand);
            }

            const handToReturn = isPlayer1 ? state.p1Hand : state.p2Hand;
            {
                const leader = isPlayer1 ? (state.p1Leader || game.player1Leader) : (state.p2Leader || game.player2Leader);
                const deckLeft = isPlayer1 ? state.p1Deck : state.p2Deck;
                slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `deck: leader ${leader} | hand ${cardsList(handToReturn)} | deck ${cardsList(deckLeft)}` });
            }
            socket.emit('initial-cards-dealt', { hand: handToReturn });

            // Notify opponent about updated deck count
            const opponentId = isPlayer1 ? game.player2 : game.player1;
            if (opponentId) {
                io.to(opponentId).emit('opponent-game-update', {
                    deckCount: deck.length,
                    handCount: handToReturn.length
                });
            }
        }
    });

    socket.on('scoia-decision-made', (data) => {
        const { gameCode, startFirst } = data;
        const game = games[gameCode];
        if (game && game.status === 'scoia-decision') {
            game.status = 'playing';
            game.gameState.startReason = 'scoia';

            // socket.id to gracz który decyduje
            if (startFirst) {
                game.gameState.currentTurn = socket.id;
            } else {
                game.gameState.currentTurn = (socket.id === game.player1) ? game.player2 : game.player1;
            }
            const firstIsP1 = game.gameState.currentTurn === game.player1;
            slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: `Scoia'tael decision: ${resolveSideLabel(game, firstIsP1)} starts` });

            io.to(gameCode).emit('start-phase-resolved');
        }
    });

    socket.on('save-game-state', (data) => {
        const { gameCode, isPlayer1, gameState } = data;
        if (games[gameCode]) {
            if (!games[gameCode].gameState) games[gameCode].gameState = {};
            const state = games[gameCode].gameState;

            if (isPlayer1) {
                if (gameState.hand) state.p1Hand = gameState.hand;
                if (gameState.deck) state.p1Deck = gameState.deck;
                if (gameState.graveyard) state.p1Graveyard = gameState.graveyard;
                if (gameState.faction) state.p1Faction = gameState.faction;
            } else {
                if (gameState.hand) state.p2Hand = gameState.hand;
                if (gameState.deck) state.p2Deck = gameState.deck;
                if (gameState.graveyard) state.p2Graveyard = gameState.graveyard;
                if (gameState.faction) state.p2Faction = gameState.faction;
            }
            slogDebug('G CLS', { lobby: gameCode, actor: resolveSideLabel(games[gameCode], isPlayer1), msg: 'state saved' });
            const targetId = isPlayer1 ? games[gameCode].player2 : games[gameCode].player1;
            if (targetId) {
                io.to(targetId).emit('opponent-game-update', {
                    handCount: gameState.hand ? gameState.hand.length : undefined,
                    deckCount: gameState.deck ? gameState.deck.length : undefined,
                    graveyard: isPlayer1 ? state.p1Graveyard : state.p2Graveyard,
                    faction: gameState.faction
                });
            }
        }
    });

    socket.on('play-leader', (data) => {
        const { gameCode, isPlayer1 } = data;
        const game = games[gameCode];
        if (game && game.gameState) {
            const state = game.gameState;
            if (state.currentTurn !== socket.id) {
                slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'blocked: leader (not your turn)' });
                return;
            }
            const side = isPlayer1 ? 'p1' : 'p2';
            const leaderNum = isPlayer1 ? game.player1Leader : game.player2Leader;

            // Validate using krol_code.js
            if (!isLeaderUsable(leaderNum, state, isPlayer1)) {
                slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: `blocked: leader ${leaderNum} (not usable)` });
                return;
            }

            // Execute using krol_code.js
            const result = executeLeaderEffect(leaderNum, state, isPlayer1, io, gameCode);
            {
                let extra = '';
                if (result && result.action && result.action !== 'none') {
                    if (result.action === 'peek') extra = ' (peeked cards)';
                    else if (result.destroyed) extra = ` (destroyed ${cardsList(result.destroyed)})`;
                    else if (result.drew || result.draw) extra = ` (drew ${result.drew || result.draw})`;
                    else if (result.clearedWeather) extra = ' (cleared weather)';
                    else extra = ` (${result.action})`;
                }
                slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `used leader ${leaderNum}${extra}` });
            }

            if (result.action === 'select_prompt') {
                socket.emit('leader-select-prompt', { type: result.type, cards: result.cards });
                return;
            }

            if (result.action === 'peek_hand') {
                socket.emit('show-peeked-cards', { cards: result.cards });
                result.cards = []; // Nie wysyłaj kart przeciwnikowi w broadcast!
            }

            if (result.action === 'reshuffle_graveyards' || result.action === 'weather') {
                io.to(game.player1).emit('update-deck', { deck: state.p1Deck });
                io.to(game.player2).emit('update-deck', { deck: state.p2Deck });
            }

            // Change turn unless opponent passed
            const oppSide = isPlayer1 ? 'p2' : 'p1';
            if (state[oppSide + 'Passed']) {
                slogDebug('G CLS', { lobby: gameCode, actor: serverActor(), msg: 'opponent passed, turn stays' });
            } else {
                const nextPlayer = isPlayer1 ? game.player2 : game.player1;
                state.currentTurn = nextPlayer;
            }

            // Broadcast update
            io.to(gameCode).emit('board-updated', {
                board: state.board,
                currentTurn: state.currentTurn,
                p1HandCount: state.p1Hand.length,
                p2HandCount: state.p2Hand.length,
                p1Hand: state.p1Hand,
                p2Hand: state.p2Hand,
                p1Lives: state.p1Lives,
                p2Lives: state.p2Lives,
                p1Passed: state.p1Passed,
                p2Passed: state.p2Passed,
                medicPending: !!state.medicPending,
                p1Graveyard: state.p1Graveyard,
                p2Graveyard: state.p2Graveyard,
                p1LeaderUsed: state.p1LeaderUsed,
                p2LeaderUsed: state.p2LeaderUsed,
                p1LeaderBlocked: state.p1LeaderBlocked,
                p2LeaderBlocked: state.p2LeaderBlocked,
                leaderPlayed: {
                    leader: leaderNum,
                    playedBy: side,
                    result: result
                }
            });
        }
    });

    socket.on('leader-select-choice', (data) => {
        const { gameCode, isPlayer1, choice } = data;
        const game = games[gameCode];
        if (game && game.gameState && game.gameState.leaderSelectPending) {
            const state = game.gameState;
            const pending = state.leaderSelectPending;
            if (pending.isPlayer1 !== isPlayer1) return;

            const side = isPlayer1 ? 'p1' : 'p2';
            const opp = isPlayer1 ? 'p2' : 'p1';
            const leaderNum = isPlayer1 ? game.player1Leader : game.player2Leader;

            state.leaderSelectPending = null;
            let result = { action: 'choice_resolved' };

            if (pending.type === 'opp_graveyard') {
                const oppGrave = isPlayer1 ? state.p2Graveyard : state.p1Graveyard;
                const idx = oppGrave.indexOf(choice);
                if (idx !== -1) {
                    oppGrave.splice(idx, 1);
                    const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
                    hand.push(choice);
                    result = { action: 'take_graveyard_card', card: choice };
                }
            } else if (pending.type === 'weather_deck') {
                const deck = isPlayer1 ? state.p1Deck : state.p2Deck;
                const idx = deck.indexOf(choice);
                if (idx !== -1) {
                    deck.splice(idx, 1);
                    state.board.weather.push(`${side}-${choice}`);
                    result = { action: 'weather', card: choice };
                }
            } else if (pending.type === 'discard_two') {
                // choice should be array of card numbers to discard
                const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
                const deck = isPlayer1 ? state.p1Deck : state.p2Deck;
                const grave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;

                (choice || []).forEach(num => {
                    const idx = hand.findIndex(c => (typeof c === 'object' ? c.numer : c) === String(num));
                    if (idx !== -1) {
                        const removed = hand.splice(idx, 1)[0];
                        grave.push(typeof removed === 'object' ? removed.numer : removed);
                    }
                });

                const eligibleDeck = deck.map(cNum => cards.find(x => String(x.numer) === String(cNum))).filter(Boolean);
                state.leaderSelectPending = {
                    isPlayer1,
                    type: 'choose_from_deck',
                    cards: eligibleDeck.map(c => c.numer)
                };

                socket.emit('leader-select-prompt', { type: 'choose_from_deck', cards: eligibleDeck.map(c => c.numer) });
                return;
            } else if (pending.type === 'choose_from_deck') {
                const deck = isPlayer1 ? state.p1Deck : state.p2Deck;
                const idx = deck.indexOf(choice);
                if (idx !== -1) {
                    deck.splice(idx, 1);
                    const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
                    hand.push(choice);
                    result = { action: 'take_deck_card', card: choice };
                }
            } else if (pending.type === 'own_graveyard') {
                const grave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;
                const idx = grave.indexOf(choice);
                if (idx !== -1) {
                    grave.splice(idx, 1);
                    const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
                    hand.push(choice);
                    result = { action: 'take_graveyard_card', card: choice };
                }
            }

            if (result.action === 'take_deck_card') {
                socket.emit('update-deck', { deck: isPlayer1 ? state.p1Deck : state.p2Deck });
            }

            if (state[opp + 'Passed']) {
                slogDebug('G CLS', { lobby: gameCode, actor: serverActor(), msg: 'opponent passed, turn stays' });
            } else {
                const nextPlayer = isPlayer1 ? game.player2 : game.player1;
                state.currentTurn = nextPlayer;
            }

            io.to(gameCode).emit('board-updated', {
                board: state.board,
                currentTurn: state.currentTurn,
                p1HandCount: state.p1Hand.length,
                p2HandCount: state.p2Hand.length,
                p1Hand: state.p1Hand,
                p2Hand: state.p2Hand,
                p1Lives: state.p1Lives,
                p2Lives: state.p2Lives,
                p1Passed: state.p1Passed,
                p2Passed: state.p2Passed,
                medicPending: !!state.medicPending,
                p1Graveyard: state.p1Graveyard,
                p2Graveyard: state.p2Graveyard,
                p1LeaderUsed: state.p1LeaderUsed,
                p2LeaderUsed: state.p2LeaderUsed,
                p1LeaderBlocked: state.p1LeaderBlocked,
                p2LeaderBlocked: state.p2LeaderBlocked,
                leaderPlayed: {
                    leader: leaderNum,
                    playedBy: side,
                    result: result
                }
            });
        }
    });

    socket.on('get-game-state', (data) => {
        const { gameCode, isPlayer1 } = data;
        if (!games[gameCode] || !games[gameCode].gameState) return;

        const game = games[gameCode];
        const state = game.gameState;

        // 1) ID graczy – preferuj sloty z lobby (p1/p2), potem legacy
        if (game.p1 && game.p1.socketId) game.player1 = game.p1.socketId;
        if (game.p2 && game.p2.socketId) game.player2 = game.p2.socketId;

        if (isPlayer1) game.player1 = socket.id;
        else game.player2 = socket.id;

        if (game.p1 && isPlayer1) {
            game.p1.socketId = socket.id;
            game.p1.connected = true;
        }
        if (game.p2 && !isPlayer1) {
            game.p2.socketId = socket.id;
            game.p2.connected = true;
        }

        const p1 = game.player1;
        const p2 = game.player2;

        // 2) NAPRAWA STAREJ TURY (najczęstszy powód „wiesza się po F5 / pass”)
        if (state.currentTurn !== p1 && state.currentTurn !== p2) {
            if (state.p1Passed && !state.p2Passed) {
                state.currentTurn = p2;
            } else if (state.p2Passed && !state.p1Passed) {
                state.currentTurn = p1;
            } else if (state.currentTurnSide === 'p1') {
                state.currentTurn = p1;
            } else if (state.currentTurnSide === 'p2') {
                state.currentTurn = p2;
            } else {
                // obaj aktywni, nie wiadomo kto – daj turę temu kto wraca (lepiej niż deadlock)
                state.currentTurn = isPlayer1 ? p1 : p2;
            }
            slogDebug('G CLS', { lobby: gameCode, actor: serverActor(), msg: `fixed stale turn -> ${state.currentTurn}` });
        } else if (state.currentTurn === (isPlayer1 ? p1 : p2)) {
            // już OK – to nasza tura
        }

        // zapamiętaj stronę tury (przydatne przy kolejnych rejoin)
        if (state.currentTurn === p1) state.currentTurnSide = 'p1';
        if (state.currentTurn === p2) state.currentTurnSide = 'p2';
        if (game.status === 'scoia-decision' && state.scoiaDeciderSide) {
            state.scoiaDecider = state.scoiaDeciderSide === 'p1' ? p1 : p2;
        }

        socket.join(gameCode);

        let pendingReviveable = null;
        if (state.medicPending && state.currentTurn === socket.id) {
            const myGrave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;
            const reviveable = getReviveableCards(myGrave);
            if (reviveable.length > 0) {
                pendingReviveable = reviveable;
            } else {
                state.medicPending = false;
                const oppSide = isPlayer1 ? 'p2' : 'p1';
                if (!state[oppSide + 'Passed']) {
                    state.currentTurn = isPlayer1 ? game.player2 : game.player1;
                    state.currentTurnSide = oppSide;
                }
            }
        }

        socket.emit('init-game-state', {
            hand: isPlayer1 ? state.p1Hand : state.p2Hand,
            deck: isPlayer1 ? state.p1Deck : state.p2Deck,
            graveyard: isPlayer1 ? state.p1Graveyard : state.p2Graveyard,
            faction: isPlayer1 ? state.p1Faction : state.p2Faction,
            nickname: isPlayer1 ? game.player1Nickname : game.player2Nickname,
            opponentNickname: isPlayer1 ? game.player2Nickname : game.player1Nickname,
            avatar: isPlayer1 ? ((game.p1 && game.p1.avatar) || null) : ((game.p2 && game.p2.avatar) || null),
            opponentAvatar: isPlayer1 ? ((game.p2 && game.p2.avatar) || null) : ((game.p1 && game.p1.avatar) || null),
            leader: isPlayer1 ? game.player1Leader : game.player2Leader,
            opponentLeader: isPlayer1 ? game.player2Leader : game.player1Leader,
            swapsPerformed: isPlayer1 ? (game.p1Swaps || 0) : (game.p2Swaps || 0),
            opponentHandCount: isPlayer1 ? (state.p2Hand ? state.p2Hand.length : 0) : (state.p1Hand ? state.p1Hand.length : 0),
            opponentDeckCount: isPlayer1 ? (state.p2Deck ? state.p2Deck.length : 0) : (state.p1Deck ? state.p1Deck.length : 0),
            opponentGraveyard: isPlayer1 ? state.p2Graveyard : state.p1Graveyard,
            opponentFaction: isPlayer1 ? state.p2Faction : state.p1Faction,
            p1LeaderUsed: state.p1LeaderUsed,
            p2LeaderUsed: state.p2LeaderUsed,
            p1LeaderBlocked: state.p1LeaderBlocked,
            p2LeaderBlocked: state.p2LeaderBlocked,
            status: game.status,
            currentTurn: state.currentTurn,
            scoiaDecider: state.scoiaDecider,
            startReason: state.startReason,
            board: state.board,
            p1Lives: state.p1Lives,
            p2Lives: state.p2Lives,
            p1Passed: state.p1Passed,
            p2Passed: state.p2Passed,
            p1HandCount: state.p1Hand ? state.p1Hand.length : 0,
            p2HandCount: state.p2Hand ? state.p2Hand.length : 0,
            medicPending: !!state.medicPending
        });

        if (pendingReviveable) {
            socket.emit('medic-revive-prompt', { graveyard: pendingReviveable });
        }

        slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: 'reconnected' });
    });

    socket.on('mulligan-swap', (data) => {
        const { gameCode, isPlayer1, cardIndex } = data;
        if (games[gameCode]) {
            const game = games[gameCode];
            const state = game.gameState;
            if (!state) return;

            const playerSwapsKey = isPlayer1 ? 'p1Swaps' : 'p2Swaps';
            if (!game[playerSwapsKey]) game[playerSwapsKey] = 0;

            if (game[playerSwapsKey] < 2) {
                const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
                const deck = isPlayer1 ? state.p1Deck : state.p2Deck;

                if (hand && deck && deck.length > 0) {
                    const oldCard = hand[cardIndex];
                    const randIdx = Math.floor(Math.random() * deck.length);
                    const newCard = deck.splice(randIdx, 1)[0];

                    hand[cardIndex] = newCard;

                    // Buffer rejected cards instead of immediate reshuffle
                    const rejectsKey = isPlayer1 ? 'p1MulliganRejects' : 'p2MulliganRejects';
                    game.gameState[rejectsKey].push(oldCard);

                    game[playerSwapsKey]++;
                    const playerNick = isPlayer1 ? game.player1Nickname : game.player2Nickname;
                    slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `swapped ${oldCard} -> ${newCard} (${game[playerSwapsKey]}/2)` });

                    socket.emit('mulligan-swap-success', {
                        newCard,
                        swapsLeft: 2 - game[playerSwapsKey],
                        cardIndex
                    });

                    // Update opponent on counts
                    const targetId = isPlayer1 ? game.player2 : game.player1;
                    if (targetId) {
                        io.to(targetId).emit('opponent-game-update', {
                            handCount: hand.length,
                            deckCount: deck.length
                        });
                    }
                }
            }
        }
    });

    socket.on('end-mulligan', (data) => {
        const { gameCode, isPlayer1 } = data;
        if (games[gameCode] && games[gameCode].gameState) {
            const game = games[gameCode];
            const state = game.gameState;

            // Mark player as finished
            if (isPlayer1) game.p1MulliganDone = true;
            else game.p2MulliganDone = true;

            const rejectsKey = isPlayer1 ? 'p1MulliganRejects' : 'p2MulliganRejects';
            const deckKey = isPlayer1 ? 'p1Deck' : 'p2Deck';

            slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: 'ended mulligan' });

            if (state[rejectsKey].length > 0) {
                state[deckKey] = [...state[deckKey], ...state[rejectsKey]];
                state[rejectsKey] = [];
                for (let i = state[deckKey].length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [state[deckKey][i], state[deckKey][j]] = [state[deckKey][j], state[deckKey][i]];
                }
            }

            socket.emit('update-deck', { deck: state[deckKey] });

            const opponentId = isPlayer1 ? game.player2 : game.player1;
            const oppMulliganDone = isPlayer1 ? game.p2MulliganDone : game.p1MulliganDone;

            if (!oppMulliganDone && opponentId) {
                // Opponent is still mulliganing. Start 15s timer if not started.
                if (!game.mulliganTimer) {
                    game.mulliganTimeLeft = 15;
                    game.mulliganTimer = setInterval(() => {
                        game.mulliganTimeLeft--;
                        if (game.mulliganTimeLeft <= 0) {
                            clearInterval(game.mulliganTimer);
                            game.mulliganTimer = null;
                            // Force end
                            io.to(gameCode).emit('mulligan-timer-expired');
                        } else {
                            io.to(opponentId).emit('start-mulligan-timer', { timeLeft: game.mulliganTimeLeft });
                        }
                    }, 1000);
                    // Notify opponent they have 15s
                    io.to(opponentId).emit('start-mulligan-timer', { timeLeft: 15 });
                    // Notify finisher to wait
                    socket.emit('wait-for-mulligan', { timeLeft: 15 });
                }
            } else if (oppMulliganDone) {
                // Both done! Clear timer and start game
                if (game.mulliganTimer) {
                    clearInterval(game.mulliganTimer);
                    game.mulliganTimer = null;
                }
                io.to(gameCode).emit('mulligan-finished-all', {
                    p1HandCount: state.p1Hand ? state.p1Hand.length : 10,
                    p2HandCount: state.p2Hand ? state.p2Hand.length : 10
                });
            }

            if (opponentId) {
                const myHand = isPlayer1 ? state.p1Hand : state.p2Hand;
                io.to(opponentId).emit('opponent-game-update', {
                    deckCount: state[deckKey].length,
                    handCount: myHand ? myHand.length : 10
                });
            }
        }
    });

    socket.on('get-turn-info', (data) => {
        const { gameCode } = data;
        const game = games[gameCode];
        if (game && game.gameState) {
            const myTurn = game.gameState.currentTurn === socket.id;
            socket.emit('turn-info', { myTurn });
        }
    });

    socket.on('play-card', (data) => {
        const { gameCode, isPlayer1, cardNumer, pozycja, isSpecial } = data;
        const game = games[gameCode];
        if (game && game.gameState) {
            const state = game.gameState;
            let musteredCount = 0;
            let scorchDestroyed = [];
            let spyDrawn = [];
            let grzybkiApplied = null; // null = nie dotyczy, true = aktywowany, false = pusty
            let berserkTransformed = [];
            let musteredDetails = []; // [{numer, source, row, index}]
            let landingSlot = null; // { row, index } dla jednostki z pożogą

            if (state.currentTurn !== socket.id) {
                slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: `blocked: play ${data && data.cardNumer} (not your turn)` });
                return;
            }
            if (state.medicPending) {
                slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'blocked: play (medic pending)' });
                return;
            }

            const hand = isPlayer1 ? state.p1Hand : state.p2Hand;
            const cardIdx = hand.findIndex(c => {
                const itemNumer = (typeof c === 'object' ? c.numer : c);
                return String(itemNumer) === String(cardNumer);
            });

            if (cardIdx !== -1) {
                const side = isPlayer1 ? 'p1' : 'p2';
                let targetRow;

                // Handle position carefully, especially for Agile (4)
                let finalPos = pozycja;
                if (!isSpecial && finalPos === 4) {
                    finalPos = 1; // Default to Melee if not specified otherwise
                }

                const cardObj = cards.find(c => String(c.numer) === String(cardNumer));
                if (!cardObj) return;

                const isSpy = cardObj.moc === 'szpieg';
                const targetSide = isSpy ? (isPlayer1 ? 'p2' : 'p1') : side;
                const isWeather = ['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo'].includes(cardObj.moc);

               if (isWeather) {
    if (!state.board.weather) state.board.weather = [];

    const newMoc = cardObj.moc;
    const myGrave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;
    const mocOf = (wStr) => {
        const c = cards.find(x => String(x.numer) === String(wStr.split('-')[1]));
        return c ? c.moc : null;
    };
    const toGrave = (wStr) => {
        const [owner, num] = wStr.split('-');
        (owner === 'p1' ? state.p1Graveyard : state.p2Graveyard).push(num);
    };

    let weatherReplaced = [];
    state.weatherToGraveyard = false;
    const stormActive = state.board.weather.some(w => mocOf(w) === 'sztorm');

    if (newMoc === 'niebo') {
        // Czyste Niebo: cała pogoda + sama karta od razu na cmentarze
        weatherReplaced = [...state.board.weather];
        weatherReplaced.forEach(toGrave);
        state.board.weather = [];
        myGrave.push(cardNumer);
        state.weatherToGraveyard = true;
    } else if (stormActive && (newMoc === 'deszcz' || newMoc === 'mgla')) {
        // Sztorm jest aktywny: deszcz / mgła idą prosto na cmentarz
        myGrave.push(cardNumer);
        state.weatherToGraveyard = true;
    } else {
        // Sztorm zastępuje deszcz, mgłę i sztorm; reszta zastępuje same siebie
        for (let i = state.board.weather.length - 1; i >= 0; i--) {
            const wStr = state.board.weather[i];
            const m = mocOf(wStr);
            const replace = newMoc === 'sztorm'
                ? (m === 'deszcz' || m === 'mgla' || m === 'sztorm')
                : m === newMoc;
            if (replace) {
                weatherReplaced.push(wStr);
                state.board.weather.splice(i, 1);
                toGrave(wStr);
            }
        }
        state.board.weather.push(`${side}-${cardNumer}`);
    }

    hand.splice(cardIdx, 1);
    state.weatherReplaced = weatherReplaced;
    targetRow = 'weather';

                } else if (cardObj.moc === 'porz' && typeof cardObj.punkty !== 'number') {
                    // Porzoga ogólna: specjalna karta (np. 001) która NIE zostaje na planszy
                    // Trafia od razu do cmentarza po zagraniu (animacja z player preview -> cmentarz)
                    targetRow = 'graveyard_direct'; // nie trafia do żadnego rzędu planszy
                    if (isPlayer1) state.p1Graveyard.push(cardNumer);
                    else state.p2Graveyard.push(cardNumer);
                    hand.splice(cardIdx, 1);
                    // logged in unified play line below
                } else if (isSpecial) {
                    // Manekin (Decoy) logic - Swapping card from board back to hand
                    // Klient przy manekinie często nie wysyła pozycja/rowIdx → finalPos bywa undefined
                    // (log: "p1Sundefined"). Manekin i tak ląduje NA rzędzie jednostki, nie w S.
                    if (cardObj.moc === 'manek' && data.targetCardNumer && data.targetRow) {
                        const tRow = data.targetRow;
                        const tNum = data.targetCardNumer;
                        // Ustal finalPos z targetRow (np. p1R2 → 2) gdy klient nie podał pozycji
                        const rowPosMatch = String(tRow).match(/R(\d)$/);
                        if (rowPosMatch) finalPos = parseInt(rowPosMatch[1], 10);
                        targetRow = tRow;
                        const rowArray = state.board[tRow];
                        if (rowArray) {
                            const idx = rowArray.findIndex(n => String(n) === String(tNum));
                            if (idx !== -1) {
                                // Podmień kartę na planszy na 001 (Manekin) - w miejscu, bez sortowania
                                rowArray.splice(idx, 1, "001");
                                // Dodaj zabraną jednostkę do ręki
                                hand.push(tNum);
                                state.decoyDetails = {
                                    replacedNumer: tNum,
                                    row: tRow,
                                    index: idx
                                };
                                // decoy details logged in unified play line
                            }
                        }
                    } else {
                        if (finalPos === undefined || finalPos === null || finalPos === '') {
                            finalPos = 1;
                        }
                        targetRow = `${targetSide}S${finalPos}`;
                        // Inne karty specjalne (róg, iporz, grzybki) zostają w slocie S
                        state.board[targetRow] = cardNumer;
                    }
                    hand.splice(cardIdx, 1);
                } else {
                    targetRow = `${targetSide}R${finalPos}`;
                    if (state.board[targetRow]) {
                        state.board[targetRow].push(cardNumer);
                    } else {
                        slogError('G CLS', { lobby: gameCode, actor: serverActor(), msg: `target row ${targetRow} missing on board` });
                        targetRow = `${targetSide}R1`;
                        state.board[targetRow].push(cardNumer);
                    }
                    sortRowByBasePower(state.board[targetRow]);
                    if (cardObj.moc === 'porz' && typeof cardObj.punkty === 'number') {
                        landingSlot = {
                            row: targetRow,
                            index: state.board[targetRow].lastIndexOf(cardNumer)
                        };
                    }
                    hand.splice(cardIdx, 1);

                    // Wezwanie (Muster) - po każdym push sortujemy rząd, indeksy liczymy na końcu
                    if (cardObj.summon && cardObj.moc === 'wezwanie') {
                        const summonIds = cardObj.summon.split(',').map(s => s.trim());
                        const deck = isPlayer1 ? state.p1Deck : state.p2Deck;

                        // Z ręki
                        for (let i = hand.length - 1; i >= 0; i--) {
                            const cNum = typeof hand[i] === 'object' ? hand[i].numer : hand[i];
                            if (summonIds.includes(String(cNum))) {
                                const sCardObj = cards.find(x => String(x.numer) === String(cNum));
                                const sPos = sCardObj ? (sCardObj.pozycja || 1) : 1;
                                const sTargetRow = `${targetSide}R${sPos}`;
                                if (!state.board[sTargetRow]) state.board[sTargetRow] = [];
                                state.board[sTargetRow].push(cNum);
                                sortRowByBasePower(state.board[sTargetRow]);
                                hand.splice(i, 1);
                                musteredCount++;
                                musteredDetails.push({
                                    numer: String(cNum),
                                    source: 'hand',
                                    row: sTargetRow,
                                    index: -1
                                });
                            }
                        }
                        // Z talii
                        for (let i = deck.length - 1; i >= 0; i--) {
                            const cNum = typeof deck[i] === 'object' ? deck[i].numer : deck[i];
                            if (summonIds.includes(String(cNum))) {
                                const sCardObj = cards.find(x => String(x.numer) === String(cNum));
                                const sPos = sCardObj ? (sCardObj.pozycja || 1) : 1;
                                const sTargetRow = `${targetSide}R${sPos}`;
                                if (!state.board[sTargetRow]) state.board[sTargetRow] = [];
                                state.board[sTargetRow].push(cNum);
                                sortRowByBasePower(state.board[sTargetRow]);
                                deck.splice(i, 1);
                                musteredCount++;
                                musteredDetails.push({
                                    numer: String(cNum),
                                    source: 'deck',
                                    row: sTargetRow,
                                    index: -1
                                });
                            }
                        }
                        // Indeksy z aktualnego (posortowanego) stanu rzędów
                        musteredDetails = reindexMusteredDetails(musteredDetails, state.board);
                    }

                    // Berserk played into Grzybki check (handled below)
                    // Medic logic (Medyk)
                    // WAŻNE: nie emituj medic-revive-prompt synchronicznie tutaj.
                    // board-updated (animacja + renderAll) leci dopiero na końcu play-card
                    // i potrafi zamknąć / zablokować powiękę otwartą wcześniej → freeze (medicPending).
                    // Prompt odkładamy do po board-updated (setTimeout), tak jak przy chain medyku.
                    if (cardObj.moc === 'medyk') {
                        const grave = isPlayer1 ? state.p1Graveyard : state.p2Graveyard;
                        const reviveable = getReviveableCards(grave);

                        if (reviveable.length > 0) {
                            const isEmhyr2005Active = String(game.player1Leader) === '2005' || String(game.player2Leader) === '2005';
                            if (isEmhyr2005Active && !cardObj.bohater) {
                                const randIdx = Math.floor(Math.random() * reviveable.length);
                                const randomCardNumer = reviveable[randIdx];
                                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Emhyr chain revived ${randomCardNumer}` });
                                state.medicPending = true;
                                setTimeout(() => {
                                    executeMedicResurrection(game, gameCode, socket, io, isPlayer1, randomCardNumer, null);
                                }, 800);
                            } else {
                                state.medicPending = true;
                                state._pendingMedicReviveable = reviveable.slice();
                                slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `played ${cardNumer} on ${targetRow} (medic, pending ${reviveable.length})` });
                            }
                        }
                    }
                }

                // Transformacja Berserkerów pod wpływem Grzybków (000 lub 504)
                berserkTransformed = checkAndApplyBerserkTransformations(state.board);
                if (cardObj.moc === 'grzybki') {
                    grzybkiApplied = berserkTransformed.length > 0;
                } else if (berserkTransformed.length > 0) {
                    grzybkiApplied = true;
                }

                // Scorch logic (Pożoga ogólna i rzędowa) - Oblicza EFEKTYWNE punkty (z bufami)
                if (cardObj.moc === 'porz' || cardObj.moc === 'iporz') {
                    let rowsToCheck = [];
                    if (cardObj.moc === 'porz') {
                        // Porzoga ogólna: wszystkie rzędy obu graczy
                        rowsToCheck = ['p1R1', 'p1R2', 'p1R3', 'p2R1', 'p2R2', 'p2R3'];
                    } else if (cardObj.moc === 'iporz') {
                        // iporz: rząd przeciwnika na tej samej pozycji co zagrana karta
                        // targetSide to własna strona gracza, więc opp to odwrotność
                        const mySide = isPlayer1 ? 'p1' : 'p2';
                        const oppSideKey = isPlayer1 ? 'p2' : 'p1';
                        const oppRow = `${oppSideKey}R${finalPos}`;
                        if (state.board[oppRow]) {
                            rowsToCheck = [oppRow];
                        }
                    }

                    // Oblicz efektywną siłę dla każdej karty (uwzględniając buffy)
                    let maxVal = -1;
                    let targets = []; // Array of { row, index, num, effectivePts }

                    rowsToCheck.forEach(rKey => {
                        const rArray = state.board[rKey] || [];
                        rArray.forEach((cNum, idx) => {
                            const c = cards.find(x => String(x.numer) === String(cNum));
                            if (!c || c.bohater || typeof c.punkty !== 'number') return; // Pomijamy bohaterów
                            const effPts = calculateEffectivePower(cNum, rKey, state.board, state);
                            if (effPts < 0) return; // bohater lub specjalna -> skip
                            if (effPts > maxVal) {
                                maxVal = effPts;
                                targets = [{ row: rKey, index: idx, num: cNum, effectivePts: effPts }];
                            } else if (effPts === maxVal) {
                                targets.push({ row: rKey, index: idx, num: cNum, effectivePts: effPts });
                            }
                        });
                    });

                    // Jeśli iporz: sumę rzędu efektywną musi mieć >= 10 (w tym z bohaterami)
                    let proceedScorch = true;
                    if (cardObj.moc === 'iporz' && rowsToCheck.length === 1) {
                        let rowSum = 0;
                        (state.board[rowsToCheck[0]] || []).forEach(n => {
                            const c = cards.find(x => String(x.numer) === String(n));
                            if (!c) return;
                            if (c.bohater) {
                                rowSum += (typeof c.punkty === 'number' ? c.punkty : 0);
                            } else {
                                const effPts = calculateEffectivePower(n, rowsToCheck[0], state.board, state);
                                if (effPts >= 0) rowSum += effPts;
                            }
                        });
                        if (rowSum < 10) {
                            proceedScorch = false;
                            slogDebug('G CLS', { lobby: gameCode, actor: serverActor(), msg: `iporz: opp row sum ${rowSum} < 10, no scorch` });
                        }
                    }

                    if (proceedScorch && maxVal >= 0) {
                        // Unikalne i od tyłu by indeksy się nie psuły podczas usuwania
                        targets.sort((a, b) => b.index - a.index).forEach(t => {
                            state.board[t.row].splice(t.index, 1);
                            if (t.row.startsWith('p1')) state.p1Graveyard.push(t.num);
                            else state.p2Graveyard.push(t.num);
                            scorchDestroyed.push(t.num);
                        });
                        // included in unified play line
                    }
                }


                if (isSpy) {
                    const deck = isPlayer1 ? state.p1Deck : state.p2Deck;
                    for (let i = 0; i < 2 && deck.length > 0; i++) {
                        const randIdx = Math.floor(Math.random() * deck.length);
                        spyDrawn.push(deck.splice(randIdx, 1)[0]);
                    }
                    hand.push(...spyDrawn);
                    // included in unified play line
                }

                // Sprawdź czy przeciwnik spasował. Jeśli tak, tura wraca do zagrywającego
                const oppSide = isPlayer1 ? 'p2' : 'p1';

                if (!state.medicPending) {
                    if (state[oppSide + 'Passed']) {
                        // Tura zostaje u obecnego gracza
                        slogDebug('G CLS', { lobby: gameCode, actor: serverActor(), msg: `${oppSide} passed, turn stays` });
                    } else {
                        // Normalna zmiana tury
                        const nextPlayer = isPlayer1 ? game.player2 : game.player1;
                        state.currentTurn = nextPlayer;
                    }
                }

                {
                    const bits = [];
                    if (targetRow && targetRow !== 'graveyard_direct') bits.push(`on ${targetRow}`);
                    if (isSpy && spyDrawn.length) bits.push(`spy, drew ${cardsList(spyDrawn)}`);
                    if (musteredDetails && musteredDetails.length) {
                        const nums = musteredDetails.map(m => m.numer);
                        bits.push(`muster ${cardsList(nums)}`);
                    }
                    if (scorchDestroyed && scorchDestroyed.length) bits.push(`scorch, destroyed ${cardsList(scorchDestroyed)}`);
                    if (state.decoyDetails && state.decoyDetails.replacedNumer) bits.push(`decoy: ${state.decoyDetails.replacedNumer} -> hand`);
                    if (cardObj && cardObj.moc === 'porz' && typeof cardObj.punkty !== 'number') bits.push('scorch');
                    const suffix = bits.length ? ` (${bits.join(', ')})` : '';
                    const where = (targetRow && targetRow !== 'graveyard_direct') ? '' : '';
                    // prefer "played X on row" when row known
                    let msg;
                    if (targetRow && targetRow !== 'graveyard_direct') {
                        const rest = bits.filter(b => !b.startsWith('on '));
                        msg = `played ${cardNumer} on ${targetRow}` + (rest.length ? ` (${rest.join(', ')})` : '');
                    } else {
                        msg = `played ${cardNumer}` + suffix;
                    }
                    slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg });
                }

                // po pożodze (splice przesuwa indeksy) – rzędy zostają posortowane, więc
                // wystarczy ponownie przeliczyć indeksy kart wezwanych
                if (scorchDestroyed && scorchDestroyed.length) {
                    sortAllRows(state.board);
                    if (musteredDetails.length) {
                        musteredDetails = reindexMusteredDetails(musteredDetails, state.board);
                    }
                }

                // Indeks zagranej karty PO sortowaniu (z pominięciem slotów kart wezwanych)
                let searchCardNumer = cardNumer;
                if (cardObj.moc === 'berserk' && cardObj.summon) {
                    const wasTransformed = berserkTransformed.some(t => String(t.from) === String(cardNumer) && t.row === targetRow);
                    if (wasTransformed) {
                        searchCardNumer = cardObj.summon;
                    }
                }
                let playedIndex = (targetRow && targetRow !== 'weather' && Array.isArray(state.board[targetRow]))
                    ? findPlayedCardIndex(state.board[targetRow], searchCardNumer, musteredDetails, targetRow)
                    : -1;

                if (playedIndex === -1 && landingSlot && scorchDestroyed && scorchDestroyed.includes(cardNumer)) {
                    playedIndex = landingSlot.index;
                }

                // Synchronize all clients
                io.to(gameCode).emit('board-updated', {
                    board: state.board,
                    currentTurn: state.currentTurn,
                    p1HandCount: state.p1Hand.length,
                    p2HandCount: state.p2Hand.length,
                    // Zawsze wysyłaj pełną rękę dla synchronizacji
                    p1Hand: state.p1Hand,
                    p2Hand: state.p2Hand,
                    p1Lives: state.p1Lives,
                    p2Lives: state.p2Lives,
                    p1Passed: state.p1Passed,
                    p2Passed: state.p2Passed,
                    p1LeaderUsed: state.p1LeaderUsed,
                    p2LeaderUsed: state.p2LeaderUsed,
                    p1LeaderBlocked: state.p1LeaderBlocked,
                    p2LeaderBlocked: state.p2LeaderBlocked,
                    medicPending: !!state.medicPending,
                    p1Graveyard: state.p1Graveyard,
                    p2Graveyard: state.p2Graveyard,
                    musteredCount: musteredCount || 0,
                    musteredDetails: musteredDetails,
                    spyDrawn: spyDrawn,
                    spyPlayer: isPlayer1 ? 'p1' : 'p2',
                    grzybkiApplied: grzybkiApplied,
                    berserkTransformed: berserkTransformed,
                    scorchDestroyed: scorchDestroyed || [],
                    lastPlayedCard: cardNumer,
                    lastPlayedBy: isPlayer1 ? 'p1' : 'p2',
                    porzogaDestroyed: scorchDestroyed || [],
                    decoyDetails: state.decoyDetails || null,
                    weatherReplaced: state.weatherReplaced || [],
                    weatherToGraveyard: !!state.weatherToGraveyard,
                    targetSlot: (targetRow && playedIndex >= 0) ? {
                        row: targetRow,
                        index: playedIndex
                    } : null
                });

                // Reset temporary states
                state.decoyDetails = null;
                state.weatherReplaced = null;
                state.weatherToGraveyard = false;

                // Also emit to opponent explicitly if needed (though io.to(gameCode) covers it)
                const targetId = isPlayer1 ? game.player2 : game.player1;
                if (targetId) {
                    io.to(targetId).emit('opponent-game-update', {
                        handCount: hand.length,
                        board: state.board,
                        graveyard: isPlayer1 ? state.p1Graveyard : state.p2Graveyard
                    });
                }

                // Prompt medyka DOPIERO po board-updated (klient skończy animację / renderAll).
                // Wcześniejsze emitowanie zamykało powiękę i zostawiało medicPending → freeze.
                if (state.medicPending && state._pendingMedicReviveable && state._pendingMedicReviveable.length > 0) {
                    const reviveableForPrompt = state._pendingMedicReviveable;
                    state._pendingMedicReviveable = null;
                    setTimeout(() => {
                        if (!game.gameState || !game.gameState.medicPending) return;
                        if (game.gameState.currentTurn !== socket.id) return;
                        socket.emit('medic-revive-prompt', { graveyard: reviveableForPrompt });
                    }, 600);
                }
            } else {
                const playerSide = isPlayer1 ? 'P1' : 'P2';
                slogWarn('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: `blocked: play ${cardNumer} (card not in hand)` });
                socket.emit('play-error', { error: 'Card not in hand' });
            }
        }
    });

    socket.on('play-medic-resurrection', (data) => {
        const { gameCode, isPlayer1, cardNumer, targetRow } = data;
        const game = games[gameCode];
        if (game && game.gameState && game.gameState.medicPending) {
            const state = game.gameState;
            const myTurn = state.currentTurn === socket.id;
            if (!myTurn) return;

            executeMedicResurrection(game, gameCode, socket, io, isPlayer1, cardNumer, targetRow);
        }
    });

    socket.on('medic-cancel', (data) => {
        const { gameCode, isPlayer1 } = data;
        const game = games[gameCode];
        if (game && game.gameState && game.gameState.medicPending) {
            const state = game.gameState;
            if (state.currentTurn !== socket.id) return;

            state.medicPending = false;
            state._pendingMedicReviveable = null;
            slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'medic cancelled' });

            // Zmień turę jeśli przeciwnik nie spasował
            const oppSide = isPlayer1 ? 'p2' : 'p1';
            if (!state[oppSide + 'Passed']) {
                const nextPlayer = isPlayer1 ? game.player2 : game.player1;
                state.currentTurn = nextPlayer;
            }

            io.to(gameCode).emit('board-updated', {
                board: state.board,
                currentTurn: state.currentTurn,
                p1HandCount: state.p1Hand.length,
                p2HandCount: state.p2Hand.length,
                p1Lives: state.p1Lives,
                p2Lives: state.p2Lives,
                p1Passed: state.p1Passed,
                p2Passed: state.p2Passed,
                p1LeaderUsed: state.p1LeaderUsed,
                p2LeaderUsed: state.p2LeaderUsed,
                p1LeaderBlocked: state.p1LeaderBlocked,
                p2LeaderBlocked: state.p2LeaderBlocked,
                medicPending: !!state.medicPending,
                p1Graveyard: state.p1Graveyard,
                p2Graveyard: state.p2Graveyard,
                p1Hand: state.p1Hand,
                p2Hand: state.p2Hand
            });
        }
    });

    socket.on('pass-turn', (data) => {
        const { gameCode, isPlayer1 } = data;
        const game = games[gameCode];
        if (game && game.gameState) {
            const state = game.gameState;
            const mySide = isPlayer1 ? 'p1' : 'p2';
            if (state[mySide + 'Passed']) return; // Debounce server-side
            if (state.medicPending) {
                slog('G CLS', { lobby: gameCode, actor: resolvePlayerLabel(socket, game), msg: 'blocked: pass (medic pending)' });
                return;
            }

            state[mySide + 'Passed'] = true;

            if (state.p1Passed && state.p2Passed) {
                evaluateRound(gameCode, game, state, io);
            } else {
                slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: 'passed' });
                io.to(gameCode).emit('player-passed', { isPlayer1 });

                state.currentTurn = isPlayer1 ? game.player2 : game.player1;
                io.to(gameCode).emit('board-updated', {
                    board: state.board,
                    currentTurn: state.currentTurn,
                    p1HandCount: state.p1Hand.length,
                    p2HandCount: state.p2Hand.length,
                    p1Hand: state.p1Hand, // Sync hand even on pass
                    p2Hand: state.p2Hand,
                    p1Lives: state.p1Lives,
                    p2Lives: state.p2Lives,
                    p1Passed: state.p1Passed,
                    p2Passed: state.p2Passed,
                    p1LeaderUsed: state.p1LeaderUsed,
                    p2LeaderUsed: state.p2LeaderUsed,
                    p1LeaderBlocked: state.p1LeaderBlocked,
                    p2LeaderBlocked: state.p2LeaderBlocked,
                    medicPending: !!state.medicPending,
                    grzybkiApplied: null // Reset for turn
                });
            }
        }
    });

    function evaluateRound(gameCode, game, state, io) {
        const checkWeather = (type) => {
            return state.board.weather && state.board.weather.some(wStr => {
                const wNum = wStr.split('-')[1]; // rozbicie np. "p1-021"
                const wCard = cards.find(c => String(c.numer) === String(wNum));
                return wCard && (wCard.moc === type || wCard.moc === 'sztorm' && (type === 'mgla' || type === 'deszcz'));
            });
        };

        const calculateRowScore = (rowCards, specialSlotVal, weatherActive, rowSide) => {
            let rowDict = {};
            let moraleCount = 0;
            let specialSlotHorn = false;
            let unitHornCount = 0;

            if (specialSlotVal) {
                const sCard = cards.find(c => String(c.numer) === String(specialSlotVal));
                if (sCard && sCard.moc === 'rog') specialSlotHorn = true;
            }

            if (!rowCards || rowCards.length === 0) return 0;

            const leaderForSide = rowSide === 'p1' ? state.p1Leader : state.p2Leader;
            const leaderBlocked = rowSide === 'p1' ? state.p1LeaderBlocked : state.p2LeaderBlocked;
            const hasBran = String(leaderForSide) === '5001' && !leaderBlocked;

            rowCards.forEach(cardNum => {
                const card = cards.find(c => String(c.numer) === String(cardNum));
                if (card && typeof card.punkty === 'number') {
                    if (!rowDict[card.numer]) rowDict[card.numer] = { count: 0, card: card };
                    rowDict[card.numer].count++;
                    if (card.moc === 'morale') moraleCount++;
                    if (!card.bohater && card.moc === 'rog') unitHornCount++;
                }
            });

            let sum = 0;
            Object.values(rowDict).forEach(group => {
                const c = group.card;
                const count = group.count;

                if (c.bohater) {
                    sum += c.punkty * count;
                } else {
                    let pts = (weatherActive && c.punkty > 0) ? (hasBran ? Math.max(1, Math.floor(c.punkty / 2)) : 1) : c.punkty;
                    if (c.moc === 'wiez') {
                        const bondIds = new Set([String(c.numer)]);
                        if (c.summon) {
                            c.summon.split(',').map(s => s.trim()).forEach(id => bondIds.add(String(id)));
                        }
                        const bondCount = rowCards.filter(n => bondIds.has(String(n))).length;
                        pts *= bondCount;
                    }

                    let mBuff = (c.moc === 'morale') ? (moraleCount - 1) : moraleCount;
                    if (mBuff > 0) pts += mBuff;

                    const receivesHorn = specialSlotHorn || (c.moc === 'rog' ? unitHornCount > 1 : unitHornCount > 0);
                    if (receivesHorn) pts *= 2;
                    sum += pts * count;
                }
            });
            return sum;
        };

        const mrozActive = checkWeather('mroz');
        const mglaActive = checkWeather('mgla');
        const deszczActive = checkWeather('deszcz');

        const p1Score = calculateRowScore(state.board.p1R1, state.board.p1S1, mrozActive, 'p1') +
            calculateRowScore(state.board.p1R2, state.board.p1S2, mglaActive, 'p1') +
            calculateRowScore(state.board.p1R3, state.board.p1S3, deszczActive, 'p1');

        const p2Score = calculateRowScore(state.board.p2R1, state.board.p2S1, mrozActive, 'p2') +
            calculateRowScore(state.board.p2R2, state.board.p2S2, mglaActive, 'p2') +
            calculateRowScore(state.board.p2R3, state.board.p2S3, deszczActive, 'p2');

        let roundResult = 'draw';
        let nilfgaardDrawWin = { p1: false, p2: false };
        if (p1Score > p2Score) {
            roundResult = 'p1';
            state.p2Lives -= 1;
        } else if (p2Score > p1Score) {
            roundResult = 'p2';
            state.p1Lives -= 1;
        } else {
            // Remis punktowy! Sprawdź zdolność Nilfgaardu:
            const p1Nilf = state.p1Faction === '2';
            const p2Nilf = state.p2Faction === '2';
            if (p1Nilf && !p2Nilf) {
                roundResult = 'p1';
                state.p2Lives -= 1;
                nilfgaardDrawWin.p1 = true;
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Nilfgaard draw-win for ${resolveSideLabel(game, true)}` });
            } else if (p2Nilf && !p1Nilf) {
                roundResult = 'p2';
                state.p1Lives -= 1;
                nilfgaardDrawWin.p2 = true;
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Nilfgaard draw-win for ${resolveSideLabel(game, false)}` });
            } else {
                state.p1Lives -= 1;
                state.p2Lives -= 1;
            }
        }

        // Zdolność Potworów: zatrzymanie 1 losowej jednostki (nie-bohatera) na polu bitwy
        function isEligibleMonsterUnit(cardNumer) {
            const c = cards.find(x => String(x.numer) === String(cardNumer));
            if (!c) return false;
            if (c.bohater) return false;
            if (typeof c.punkty !== 'number' || c.typ === 'specjalna') return false;
            const EXCLUDED_NUMERS = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
            if (EXCLUDED_NUMERS.includes(String(cardNumer))) return false;
            if (['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo', 'rog', 'porz', 'manek'].includes(c.moc)) return false;
            return true;
        }

        let p1MonsterKept = null;
        if (state.p1Faction === '4') {
            const p1Eligible = [];
            ['p1R1', 'p1R2', 'p1R3'].forEach(r => {
                (state.board[r] || []).forEach((cNum, idx) => {
                    if (isEligibleMonsterUnit(cNum)) {
                        p1Eligible.push({ row: r, index: idx, numer: cNum });
                    }
                });
            });
            if (p1Eligible.length > 0) {
                p1MonsterKept = p1Eligible[Math.floor(Math.random() * p1Eligible.length)];
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Monsters kept ${p1MonsterKept.numer} for ${resolveSideLabel(game, true)}` });
            }
        }

        let p2MonsterKept = null;
        if (state.p2Faction === '4') {
            const p2Eligible = [];
            ['p2R1', 'p2R2', 'p2R3'].forEach(r => {
                (state.board[r] || []).forEach((cNum, idx) => {
                    if (isEligibleMonsterUnit(cNum)) {
                        p2Eligible.push({ row: r, index: idx, numer: cNum });
                    }
                });
            });
            if (p2Eligible.length > 0) {
                p2MonsterKept = p2Eligible[Math.floor(Math.random() * p2Eligible.length)];
                slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Monsters kept ${p2MonsterKept.numer} for ${resolveSideLabel(game, false)}` });
            }
        }
        const monstersKept = { p1: p1MonsterKept, p2: p2MonsterKept };

        {
            if (!game.roundScoresHistory) game.roundScoresHistory = [];
            game.roundScoresHistory.push({ p1: p1Score, p2: p2Score, result: roundResult });
            const winnerLabel = roundResult === 'p1' ? resolveSideLabel(game, true)
                : roundResult === 'p2' ? resolveSideLabel(game, false) : 'draw';
            const rn = state.roundNumber || game.roundScoresHistory.length;
            slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `round ${rn} ended: ${resolveSideLabel(game, true)} ${p1Score} : ${p2Score} ${resolveSideLabel(game, false)}, winner ${winnerLabel}` });
        }
        io.to(gameCode).emit('round-ended', {
            p1Score, p2Score, roundResult, p1Lives: state.p1Lives, p2Lives: state.p2Lives,
            p1Hand: state.p1Hand, p2Hand: state.p2Hand,
            nilfgaardDrawWin,
            monstersKept
        });

        // Let client know cards are about to be cleared (for klikZabranieSound)
        setTimeout(() => {
            io.to(gameCode).emit('board-clearing', { klikZabranie: true });
        }, 3000);

        // Timeout to start next round assuming game is not over
        setTimeout(() => {
            if (state.p1Lives <= 0 || state.p2Lives <= 0) {
                let gameResult = 'draw';
                if (state.p1Lives > 0 && state.p2Lives <= 0) gameResult = 'p1';
                else if (state.p2Lives > 0 && state.p1Lives <= 0) gameResult = 'p2';
                else if (state.p1Lives <= 0 && state.p2Lives <= 0) {
                    const p1Nilf = state.p1Faction === '2';
                    const p2Nilf = state.p2Faction === '2';
                    if (p1Nilf && !p2Nilf) gameResult = 'p1';
                    else if (p2Nilf && !p1Nilf) gameResult = 'p2';
                    else gameResult = 'draw';
                }
                game.gameEnded = true;
                game.status = 'ended';
                {
                    const hist = game.roundScoresHistory || [];
                    const r = (i) => hist[i] || { p1: 0, p2: 0 };
                    const winnerLabel = gameResult === 'p1' ? resolveSideLabel(game, true)
                        : gameResult === 'p2' ? resolveSideLabel(game, false) : 'draw';
                    const p1n = resolveSideLabel(game, true);
                    const p2n = resolveSideLabel(game, false);
                    slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `game over, winner ${winnerLabel} | ${p1n} r1: ${r(0).p1}, r2: ${r(1).p1}, r3: ${r(2).p1} | ${p2n} r1: ${r(0).p2}, r2: ${r(1).p2}, r3: ${r(2).p2}` });
                }
                io.to(gameCode).emit('game-over', { gameResult });
            } else {
                // Before clearing, scan for wezwarniezza effects (Cow/Kambi)
                let cowTransformed = false;
                const pendingSummons = [];
                if (state.board) {
                    Object.keys(state.board).forEach(rKey => {
                        const rArray = state.board[rKey];
                        if (Array.isArray(rArray)) {
                            rArray.forEach(cNum => {
                                const c = cards.find(x => String(x.numer) === String(cNum));
                                if (c && c.moc === 'wezwarniezza' && c.summon) {
                                    const summonedCard = cards.find(x => String(x.numer) === String(c.summon));
                                    let targetPos = 1;
                                    if (summonedCard && summonedCard.pozycja) {
                                        targetPos = (summonedCard.pozycja === 4) ? 1 : summonedCard.pozycja;
                                    }
                                    const targetSide = rKey.startsWith('p1') ? 'p1' : 'p2';
                                    const targetRow = `${targetSide}R${targetPos}`;
                                    pendingSummons.push({ side: targetSide, num: c.summon, row: targetRow });
                                    if (c.numer === '023') cowTransformed = true;
                                }
                            });
                        }
                    });

                    // Before clearing, move board cards to graveyard (omijając zatrzymane karty Potworów)
                    ['p1R1', 'p1R2', 'p1R3'].forEach(r => {
                        (state.board[r] || []).forEach((cNum, idx) => {
                            if (p1MonsterKept && p1MonsterKept.row === r && p1MonsterKept.index === idx) {
                                return;
                            }
                            state.p1Graveyard.push(cNum);
                        });
                    });
                    if (state.board.p1S1) state.p1Graveyard.push(state.board.p1S1);
                    if (state.board.p1S2) state.p1Graveyard.push(state.board.p1S2);
                    if (state.board.p1S3) state.p1Graveyard.push(state.board.p1S3);

                    ['p2R1', 'p2R2', 'p2R3'].forEach(r => {
                        (state.board[r] || []).forEach((cNum, idx) => {
                            if (p2MonsterKept && p2MonsterKept.row === r && p2MonsterKept.index === idx) {
                                return;
                            }
                            state.p2Graveyard.push(cNum);
                        });
                    });
                    if (state.board.p2S1) state.p2Graveyard.push(state.board.p2S1);
                    if (state.board.p2S2) state.p2Graveyard.push(state.board.p2S2);
                    if (state.board.p2S3) state.p2Graveyard.push(state.board.p2S3);
                }

                state.board = {
                    p1R1: [], p1R2: [], p1R3: [], p2R1: [], p2R2: [], p2R3: [],
                    p1S1: null, p1S2: null, p1S3: null, p2S1: null, p2S2: null, p2S3: null,
                    weather: []
                };

                // Zatrzymane karty Potworów
                if (p1MonsterKept) {
                    state.board[p1MonsterKept.row].push(p1MonsterKept.numer);
                }
                if (p2MonsterKept) {
                    state.board[p2MonsterKept.row].push(p2MonsterKept.numer);
                }

                // Apply wezwarniezza summons to the fresh board
                pendingSummons.forEach(s => {
                    if (state.board[s.row]) state.board[s.row].push(s.num);
                });
                state.p1Passed = false;
                state.p2Passed = false;

                // Numer nowej rundy
                state.roundNumber = (state.roundNumber || 1) + 1;

                // Zdolność Skellige (frakcja 5): W 3. rundzie przywraca 2 losowe jednostki z cmentarza
                const skelligeResurrect = { p1: [], p2: [] };
                function isEligibleSkelligeResurrect(cardNumer) {
                    const c = cards.find(x => String(x.numer) === String(cardNumer));
                    if (!c) return false;
                    if (c.bohater) return false;
                    if (typeof c.punkty !== 'number' || c.typ === 'specjalna') return false;
                    const EXCLUDED_NUMERS = ['000', '001', '002', '003', '004', '005', '006', '007', '008'];
                    if (EXCLUDED_NUMERS.includes(String(cardNumer))) return false;
                    if (['mroz', 'mgla', 'deszcz', 'sztorm', 'niebo', 'rog', 'porz', 'manek'].includes(c.moc)) return false;
                    return true;
                }

                if (state.roundNumber === 3) {
                    if (state.p1Faction === '5' && state.p1Graveyard && state.p1Graveyard.length > 0) {
                        const eligibleIndices = [];
                        state.p1Graveyard.forEach((cNum, idx) => {
                            if (isEligibleSkelligeResurrect(cNum)) eligibleIndices.push(idx);
                        });
                        const countToRes = Math.min(2, eligibleIndices.length);
                        for (let i = 0; i < countToRes; i++) {
                            const randIdx = Math.floor(Math.random() * eligibleIndices.length);
                            const graveIdx = eligibleIndices.splice(randIdx, 1)[0];
                            const cardNum = state.p1Graveyard[graveIdx];
                            const cObj = cards.find(x => String(x.numer) === String(cardNum));
                            const pos = cObj ? (cObj.pozycja || 1) : 1;
                            const targetRow = (pos === 2 ? 'p1R2' : (pos === 3 ? 'p1R3' : 'p1R1'));
                            state.board[targetRow].push(cardNum);
                            skelligeResurrect.p1.push({ numer: cardNum, row: targetRow });
                            slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Skellige revived ${cardNum} for ${resolveSideLabel(game, true)}` });
                        }
                        skelligeResurrect.p1.forEach(item => {
                            const idx = state.p1Graveyard.indexOf(item.numer);
                            if (idx !== -1) state.p1Graveyard.splice(idx, 1);
                        });
                    }

                    if (state.p2Faction === '5' && state.p2Graveyard && state.p2Graveyard.length > 0) {
                        const eligibleIndices = [];
                        state.p2Graveyard.forEach((cNum, idx) => {
                            if (isEligibleSkelligeResurrect(cNum)) eligibleIndices.push(idx);
                        });
                        const countToRes = Math.min(2, eligibleIndices.length);
                        for (let i = 0; i < countToRes; i++) {
                            const randIdx = Math.floor(Math.random() * eligibleIndices.length);
                            const graveIdx = eligibleIndices.splice(randIdx, 1)[0];
                            const cardNum = state.p2Graveyard[graveIdx];
                            const cObj = cards.find(x => String(x.numer) === String(cardNum));
                            const pos = cObj ? (cObj.pozycja || 1) : 1;
                            const targetRow = (pos === 2 ? 'p2R2' : (pos === 3 ? 'p2R3' : 'p2R1'));
                            state.board[targetRow].push(cardNum);
                            skelligeResurrect.p2.push({ numer: cardNum, row: targetRow });
                            slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Skellige revived ${cardNum} for ${resolveSideLabel(game, false)}` });
                        }
                        skelligeResurrect.p2.forEach(item => {
                            const idx = state.p2Graveyard.indexOf(item.numer);
                            if (idx !== -1) state.p2Graveyard.splice(idx, 1);
                        });
                    }
                }

                // Po wszystkich pushach na świeżą planszę (zatrzymane potwory, wezwania krowy,
                // wskrzeszenia Skellige) – posortuj rzędy po bazowych punktach
                sortAllRows(state.board);
                checkAndApplyBerserkTransformations(state.board);

                // Sloty zatrzymanych potworów PO sortowaniu (indeks mógł się przesunąć)
                const keptSlot = (kept) => {
                    if (!kept) return null;
                    return { row: kept.row, index: findCardIndexInRow(state.board[kept.row], kept.numer) };
                };
                const monstersKeptSlots = { p1: keptSlot(p1MonsterKept), p2: keptSlot(p2MonsterKept) };

                // Loser goes first or random if draw
                if (roundResult === 'p1') state.currentTurn = game.player2;
                else if (roundResult === 'p2') state.currentTurn = game.player1;
                else state.currentTurn = Math.random() < 0.5 ? game.player1 : game.player2;

                // Northern Realms Ability: Draw card on win
                let p1NrDraw = false;
                let p2NrDraw = false;
                if (roundResult === 'p1' && state.p1Faction === '1') {
                    if (state.p1Deck.length > 0) {
                        const card = state.p1Deck.splice(Math.floor(Math.random() * state.p1Deck.length), 1)[0];
                        state.p1Hand.push(card);
                        p1NrDraw = true;
                        slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Northern Realms: ${resolveSideLabel(game, true)} drew ${card}` });
                    }
                } else if (roundResult === 'p2' && state.p2Faction === '1') {
                    if (state.p2Deck.length > 0) {
                        const card = state.p2Deck.splice(Math.floor(Math.random() * state.p2Deck.length), 1)[0];
                        state.p2Hand.push(card);
                        p2NrDraw = true;
                        slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: `Northern Realms: ${resolveSideLabel(game, false)} drew ${card}` });
                    }
                }

                io.to(gameCode).emit('next-round-started', {
                    board: state.board,
                    currentTurn: state.currentTurn,
                    p1Graveyard: state.p1Graveyard,
                    p2Graveyard: state.p2Graveyard,
                    p1HandCount: state.p1Hand.length,
                    p2HandCount: state.p2Hand.length,
                    p1Hand: state.p1Hand,
                    p2Hand: state.p2Hand,
                    northernRealmsDraw: { p1: p1NrDraw, p2: p2NrDraw },
                    cowTransformed: cowTransformed,
                    monstersKept: monstersKept,
                    monstersKeptSlots: monstersKeptSlots,
                    skelligeResurrect: skelligeResurrect,
                    roundNumber: state.roundNumber
                });
            }
        }, 5000);
    }

    // --- REWANŻ ---
    socket.on('request-rematch', (data) => {
        const { gameCode, isPlayer1 } = data;
        const game = games[gameCode];
        if (!game) return;

        // Oznacz gracza jako chcącego rewanżu
        if (isPlayer1) game.p1WantsRematch = true;
        else game.p2WantsRematch = true;
        slog('G CLS', { lobby: gameCode, actor: resolveSideLabel(game, isPlayer1), msg: 'requested rematch' });

        // Powiadom przeciwnika, że ktoś chce rewanżu
        const oppId = isPlayer1 ? game.player2 : game.player1;
        if (oppId) {
            io.to(oppId).emit('opponent-wants-rematch');
        }

        // Jeśli obaj chcą rewanżu — restartuj grę
        if (game.p1WantsRematch && game.p2WantsRematch) {
            game.p1WantsRematch = false;
            game.p2WantsRematch = false;

            // Reset stanu
            game.p1Swaps = 0;
            game.p2Swaps = 0;
            game.p1MulliganDone = false;
            game.p2MulliganDone = false;
            if (game.mulliganTimer) { clearInterval(game.mulliganTimer); game.mulliganTimer = null; }

            game.gameState = {
                roundNumber: 1,
                p1Hand: [], p1Deck: game.player1FullDeck ? [...game.player1FullDeck] : [],
                p1Graveyard: [], p1MulliganRejects: [],
                p1Faction: game.player1Faction,
                p2Hand: [], p2Deck: game.player2FullDeck ? [...game.player2FullDeck] : [],
                p2Graveyard: [], p2MulliganRejects: [],
                p2Faction: game.player2Faction,
                p1Lives: 2, p2Lives: 2,
                p1Passed: false, p2Passed: false,
                currentTurn: null, scoiaDecider: null, scoiaDeciderSide: null, startReason: null,
                board: {
                    p1R1: [], p1R2: [], p1R3: [],
                    p2R1: [], p2R2: [], p2R3: [],
                    p1S1: null, p1S2: null, p1S3: null,
                    p2S1: null, p2S2: null, p2S3: null,
                    weather: []
                }
            };

            // Losowanie kto zaczyna
            game.gameStarted = true;
            game.roundScoresHistory = [];
            game.gameEnded = false;
            const p1Scoia = game.player1Faction === "3";
            const p2Scoia = game.player2Faction === "3";
            if (p1Scoia && !p2Scoia) {
                game.status = 'scoia-decision';
                game.gameState.scoiaDecider = game.player1;
                game.gameState.scoiaDeciderSide = 'p1';
            } else if (!p1Scoia && p2Scoia) {
                game.status = 'scoia-decision';
                game.gameState.scoiaDecider = game.player2;
                game.gameState.scoiaDeciderSide = 'p2';
            } else {
                game.status = 'playing';
                game.gameState.startReason = 'random';
                game.gameState.currentTurn = Math.random() < 0.5 ? game.player1 : game.player2;
            }

            slog('G CLS', { lobby: gameCode, actor: serverActor(), msg: 'rematch started' });
            io.to(gameCode).emit('rematch-starting');
        }
    });

    // --- Konsolowe narzędzia deweloperskie (Inicjalizacja raz na serwer) ---
    if (!global.classicTerminalSetup) {
        global.classicTerminalSetup = true;
        process.stdin.on('data', (data) => {
            const input = data.toString().trim();
            const match = input.match(/^addcard\s+\{?(\d+)\}?\s+(\d+)\s+(P1|P2|p1|p2)$/i);

            if (match) {
                const cardNum = match[1];
                const count = parseInt(match[2]);
                const playerStr = match[3].toUpperCase();

                const cardExists = cards.find(c => String(c.numer) === String(cardNum));
                if (!cardExists) {
                    slog('ADMIN', { actor: serverActor(), msg: `addcard error: ${cardNum} not found` });
                    return;
                }

                // Szukamy wszystkich trwających gier
                let gamesAffected = 0;
                Object.keys(games).forEach(gameCode => {
                    const game = games[gameCode];
                    if (game && game.gameState) {
                        const state = game.gameState;
                        const targetHand = (playerStr === 'P1') ? state.p1Hand : state.p2Hand;

                        if (targetHand) {
                            for (let i = 0; i < count; i++) {
                                targetHand.push(cardNum);
                            }
                            sortHandForPlayer(targetHand);
                            gamesAffected++;

                            // Emitujemy aktualizację do graczy w tej grze
                            io.to(gameCode).emit('board-updated', {
                                board: state.board,
                                currentTurn: state.currentTurn,
                                p1HandCount: state.p1Hand.length,
                                p2HandCount: state.p2Hand.length,
                                p1Hand: state.p1Hand,
                                p2Hand: state.p2Hand,
                                p1Lives: state.p1Lives,
                                p2Lives: state.p2Lives,
                                p1Passed: state.p1Passed,
                                p2Passed: state.p2Passed
                            });
                        }
                    }
                });
                slog('ADMIN', { actor: serverActor(), msg: `addcard ${cardNum} x${count} -> ${playerStr} (${gamesAffected} game)` });
            }
        });
        slog('ADMIN', { actor: serverActor(), msg: "addcard command ready ('addcard {numer} count P1/P2')" });
    }
}

module.exports = { registerClassicGwentEvents };

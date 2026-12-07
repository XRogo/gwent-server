// nazwa: nazwa trybu
// ikona: ikona trybu
// obraz: obraz trybu
// players: liczba graczy w trybie
// opis: opis trybu
// gra: nazwa pliku z grą
// stan: 1 - gotowy, 2 - beta, 3 - koncept
// mod
//   mod1 - nazwa modyfikatora
//     name: nazwa modyfikatora
//     description: opis modyfikatora
//     info: dodatkowe informacje o modyfikatorze
//     icon: ikona modyfikatora
//     dom: czy modyfikator jest domyślnie włączony (on/off)
//     stan: 1 - gotowy, 2 - beta, 3 - koncept

const tryby = [
    {
        nazwa: "tryb.klasyczny",
        ikona: "tryby/gwent_classic.webp",
        obraz: "/asset/tryby/g_calssic.mp4",
        players: 2,
        opis: "opis.klasyczny", 
        gra: "tryby/klasyczny_gwint",
        mod: {
            mod1: {
                name: "modifier.bloodWine",
                description: "modifier.bloodWineHover",
                info: "modifier.bloodWineInfo",
                icon: "public/asset/tryb/gk_mod_dlcbaw.webp",
                dom: "on",
                stan: "3"},
            mod2: {
                name: "modifier.songPast",
                description: "modifier.songPastHover",
                info: "modifier.songPastInfo",
                icon: "public/asset/tryb/gk_mod_dlcsotp.webp",
                dom: "off",
                stan: "3"},
            mod3: {
                name: "modifier.allCards",
                description: "modifier.allCardsHover",
                info: "modifier.allCardsInfo",
                icon: "public/asset/tryb/gk_mod_mix.webp",
                dom: "off",
                stan: "3"},
            mod4: {
                name: "modifier.timeLimit",
                description: "modifier.timeLimitHover",
                info: "modifier.timeLimitInfo",
                icon: "public/asset/tryb/gk_mod_time.webp",
                dom: "off",
                stan: "3"},
            mod5: {
                name: "modifier.factionOnly",
                description: "modifier.factionOnlyHover",
                info: "modifier.factionOnlyInfo",
                icon: "public/asset/tryb/gk_mod_wybor.webp",
                dom: "off",
                stan: "3"
            }
        },
        stan: 2
    },
    {
        nazwa: "tryb.1v1v1v1",
        ikona: "tryby/1v1v1v1.webp",
        obraz: "/asset/tryby/tymczasem.webp",
        players: 4,
        opis: "opis.1v1v1v1",
        gra: "tryby/gwint_1v1v1v1",
        stan: 3
    },
    {
        nazwa: "tryb.czasowy",
        ikona: "tryby/czasowka.webp",
        obraz: "/asset/tryby/tymczasem.webp",
        players: 2,
        opis: "opis.czasowy",
        gra: "tryby/gwint_czasowy",
        stan: 3
    },
    {
        nazwa: "tryb.cyberpunkowy",
        ikona: "tryby/cp_tryb.webp",
        obraz: "/asset/tryby/tymczasem.webp",
        players: 2,
        opis: "opis.cyberpunkowy",
        gra: "tryby/cyberpunkowy_gwint",
        stan: 3
    },
    {
        nazwa: "tryb.imersywny",
        ikona: "tryby/imersywny.webp",
        obraz: "/asset/tryby/tymczasem.webp",
        players: 2,
        opis: "opis.imersywny",
        gra: "tryby/imersywny_gwint",
        stan: 3
    }
];

window.trybyData = tryby;
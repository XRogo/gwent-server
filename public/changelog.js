//    {
//        version: "9.4", <- Info o danej warsji
//        wath: "1", <- info czego dotyczy update (0 - strona główna, 1 - gwint klasyczny, 2 - mix kart ...) obecnie jest tylko 0/1
//        data: "26.10.2026", <- data
//        zmiany: {  < pokoleji w osobnych liniach osobnych punktach (jakaś kropka czy coś przed tym napisem żeby oddzielić od innych zmian)
//            line1: "", <- poprostu nowa linia
//            line2: {
//                title:"" <- teskt jak noramlnie w nowej lini
//                subtitle1:"" < pod tekst oddalony troszke w nowym wierszu ma wyglądac jak pod kategoria drzewa
//                subtitle2:""
//            }
//            line3: ""
//        },
//        image: "" < link do obrazu z grafiką z discorda
//    }, <- jeśli coś jest usunięte to ignoruj i nie pisz np czego dotyczy (bo najprawdopodobniej wszystkeigo) 
    
const wersja = [
         {
        version0: "3.3",
        data: "12.12.2026",
        zmiany: {
            line1: 'Poprawiłem zaprawszanie znajomych do gry',
            line2: 'Pozmieniałem ikony zaproszeń żeby były bardziej adekwatne temu co robią',
            line3: "dodałem możliwość wywalenia gracza z lobby",
            line4: 'Przycisk "!Alert!" jest teraz poprawnie wyświetlany',
            line5: "Po wyjściu z gry można do niej powróciś wpisując ten sam kod w miejsce na kod (trzeba odczekać ~15s i można wejści)",
            line6: "Po zakończonej grze lobby jest automatycznie usuwane a nie czeka jeszce 5 min",
            line7: "Ikona pełnego ekranu nie koliduje już z powiadomieniami",
            line8: "Obrazy w liście zmian wyświetlają sie poprawnie"
        }
     }, 
     {
        version1: "11.3",
        data: "14.12.2026",
        zmiany: {
            line1: 'Dodałem resztę języków w grze (obsługują wszystko poza kartami)',
            line2: "Dodałem funkcej dzięki której w grze wyśiwetla się avatar gracza"
        },
        image: "/asset/aktualizacja_grafiki/11.3.webp"
     },  
     {
        version1: "11.2",
        data: "13.12.2026",
        zmiany: {
            line1: 'Dodałem obsługe języka angielskiego',
        }
     }, 
    {
        version0: "3.2",
        data: "12.12.2026",
        zmiany: {
            line1: 'Dodałem obsługe wielu języków w lobby i w przeglądarce',
        }
     }, 
     {
        version0: "3.1",
        data: "07.12.2026",
        zmiany: {
            line1: 'Wprowadziłem nowy wygląd lobby',
            line2: 'Dodałem możliwość zapraszania znajomych',
            line3: 'dodałem podwaliny pod modyfikatory do trybu',
            line4: "dodałem możliwość reportowania bugów",
            line5: "dodałem ustawienia - narazie podstawy (strimer mode jeszcze nic nie robi)"
        },
        image: "/asset/aktualizacja_grafiki/3.1.webp"
     }, 
     {
        version0: "3.02",
        data: "24.11.2026",
        zmiany: {
            line1: {
                title: 'Dodałem możliwość tworzenia kont poprzez zalogowanie się przez discorda',
                subtitle1: "Zapisuje nick",
                subtitle2: "Zapisuje wybrane karty"
            },
            line2: 'Poprawiłem grafiki Loga Gwinta'
        }
    }, 
    {
        version1: "11.1",
        data: "24.11.2026",
        zmiany: {
            line1: 'Został poprawiony błąd z błędnym flagowaniem dowódców przez co użycie ich było niemożliwe'
        }
    }, 
    {
        version1: "11.0",
        data: "05.11.2026",
        zmiany: {
            line1: 'Dodałem muzykę do gry wreszcie'
        }
    }, 
    {
        version1: "10.11",
        data: "05.11.2026",
        zmiany: {
            line1: 'Suwaki z wyboru kart nie wracają już po zmianie rozdzielczości okna',
            line2: "Dodałem możliwość anulowania wybranej karty",
            line3: {
                title: 'Poprawiłem pozycje',
                subtitle1: "Nicku gracza",
                subtitle2: "Nazwy frakcji",
                subtitle3: "Tarcza z herberm",
                subtitle4: "Ilość kart"
            },
            line4: "Ilość kart pokazuje się teraz od samego początku a nie od pierwszego ruchu",
            line5: "Dodałem możliwość podglądu kart już zagranych",
            line6: "Dźwięk otrzymanie karty bohatera działa poprawnie",
            line7: "Wymiana wylosowanych kart ma teraz limit czasu",
            line8: "Wymiana kart jest teraz jak w Wiedźminie 3",
            line9: "Poprawiłem funkcje wymiany kart, od teraz klient czeka na odpowiedz serwera o wylosowanej karcie a nie losuje sam przez co po wejściu do gry karty sie niezmieniają"
        },
        image: "/asset/aktualizacja_grafiki/10.11.webp"
    }, 
    {
        version1: "10.10",
        data: "03.11.2026",
        zmiany: {
            line1: 'Dodałem animacje zagrania karty sztormu',
            line2: {
                title: 'Doadałem poprawne / nowe dzwięki dla',
                subtitle1: "Wygrania gry",
                subtitle2: "Użycia dowódcy",
                subtitle3: "Przetasowania kart",
                subtitle4: "Wylosowania szpiega kupki kart w tali",
                subtitle5: "Zakończenia wymiany kart"
            },
            line3: {
                title: "Od teraz obok dowódcy jest ikona koryny",
                subtitle1: "Czerwona - Karta jest ale nie można użyć",
                subtitle2: "Niebieska - Karta jest i można użyć",
                subtitle3: "Brak - ruch przeciwnika / brak karty"
            },
            line4: "Naprawiłem działanie kart z pk = 0 podczas działania effektów pogodowych (nie dostają gratisowego pk)",
            line5: "Zagrywanie kart z umiejętności dowódcy ma teraz animacje przelotu",
            line6: "Po zagraniu widać opis i umiejętności karty dowódcy"
        }
    }, 
    {
        version1: "10.9",
        data: "02.11.2026",
        zmiany: {
            line1: 'Dodałem animacje mgły i deszczu',
            line2: 'Naprawiłem działanie dowódcy "Emhyr var Emreis Pan Południa", działa w 1 rundzie oraz poprawiłem błąd w opise',
            line3: "Naprawiłem działanie kart z pk = 0 podczas działania effektów pogodowych (nie dostają gratisowego pk)",
        },
        image: "/asset/aktualizacja_grafiki/10.9.webp"
    }, 
    {
        version1: "10.8",
        data: "31.10.2026",
        zmiany: {
            line1: 'Opisy dowódców nie wychodzą już poza obszar karty',
            line3: "Pas jest od teraz jak w wiedźminie",
        },
        image: "/asset/aktualizacja_grafiki/10.8.webp"
    }, 
    {
        version0: "3.01",
        data: "30.10.2026",
        zmiany: {
            line1: 'Wprowadziłem wstępną obsługe changeloga',
            line2: "Menu wstępnie wprowadzone, wyświetlanie skalowanie i przyciki",
            line3: "Dodałem do assetów flagi do wielu obsługi wielu języków",
            line4: "Dodałem muzyke do assetów (po wprowadzeniu nowego lobby zostanie dodana muzyka również do samej gry)",
        }
    }, 
    {
        version0: "3.0",
        version1: "10.7",
        data: "29.10.2026",
        zmiany: {
            line1: 'Naprawiłem zagrywanie medyków pod gdy ręka była już pusta',
            line2: 'Naprawiłem błąd przez który automatycznie pasowało runde gdy nie było nic w ręce ale dowódca ciągle był możliwy do zagrania',
            line3: 'Wstępnie wprowadzam podwaliny pod nową wersje lobby',
            line4: 'Bies pojawia się w prawidłowej lini po krowie',
        },
        image: "/asset/aktualizacja_grafiki/10.7.webp"
    }, 
    {
        version1: "10.6",
        data: "27.10.2026",
        zmiany: {
            line1: "Karty z mocą morale i bohater od teraz poprawnie zwiększają pk innym kartom ",
            line2: 'Dowódca "Król Bran" działa poprawnie i jego opis jest poprawny',
            line3: 'Karta "Pirat klanu Dimun" poprawnie działa i ma poprawną nazwe',
            line4: 'Berserki od teraz poprawnie przemieniają sie w Vildkaarl\'y'
        },
        image: "/asset/aktualizacja_grafiki/10.6.webp"
    },
    {
        version1: "10.5",
        data: "01.10.2026",
        zmiany: {
            line1: "Karty na planszy są ułożone w poprawnej kolejności a nie losowo",
            line2: "Effekt mrozu działa wizualnie"
        },
        image: "/asset/aktualizacja_grafiki/10.5.webp"
    },
    {
        version1: "10.4",
        data: "01.10.2026",
        zmiany: {
            line1: {
                title: "Dodałem animacje",
                subtitle1: "Spalania kart przez pożoge",
                subtitle2: "Lądowania podstawowych kart",
                subtitle3: "Wezwania innych kart",
                subtitle4: "Ikony działania mocy (Morale / Więź / Wezwanie / Róg dowódcy / Szpieg)"
            }
        }
    },
    {
        version1: "10.1",
        data: "15.10.2026",
        zmiany: {
            line1: 'Napis "Rozpocznij grę" już nie przeskakuje do nowego wiersza'
        }
    },
    {
        version1: "10.0",
        data: "01.10.2026",
        zmiany: {
            line1: "Zostały dodane alternatywne karty (dlc8) (możliwe do włączenia w menu w prawym dolnym rogu ikonka karty)",
        },
        image: "/asset/aktualizacja_grafiki/10.0.webp"
    },
    {
        version1: "9.8.3",
        data: "01.10.2026",
        zmiany: {
            line1: "Naprawiłem zepsute suwaki w wyborze",
        }
    },
    {
        version1: "9.8.2",
        data: "01.10.2026",
        zmiany: {
            line1: "Poprawiłem wyświetlanie opisów kart, mieści się teraz w obszarze i nie powinno wychodzić poza obszar w dół",
            line2: {
                title: "Zostały poprawione opisy kart:",
                subtitle1: 'Vesemira, Geralta, Cień Odima',
                subtitle2: 'Vernon Roche, Philippa Eilhart, Katapulta, Trebusz, Balista, Wieża oblężnicza, Ves, Keira Metz, Książe Penis, Sabrina Glebissig, Talar, Pierdolona Piechota, Redański piechur',
                subtitle3: 'Menno Coehorn, Morvran Voorhos, Assire var Anahid, Cahir, Puttkammer, Kawaleria Nauzicaa',
                subtitle4: 'Eithne, Isengrim, Schirru, Ida Emean aep Sivney, Filavandel aen Fidhail, Barclay Els, Kadet Vrihedd, Łucznik z Dol Blathanna, Toruviel',
                subtitle5: 'Gryf, Wilkołak, Przeraza, Lodowy Gigant, Baba cmentaarna, Krabopająk, Ekimma, Wiwerna',
                subtitle6:'Łucznika klanu Brokvar, Pirat klanu Dimun, Holger Czarna Ręka, Berserk, Płatnerz klanu Torrdaroch, Tarczowniczka klanu Drummond'
            },
            line3: "Pozycja Gauntera została poprawiona"
        }
    },
    {
        version1: "9.8.1",
        data: "01.10.2026",
        zmiany: {
            line1: "Na telefonach / tabletach od teraz da się grać",
            line2: "Dodałem płynne i animowanie zmienianie kart (tych powiększonych)",
            line3: "Od teraz wszystkie ustawienie związane z klikaniem są identycznie 1:1 jak w Widźmine 3"
        }
    },
    {
        version1: "9.8",
        data: "12.09.2026",
        zmiany: {
            line1: 'Od teraz wyjście z trwającej gry przyblokuje komunikat "Czy na pewno chcesz wyjść z gry?" aby uniknąć przypadkowego wyjcia',
            line2: "Dodałem automatycznego passa jak skończą sie karty i umiejętność dowódcy",
            line3: "Suwaki z wersji 9.7.1 nie wyświetlają się już podczas gry",
            line4: "Od teraz poprawnie pokazuje informacje o karcie zagrywanej przez przeciwnika",
            line5: "Karta z Pożogą liniową działa po przywróceniu medykiem",
            line6: "Przypadkowe wyjście ze strony podczas gry i powrót już nie powinien błednie przypisywac ruchu"
        },
        image: "/asset/aktualizacja_grafiki/9.8.webp"
    },
    {
        version1: "9.7.3",
        data: "12.09.2026",
        zmiany: {
            line1: "W wyborze kart od teraz po najechaniu na karte pokazuje poświatę"
        }
    },
    {
        version1: "9.7.2",
        data: "12.09.2026",
        zmiany: {
            line1: "Ułożenie kart w wyborze kart jest teraz 1:1 jak w wiedźminie 3",
            line2: "Dodałem suwak w wyborze kart obok kontenerów z kartami",
            line3: "Scrolowanie przesuwa karty o wysokość jednej karty a nie o przypadkową ilość"
        }
    },
    {
        version1: "9.7.1",
        data: "12.09.2026",
        zmiany: {
            line1: 'Karta "Ghul" ma lepszą jakość',
            line2: 'Karta "Nilfgaardzki łucznik" ma od teraz poprawną grafike',
            line3: "Plik card został wstępnie przygotowany pod obsługę wielu języków"
        }
    },
    {
        version1: "9.7",
        data: "06.09.2026",
        zmiany: {
            line1: "Zagranie karty pokazuje poprawnie swój opis i moc",
            line2: "Dowódca w powiększeniu nie ma już poświaty",
        },
        image: "/asset/aktualizacja_grafiki/9.7.webp"
    },
    {
        version1: "9.6.1",
        data: "06.09.2026",
        zmiany: {
            line1: "Karty z mocą więź działają poprawnie i nie psują sie w kontakcie z kartami pogodowymi",
            line2: 'Karta "Trebusz" już nie ma graficznego 6pk',
            line3: "Karty z mocą Rogu dowódcy od teraz nie mnożą się przez siebie",
            line4: "Karty z mocą Pożogi liniowej liczą od teraz punkty również z kart bohaterów",
            line5: "Przycisk pełnego ekranu działa podczas powiększenia kart",
            line6: "Powiększenie kart dowódców poprawnie wyświetla opis mocy",
            line7: "Karta dowódcy ma wycentrowaną nazwe"
        }
    },
    {
        version1: "9.6",
        data: "26.10.2026",
        zmiany: {
            line1: "Dodałem funkcje odpowiedzialną za działanie mocy specjalnej frakcji (Nilfgaardu / Potworów / Skellige)",
            line2: "Naprawiłem błąd przez który czasami informacje wyskakiwały podwójnie"
            }
    },
    {
        version1: "9.5.1",
        data: "02.09.2026",
        zmiany: {
            line1: "Naprawiłem niedziałającego Łucznika klanu Brokvar"
        }
    },
    {
        version1: "9.5",
        data: "31.08.2026",
        zmiany: {
            line1: "Poprawiłem teksture dymu w tle wybotu, na taką bezszwową",
            line2: "Dodałem wyswietlanie jej również w osi Z",
        },
        image: "/asset/aktualizacja_grafiki/9.5.webp"
    },
    {
        version1: "9.4.1",
        data: "31.08.2026",
        zmiany: {
            line1: "Dodałem napisy o następnych frakcjach w wyborze kart",
            line2: "Dodałem opisy i nazwy obecnych filtrów na kartach",
            line3: "Naprawiłem zepsutą kropkę informującą o stronie"
        }
    },
    {
        version1: "9.4",
        data: "30.08.2026",
        zmiany: {
            line1: "Poprawiłem wielkość napisów informujących o ilości kart itp (widoczne na obrazku)",
            line2: "Poprawiłem pozycje herbu aby była identycznie jak w Wiedźminie 3",
        },
        image: "/asset/aktualizacja_grafiki/9.4.webp"
    },
    {
        version1: "9.3.5",
        data: "30.08.2026",
        zmiany: {
            line1: 'Poprawiłem wygląd przycisków "Zapisz talię" "Rozpocznij gre" aby wyglądały jak w Wiedźminie 3',
            line2: "Dodałem ładny komunikat o zapisaniu tali i rozpoczęciu gry"
        },
    },
    {
        version1: "9.3.4",
        data: "30.08.2026",
        zmiany: {
            line1: "Dodałem minimalny limit kart w grze",
            line2: "Od teraz jeśli gracz wejdzie do gry z zbyt małą ilością kart jednostek to serwer doda mu losowe karty aby spełnić warunek 22 kart",
        },
    },
    {
        version: "9.3.3",
        data: "30.08.2026",
        zmiany: {
            line1: "Dodałem tokeny do weryfikacji graczy aby lobby było bezpieczniejsze",
        },
    },
    {
        version1: "9.3",
        data: "25.08.2026",
        zmiany: {
            line1: " Został przebudowany system łączenia się między graczami",
            line2: " Naprawiłem błąd przez który karty z zręcznością i braterstwa nie miały opisu",
            line3: " Poprawiłem wyświetlanie nazw i opisów kart"
        },
    },
    {
        version: "9.2.3",
        data: "24.08.2026",
        zmiany: {
            line1: " Od teraz działa wiele lobby (Przynajmniej powinno xD)",
        },
    },
    {
        version1: "9.2",
        data: "23.08.2026",
        zmiany: {
            line1: "W menu można od teraz kliknąć w generuj kod a nie tylko w ikonke",
            line2: "Można od teraz akceptować kod Enterem",
            line3: "Dodałem / Naprawiłem - od teraz poprawnie wyświetlają sie opisy umiętnosci kart"
        },
        image: "/asset/aktualizacja_grafiki/9.2.webp"
    },
    {
        version1: "9.1.1",
        data: "18.08.2026",
        zmiany: {
            line1: "Naprawiłem błąd z brakiem informacji o pozycji dla kart z zręcznością",
            line2: "Naprawiłem Lekki drakar, teraz poprawnie przywołuje karty",
            line3: "Naprawiłem karty z mocą więź, od teraz działają poprawnie z kartami o innym numerze",
            line4: "Naprawiłem grafiki końcowe, już nie mają czerwonej lini"
        },
    },
    {
        version1: "9.1",
        data: "16.08.2026",
        zmiany: {
            line1: "Dodałem obsługę kart dowódców, nie mam pewności czy wszystkie działają w różnych sytułacjach",
            line2: "Kilka innych błędów poprawiłem",
            line3: "Pewnie jeszcze więcej dodałem xD"
        },
        image: "/asset/aktualizacja_grafiki/9.1.webp"
    },
    {
        version0: "2.1",
        data: "14.08.2026",
        zmiany: {
            line1: "Dodałem obsługę języków (angielski i hiszpański) w menu"
        },
        image: "/asset/aktualizacja_grafiki/2.1.webp"
    }
];
if (typeof window !== 'undefined') window.wersja = wersja;
if (typeof module !== 'undefined') module.exports = wersja;
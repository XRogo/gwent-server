# Bot alertów Gwent

Bot przyjmuje alerty wyłącznie na kanale `1578494165795471360`. Komendę changeloga obsługuje wyłącznie na kanale `1578586107879362620`.

## Konfiguracja

1. W pliku `.env` uzupełnij `DISCORD_BOT_TOKEN` tokenem bota z Discord Developer Portal. Nie wysyłaj ani nie publikuj tego tokenu.
2. `DISCORD_ALERT_SECRET` jest już skopiowany z głównego `.env` do lokalnego `.env` bota. Oba pliki są ignorowane przez Git.
3. W Discord Developer Portal włącz **Message Content Intent** dla bota.
4. Nadaj botowi na obu kanałach uprawnienia do wyświetlania i odczytywania wiadomości oraz wysyłania wiadomości. Na kanale alertów przyda się też uprawnienie do dodawania reakcji.
5. Jeśli wdrażasz projekt na nowym serwerze, zainstaluj zależności bota raz z katalogu `bot-gwint-strona` poleceniem `npm install`.
6. Uruchom `npm start` z katalogu głównego projektu. Serwer strony automatycznie uruchomi też bota.

Bot pobiera próbkę od razu po połączeniu gracza ze stroną, a potem co 2 minuty, dopóki jest ktoś połączony. Gdy wszyscy opuszczą stronę, cykliczne sprawdzanie zostaje wstrzymane. Usunięcie aktywnej wiadomości z komendą odwołuje alert przy kolejnym sprawdzeniu. Data z przeszłości albo nieprawidłowa komenda również wyłącza alert.

Serwer strony przekazuje botowi lokalny adres API automatycznie, także gdy port jest inny niż `3000`. Bota uruchamiaj przez `npm start` w głównym katalogu projektu, nie bezpośrednio w tym katalogu.

## Format wiadomości

Każda komenda powinna być w osobnym wierszu:

```text
[time: 01.01.2027 06:00]
[title: "{#123456}Przerwa techniczna"]
[information: "{#789123}Dnia 01.01.2027 o 6:00 nastąpi {#123456}restart {#789123}serwera.{newline}Po przerwie możesz wrócić do gry."]
```

W treści `[information:]` użyj `\n` albo `{newline}`, żeby zacząć nową linię. Wiadomości na innych kanałach są ignorowane.

## Wysyłanie changeloga

Na kanale `1578586107879362620` użyj `-daj`, aby wysłać najnowszy wpis, albo `-daj 3`, aby wysłać trzy najnowsze wpisy z `public/changelog.js`. Jeśli wpisów nie zmieści się w jednej wiadomości Discorda, bot podzieli je na kilka.

# Wortwerk

Ein ruhiges Autorenstudio für autobiografische Bücher.

## Aufbau
- `index.html`, `css/app.css`: Oberfläche
- `js/core.js`: Kernfunktionen ohne DOM (Typografie, Suche, Umwandlungen, Projektdatei, Migrationen)
- `js/ki.js`: KI-Prüfung (Prompt, Auswertung, Klassifizierung von Änderungen)
- `js/store.js`: Speicherschicht (Konto-Speicher als Hauptspeicher, IndexedDB-Journal, atomare Schreibvorgänge, Versionen, Konflikte, Wiederherstellung)
- `js/app.js`: Bedienung

## Tests
    node --test tests/*.test.js     # Kern und Speicher (inkl. 100'000-Wörter-Manuskript)
    node tests/ui.e2e.js            # Browser-Test der Oberfläche (Playwright)
    node tests/ki.e2e.js            # Browser-Test der KI-Prüfung mit KI-Attrappe

# Wortwerk

Ein ruhiges Autorenstudio für autobiografische Bücher.

## Aufbau
- `index.html`, `css/app.css`: Oberfläche
- `js/core.js`: Kernfunktionen ohne DOM (Typografie, Suche, Umwandlungen, Projektdatei, Migrationen)
- `js/ki.js`: KI-Prüfung (Prompt, Auswertung, Klassifizierung von Änderungen)
- `js/store.js`: Speicherschicht (Konto-Speicher als Hauptspeicher, IndexedDB-Journal, atomare Schreibvorgänge, Versionen, Konflikte, Wiederherstellung)
- `js/lektorat.js`: Lektoratsrollen, Buchgedächtnis, Stilanalyse, Erkennung persönlicher Daten
- `js/satz.js`: Buchsatz (Knuth-Plass-Umbruch, deutsche Silbentrennung) und Innenteil-PDF
- `js/cover.js`: Umschlag (Vorlagen, ISBN/EAN-13, Gesamtumschlag mit Rücken und Beschnitt; SVG, Canvas, PDF)
- `js/export.js`: EPUB 3 und Word (DOCX)
- `js/pruefung.js`: Buchprüfung ohne KI
- `js/live.js`: Live-Prüfung beim Schreiben (Satzzeichen, Kommas, Typografie), lokal und ohne KI
- `js/app.js`: Bedienung
- `vendor/`: pdf-lib, fontkit, hyphen (Muster de-1996), fflate – mit Lizenzen; `fonts/`: Literata, EB Garamond, Instrument Sans (OFL)

## Tests
    node --test tests/*.test.js     # Kern und Speicher (inkl. 100'000-Wörter-Manuskript)
    node tests/ui.e2e.js            # Browser-Test der Oberfläche (Playwright)
    node tests/ki.e2e.js            # Browser-Test der KI-Prüfung mit KI-Attrappe
    node tests/lektorat.e2e.js      # Lektorat und Buchgedächtnis
    node tests/satz.e2e.js          # Buchsatz und PDF
    node tests/phase5.e2e.js        # Buchprüfung, EPUB/Word, Umschlag
    node tests/mac.e2e.js           # Mac-App: Menü, Symbol, Sicherung auf dem Mac
    node tests/qa.e2e.js            # Kontrast, Bedienbarkeit, Fenstergrössen, Tempo
    node tests/seiten.e2e.js        # Seitenansicht, Live-Prüfung, Änderungen und Kommentare im Text

Ergebnisse und bewusst nicht Getestetes: `TESTBERICHT.md`.

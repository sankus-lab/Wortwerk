# Testbericht Phase 1 (4. Dezember 2026)

## Durchgeführt und bestanden
Automatisiert (`node --test tests/*.test.js`): 23 von 23
- Projekt anlegen, Kapitel speichern/laden mit Umlauten, Sonderzeichen, Emoji, chinesischen Zeichen
- Kapitelverwaltung: anlegen, umbenennen, sortieren, Papierkorb, wiederherstellen, endgültig löschen
- Grosse Kapitel (ca. 450'000 Zeichen) in Teilen gespeichert, atomar ersetzt, alte Teile entfernt
- Absturz mitten im Schreiben: letzter bestätigter Stand bleibt vollständig lesbar
- Wiederholung bei kurzen Verbindungsausfällen
- Integritätsprüfung erkennt manipulierte Inhalte und fehlende Teile; Reparatur der Reihenfolge
- Versionsverlauf, Wiederherstellung mit Sicherung des vorherigen Stands
- Rotierende Sicherungen (30 automatische, manuelle unbegrenzt, Tagessicherungen 14 Tage)
- Konflikterkennung zwischen zwei Fenstern (nichts wird ohne Kopie überschrieben)
- Wiederherstellung nach Absturz aus dem lokalen Journal
- Export/Import der Projektdatei, Prüfsumme, Migration von Schema 0, kaputte/zu neue Dateien abgelehnt
- Synthetisches Manuskript: 149'230 Wörter in 120 Kapiteln (inkl. eines 15'000-Wörter-Kapitels), Export und Re-Import verlustfrei
- 300 leere Kapitel
- Schweizer Typografie (ß, «», ‹›, Apostrophe, Leerzeichen, …, –), Wortzählung, Suche inkl. regulärer Ausdrücke
- Konto-Speicher mit schreibgeschützten Objekten (Regressionstest für einen gefundenen Fehler)

Browser (`node tests/ui.e2e.js`, Chromium): 19 von 19
- Buch anlegen, tippen, automatische Sicherung, Neuladen
- Absturz simuliert (Fenster hart geschlossen), Wiederherstellung angeboten und erfolgreich
- Typografie, Suchen/Ersetzen mit regulärem Ausdruck, Kapitel-Papierkorb mit Rückgängig, Versionen, Gedankenablage, Fokusmodus
- Kein seitliches Scrollen bei 390 px Breite, keine Skriptfehler

Echte Claude-Umgebung (Emulator mit Konto-Speicher): Start, Speichern im Konto, Wiederöffnen, Versionen.

## Nicht getestet
- Diktat und Vorlesen mit echtem Mikrofon und echten macOS-Stimmen (im Testsystem nicht vorhanden)
- Installation als Mac-App (im Testsystem nicht nachbildbar)
- Dateidialog für Exporte (Downloads) auf dem Mac

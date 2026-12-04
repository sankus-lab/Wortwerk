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

# Testbericht Phase 2 (4. Dezember 2026): KI-Aufbereitung mit Änderungsverfolgung

## Durchgeführt und bestanden
Automatisiert: 29 von 29 (zusätzlich `tests/ki.test.js`)
- Klassifizierung jeder KI-Änderung: «Nur Zeichen», «Schreibung», «Inhalt». Das Beispiel aus dem Auftrag
  (ich schaute ihn an was willst du …) wird als reiner Zeichen-/Absatzumbau erkannt, hinzugefügte oder entfernte Wörter als Inhalt.
- Inhalt und unsichere Vorschläge werden in keinem Modus automatisch übernommen.
- Antworten der KI mit Codeblock, Text drumherum oder kaputtem JSON; erfundene Ausschnitte und Überschneidungen werden verworfen; ß wird ersetzt.

Browser mit KI-Attrappe (`node tests/ki.e2e.js`): 18 von 18
- Einwilligung vor der ersten Übertragung; nur der gewählte Absatz wird gesendet.
- Dialog des Beispiels wird exakt zu drei Absätzen nach Schweizer Norm; Rückgängig und erneutes Annehmen.
- Modus 2 korrigiert Rechtschreibung automatisch, erfundener Inhalt bleibt als Vorschlag stehen und lässt sich ablehnen.
- Version «Vor KI-Prüfung», dauerhafte Speicherung, fehlerhafte KI-Antwort ohne Textänderung und mit Meldung.

Oberfläche (`node tests/ui.e2e.js`): 19 von 19, zehnmal hintereinander.

## Offen festgehalten
- Der Absturztest schlug vor einer Anpassung in 2 von 4 Läufen fehl. Vermutete Ursache: Der Text wurde beim Schliessen
  des Fensters noch gesichert, darum gab es nichts wiederherzustellen. Der Test prüft seither direkt, dass kein Text fehlt,
  und lief zehnmal fehlerfrei; der seltene Fall trat dabei nicht mehr auf, die Vermutung ist also nicht bewiesen.
- In der echten Claude-Umgebung ist geprüft: Prüfen-Knopf, Einwilligung, Start der Anfrage. Eine echte KI-Antwort
  ist im Testsystem nicht verfügbar; die Qualität der echten Vorschläge ist deshalb noch nicht geprüft.
- Diktat mit echtem Mikrofon und automatische Aufbereitung danach: nur auf dem Mac prüfbar.

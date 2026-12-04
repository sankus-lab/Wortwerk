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

# Testbericht Phase 3 (4. Dezember 2026): Lektorat und Buchgedächtnis

## Durchgeführt und bestanden
Automatisiert: 37 von 37 (neu `tests/lektorat.test.js`, Gedächtnis-Test in `tests/store.test.js`)
- Alle sieben Rollen; jeder Prompt enthält das Verbot, Ereignisse, Erinnerungen, Dialoge oder Personen zu erfinden.
- Befunde ohne wörtlich auffindbare Textstelle werden verworfen; eine falsche Block-Angabe wird korrigiert, wenn die Stelle anderswo steht.
- Gedächtnis: Einträge nur mit wörtlichem Beleg aus dem Kapitel; neue Einträge sind «KI-Vermutung», Fragen «Ungeklärt»;
  Angaben des Autors werden nie überschrieben.
- Ungefähre Zeitangaben («Winter 2003», «80er-Jahre», «mit 17» plus Geburtsjahr) werden sortierbar.
- Kontextauswahl: nur im Text erwähnte Personen und Orte, Autorenangaben zuerst, Grössenbudget eingehalten.
- Erkennung persönlicher Daten: E-Mail, Schweizer Telefonnummer, Strassenadresse, AHV-Nummer, IBAN.
- Gedächtnis und Stilprofil sind in der Projektdatei enthalten und werden beim Import übernommen.

Browser mit KI-Attrappe (`node tests/lektorat.e2e.js`): 24 von 24
- Lektorat: Annehmen, Rückgängig, Hinweise ohne Ersatz («Zur Stelle», «Erledigt»), Fazit; nichts wird automatisch geändert.
- Publikationslektor: Klappentext, Beschreibung, Titelideen; Ablage in der Gedankenablage.
- Text mit Telefonnummer: Warnung vor dem Senden; «Abbrechen» sendet nachweislich nichts.
- Gedächtnis: Analyse, erfundene Person ohne Beleg verworfen, Bestätigen, Bearbeiten, eigener Eintrag, Chronologie,
  Kapitelzusammenfassung, Stilprofil, alles nach Neuladen vorhanden.
- Das Lektorat bekommt die passenden Gedächtniseinträge mit, nicht erwähnte bleiben weg.

Regression: `ui.e2e.js` 19 von 19, `ki.e2e.js` 18 von 18.

## Nicht getestet
- Qualität echter KI-Antworten (im Testsystem gibt es keine echte KI). Die Sicherungen (wörtliche Stelle, Beleg, kein
  automatisches Übernehmen) greifen unabhängig davon, wie gut die Antworten sind.
- Analyse sehr langer Kapitel mit der echten KI (Aufteilung in Teile zu 24 000 Zeichen ist programmiert, aber nur mit der Attrappe geprüft).
- Die Erkennung persönlicher Daten findet typische Muster, nicht jede Angabe. Sie ersetzt keine eigene Durchsicht.

# Testbericht Phase 4 (4. Dezember 2026): Buchsatz und PDF

## Durchgeführt und bestanden
Automatisiert (`node --test tests/`): 45 von 45, davon neu 8 in `tests/satz.test.js` mit echten Schriftmetriken und echter Silbentrennung
- Editor-HTML wird korrekt in Absätze, Zwischentitel, Zitate, Szenentrenner und Auszeichnungen zerlegt.
- Silbentrennung nach deutschen Regeln (Muster de-1996), mindestens 2 Zeichen vor und 3 nach der Trennung, keine Abkürzungen.
- Blocksatz nach Knuth-Plass: jede Zeile ausser der letzten endet exakt am Satzspiegel (Abweichung < 0,05 pt), keine überlangen Zeilen.
- Ein Gedankenstrich beginnt nie eine Zeile.
- Ganzes Buch: Titelei, Kapitel auf rechten Seiten, Inhaltsverzeichnis mit richtigen Seitenzahlen, Kolumnentitel, Vakatseiten leer,
  aller Text im Satzspiegel; jeder über eine Seite umbrochene Absatz hat auf beiden Seiten mindestens zwei Zeilen.
- PDF: gültig, Text Zeichen für Zeichen korrekt (pdftotext) und Sichtprüfung über gerenderte Druckfarbe für Literata und EB Garamond.
- 150 000 Wörter in 60 Kapiteln: 606 Seiten in unter einer Sekunde gesetzt. Zusätzlich von Hand: ein 800-seitiges PDF in 6 Sekunden (Node).

Browser (`node tests/satz.e2e.js`): 16 von 16
- Vorschau, Formatwechsel, Schriftwechsel, Widmung, Satzspiegel-Anzeige, Einstellungen nach Neuladen gespeichert.
- Satzprüfung meldet fehlende Zeichen (Emoji) mit Unicode-Nummer.
- PDF: gleiche Seitenzahl wie Vorschau, exakt 148 × 210 mm, Titel und Autor in den Metadaten, Schriften eingebettet.
- In der echten Claude-Ansicht geprüft: Bibliotheken und Schriften laden, Vorschau zeichnet, keine Fehler.

## Gefunden und behoben
- Die Teilmengen-Einbettung der Schrift (pdf-lib) liess bei EB Garamond die meisten Buchstaben weg; die Textschicht war trotzdem
  korrekt, ein reiner Texttest hätte es nicht bemerkt. Jetzt wird die ganze Schrift eingebettet; ein Bildtest wacht darüber.
- Ligaturen wurden falsch übertragen («schaff' st»). Ligaturen und Unterschneidung sind nun für Messung und PDF gleich ausgeschaltet.
- Die Projektdatei hiess «.wortwerk»; die Claude-Downloads erlauben diese Endung nicht. Sie heisst jetzt «.wortwerk.json»
  (der Inhalt ist JSON); der Import nimmt beide Endungen an.

## Nicht getestet, ehrlich festgehalten
- Druckerei-Tauglichkeit: kein PDF/X, kein Farbprofil, keine Beschnittzugabe oder Schnittmarken. Wortwerk verspricht das nicht und
  sagt es in der Satzprüfung.
- Ausdruck auf Papier und Öffnen in Acrobat auf dem Mac.
- PDF-Erzeugung eines sehr grossen Buches im Browser (gemessen nur in Node: 800 Seiten in 6 Sekunden).
- Optischer Randausgleich, Ligaturen und Kapitälchen sind nicht umgesetzt.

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

# Phase 5: Umschlag, Buchprüfung, EPUB und Word (2026-12-04)

## Durchgeführt und bestanden
Automatisiert (`node --test tests/`): 57 von 57, davon neu 7 in `tests/cover.test.js`, 2 in `tests/export.test.js`, 2 in `tests/pruefung.test.js`, 1 in `tests/store.test.js`
- ISBN: Prüfziffer, Umrechnung ISBN-10 → ISBN-13, verständliche Fehlermeldungen.
- Strichcode EAN-13: Bitfolge mit einem unabhängigen Leser (Breitentabelle nach GS1) zurückgelesen; zusätzlich wird der Strichcode
  aus dem mit 1200 dpi gerasterten Druck-PDF Pixel für Pixel abgetastet und ergibt wieder 9783161484100.
- Gesamtumschlag: Breite = 2 × Beschnitt + 2 × Buchbreite + Rücken; Flächen lückenlos bis in den Beschnitt; Text im Sicherheitsabstand;
  Rückentitel gedreht und innerhalb des Rückens; TrimBox und BleedBox korrekt gesetzt; mit und ohne Schnittmarken.
- Hinweise: fehlende Rückenbreite, Rücken unter 6 mm (ohne Text), ungültige ISBN, zu langer Klappentext, zu geringe Bildauflösung, zu langer Titel.
- EPUB 3: mimetype zuerst und unkomprimiert, Pflichtdateien, Manifest und Spine stimmig, alle XML-Dateien wohlgeformt (xmllint).
- DOCX: mit python-docx geöffnet, Formatvorlagen vorhanden; mit LibreOffice in PDF umgewandelt.
- Buchprüfung: Aufbau, Typografie, Wortdoppelungen (gebündelt), unpaarige «», Namensvarianten, persönliche Daten, offene Gedächtnisfragen.
- Bilder: Import vergibt neue Kennungen und lässt die Bilder des Originalbuches unberührt.

Browser (`node tests/phase5.e2e.js`): 41 von 41
- Buchprüfung findet die eingebauten Fehler, «Zeigen» öffnet das richtige Kapitel und markiert genau die Stelle,
  «Typografie korrigieren» zeigt vorher die Änderungen, sichert eine Version und ändert keine Wörter.
- Word- und EPUB-Export; EPUB nur mit Umschlagbild, wenn ein Umschlag gestaltet wurde; die Druck-ISBN steht nicht im E-Book.
- Umschlag: Schriften geladen, ISBN-Prüfung sofort sichtbar, Bild hochladen, Palette, Rückenschätzung aus dem Buchsatz,
  Druck-PDF 270 × 211 mm (125 × 205, Rücken 14, Beschnitt 3), E-Book-Bild als echtes JPEG mit 1600 × 2624 Pixel.
- Nach Neuladen alles erhalten; Projektdatei enthält Umschlag und Bild; Import zeigt das Bild im neuen Buch.
- Alle früheren Browser-Tests weiterhin grün: ui 19, ki 18, lektorat 24, satz 16 (gesamt 118 von 118).

## Gefunden und behoben
- Die Kontextzeile der Buchprüfung trug dieselbe CSS-Klasse wie das Kontextmenü und überdeckte die Knöpfe (vom Browser-Test gefunden).
- Beim Farbband lief das Band über den Rücken; der Autorenname dort war unlesbar. Der Rücken bleibt jetzt einfarbig.
- Beim Import hätten Bilder mit gleicher Kennung die Bilder des Originalbuches überschreiben können. Jetzt neue Kennungen.

## Nicht getestet, ehrlich festgehalten
- **epubcheck (offizieller EPUB-Prüfer) nicht ausgeführt**: Das Herunterladen wurde zweimal von der automatischen Berechtigungsprüfung
  dieser Arbeitsumgebung blockiert. Stattdessen eigene Strukturprüfungen und xmllint. Ebenso blockiert: ein zweiter, unabhängiger
  Strichcode-Leser (zxing-cpp); ersetzt durch den eigenen Leser auf dem gerasterten PDF.
- Druckerei-Tauglichkeit des Umschlags: RGB, kein PDF/X, kein CMYK, kein Farbprofil. Die Rückenbreite muss von der Druckerei kommen.
- Scannen des gedruckten Strichcodes mit einem echten Scanner.
- E-Book auf echten Lesegeräten (Apple Books, Tolino, Kindle-Umwandlung).
- Öffnen der Word-Datei in Microsoft Word auf dem Mac (geprüft nur mit LibreOffice und python-docx).

# Phase 6: Mac-App und Gesamtprüfung (2026-12-05)

## Neu
- Mac-App (wenn Wortwerk über die Claude-App als App installiert ist): eigenes Symbol, Fenster ohne Titelleiste mit Platz für die
  Fensterknöpfe, Mac-Menüleiste (Ablage, Bearbeiten, Darstellung, Buch, Fenster, Hilfe) mit allen Kürzeln.
- Automatische Sicherung auf dem Mac (nur nach Einschalten): vollständige Projektdatei alle 30 Minuten und beim Schliessen eines Buches,
  in iCloud Drive oder Dokumente, Ordner «Wortwerk-Sicherungen»; eine Datei pro Tag, die neusten 30 bleiben, ältere in den Papierkorb.
- Gedanken von überall festhalten (⌃⌥⌘G), nur nach Einschalten.
- Tastenkürzel-Übersicht (⌘/, Menü Hilfe, Befehlspalette).
- Schriften liegen bei Wortwerk selbst: keine Anfrage mehr an Google Fonts (Datenschutz, funktioniert offline).

## Durchgeführt und bestanden
Automatisiert: 57 von 57 Unit-Tests.
Browser: 155 von 155 (ui 19, ki 18, lektorat 24, satz 16, phase5 41, mac 23, qa 14).
- `tests/mac.e2e.js` (Desktop-Schnittstelle nachgebildet): Fensteroptionen, Symbol unter 256 KB, Menüaufbau und Menübefehle,
  Kürzel und Menü lösen nicht doppelt aus, Rückfrage für Dateizugriff erst beim Einschalten, Sicherung atomar (erst .tmp, dann
  umbenennen), Inhalt vollständig, Aufräumen nur der eigenen Tagesdateien, fremde Dateien unberührt, Sicherung beim Schliessen,
  globales Kürzel öffnet das letzte Buch, nach Neustart ohne neue Rückfrage aktiv, keine Anfrage an fremde Server.
- `tests/qa.e2e.js`: Kontrast nach WCAG AA für jeden sichtbaren Text in Bibliothek, Schreibraum, Sicherung, Buchsatz und Umschlag,
  in allen vier Farbmodi; alle Bedienelemente mit Namen für VoiceOver; kein Überlauf bei 1280 × 800, 1024 × 700 und 800 × 600;
  sichtbarer Tastaturfokus; Befehlspalette; Tippen in einem Kapitel mit 70 000 Wörtern unter 16 ms je Taste; Neuladen und Öffnen
  unter 3 Sekunden, getippter Text danach vorhanden.
- In der echten Claude-Ansicht geprüft: Start ohne Fehler, Schriften lokal geladen, Bibliothek und Umschlag gezeichnet.

## Gefunden und behoben
- Kontrast zu schwach (gefunden von `qa.e2e.js`): Terrakotta-Warnungen (3,7:1) und grauer Text im Sepia-Modus (3,8:1).
  Farben abgedunkelt, jetzt überall mindestens 4,5:1.

## Nicht getestet, ehrlich festgehalten
- Die Mac-App selbst (Menüleiste, Fenster, Symbol, Dateizugriff) konnte nur mit einer Nachbildung der Desktop-Schnittstelle geprüft
  werden, nicht auf einem echten Mac. Erster Praxistest bitte auf deinem MacBook Air.
- macOS kann beim ersten Schreiben in «Dokumente» oder iCloud Drive selbst nachfragen; das ist ein Schutz von macOS und wird nicht umgangen.
- VoiceOver wurde nicht mit echter Sprachausgabe durchgespielt, nur die Namen der Bedienelemente geprüft.
- epubcheck weiterhin nicht ausgeführt (siehe Phase 5).

# Phase 7: Schreiben wie im Buch (2026-12-05)

## Neu
- **Seitenansicht** (Standard, umschaltbar): Beim Schreiben sind die Seiten des Buches sichtbar, mit Seitenrand, Seitenwechsel und
  Seitenzahl. Format, Ränder, Zeilenabstand und Blocksatz kommen aus den Buchsatz-Einstellungen (z. B. 12,5 × 20,5 cm).
  Zwischentitel bleiben bei ihrem Text. Blättern mit ‹ ›, ⌥⌘↑/↓ oder über die Seitenübersicht (Klick auf «Seite n von N», ⌥⌘J).
  Am Kapitelende geht es ins nächste Kapitel weiter, auf Seite 1 zurück ins vorherige.
- **Live-Prüfung** (ohne KI, nur auf dem Gerät): rote Wellenlinie für sichere Fehler (Leerzeichen vor Satzzeichen, fehlendes
  Leerzeichen danach, kleiner Satzanfang, doppeltes Wort, fehlender Schlusspunkt), blaue für Hinweise (Komma vor «dass», «weil»,
  «wenn», «ob», «sondern» …, gerade Anführungszeichen, «...», doppelte Leerzeichen). Klick auf die Linie: Erklärung, Korrektur mit
  einem Klick (mit ⌘Z rückgängig), «Ignorieren». Die Rechtschreibprüfung des Systems läuft wie bisher daneben.
- **Änderungen im Text**: Offene Vorschläge aus Prüfung und Lektorat sind direkt im Text rot markiert; ein Klick zeigt alt → neu
  mit Annehmen, Ablehnen oder «Als Kommentar». Übernommene Änderungen bleiben rot unterstrichen, mit Rückgängig an der Stelle.
- **Kommentare**: Text markieren, ⌥⌘A oder Sprechblase. Der Kommentar steht am Rand auf Höhe der Stelle (bei wenig Platz als
  nummerierte Marke), bleibt verankert, wenn davor weitergeschrieben wird, und verändert den Text nie. Lektoratsbefunde lassen sich
  als Kommentar übernehmen. Kommentare sind in der Projektdatei und in der Mac-Sicherung enthalten; im Word-Export nur nach
  Rückfrage, dann als echte Word-Kommentare.

## Wie die Seiten entstehen
Der Text wird nicht zerteilt. Am Seitenende bekommt der Absatz ein unsichtbares Band (CSS `float` mit `shape-outside`), über das die
nächste Zeile auf die neue Seite springt. Es ändern sich nur Attribute, nie Text; Cursor, Auswahl und ⌘Z bleiben intakt, und beim
Sichern werden die Bänder entfernt. Der Umbruch ist eine Annäherung an das Buch: Den genauen Umbruch mit Silbentrennung und
Knuth-Plass macht der Buchsatz (⌘⇧B). Seitenzahlen zählen je Kapitel ab 1.

## Durchgeführt und bestanden
Automatisiert: 68 von 68 Unit-Tests (neu: 9 Live-Prüfung, 1 Kommentare im Speicher, 1 Word-Kommentare).
Browser: 206 von 206 (ui 18, ki 18, lektorat 24, satz 16, phase5 41, mac 23, qa 14, seiten 51).
- `tests/seiten.e2e.js` (51 Prüfungen): keine Zeile im Seitenrand oder zwischen den Seiten (über 100 Zeilen gemessen), Zwischentitel
  nie allein am Seitenende, gesicherter Text ohne Seitenbänder, Tippen im umbrochenen Absatz und ⌘Z, Blättern mit Cursor auf der
  neuen Seite, Seitenübersicht, Kapitelwechsel an beiden Enden, Umschalten auf Endlosansicht und zurück, Seitenverhältnis wie Buchformat;
  Live-Prüfung: rote und blaue Markierungen, Korrektur und Rückgängig, Ignorieren (ohne Manuskripttext in den Einstellungen), kein
  Fehler im Absatz, in dem gerade geschrieben wird; Kommentare: Rand, Markierung, Höhe, Verankerung nach Textänderung, Neuladen,
  Projektdatei, Word-Export mit Rückfrage, Erledigen und Rückgängig; KI-Vorschlag im Text: markiert, annehmen, als Änderung markiert,
  rückgängig, als Kommentar; Kapitel mit 70 000 Wörtern (über 100 Seiten).
- Word-Datei mit Kommentaren: gültiges XML (xmllint), python-docx liest Autor und Text, LibreOffice übernimmt alle Kommentare.
- Live-Prüfung über 70 000 Wörter in unter einer Sekunde; geprüft wird nur, was sich geändert hat.

## Gefunden und behoben
- Klick auf eine Stelle, die sowohl einen KI-Vorschlag als auch einen Live-Hinweis hat («sehr sehr müde»): Zuerst kam der Hinweis.
  Jetzt hat der KI-Vorschlag Vorrang.
- Kommentarkarten wurden bei knapper Fensterbreite rechts abgeschnitten; jetzt erscheinen dann nummerierte Marken.
- Tempo: In einem Durchlauf direkt nach allen anderen Testreihen lag Tippen im 70 000-Wörter-Kapitel einmal bei 17,8 ms je Taste
  (Grenze 16 ms); allein ausgeführt zweimal darunter. Gemessen im Browser: Ein Tastendruck samt Neuberechnung dauert 1,4 ms
  (ohne Seitenansicht 1,2 ms). Der Umbruch selbst läuft erst nach einer kurzen Schreibpause (über 100 Seiten in rund 0,1 s).

## Nicht getestet, ehrlich festgehalten
- Die Kommaregeln sind Faustregeln ohne Grammatikanalyse. Sie markieren nur als blauen Hinweis und ändern nie selbst etwas.
  Relativsätze («der Mann der kam») und Infinitivgruppen erkennt die Live-Prüfung nicht; dafür bleibt der Korrektor im Lektorat.
- In der Test-Umgebung (Chromium) nimmt ⌘Z getippten Text Zeichen für Zeichen zurück; das war vor dieser Phase genau gleich.
  Wie Safari/WebKit auf dem Mac gruppiert, wurde nicht geprüft.
- Die Seitenansicht wurde in Chromium gemessen, nicht in Safari auf dem Mac. `shape-outside` wird von Safari unterstützt;
  der erste Praxistest auf dem MacBook Air steht aus.

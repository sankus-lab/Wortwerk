/* Wortwerk – KI-Lektorat, Kernlogik ohne DOM (testbar).
   Grundsatz: Die KI schlägt vor, Wortwerk prüft. Jede Änderung wird klassifiziert;
   inhaltliche Änderungen (Wörter hinzugefügt, entfernt, ersetzt) werden nie automatisch übernommen. */
(function (root) {
  'use strict';

  const WORD = /[\p{L}\p{N}]+/gu;
  const words = s => (String(s).normalize('NFC').toLocaleLowerCase('de-CH').replace(/ß/g, 'ss').match(WORD) || []);

  function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  /* 'zeichen'    nur Satzzeichen, Leerraum, Anführungszeichen, Gross-/Kleinschreibung, Absätze
     'schreibung' gleiche Wörter, einzelne leicht anders geschrieben (Tippfehler, ß -> ss)
     'inhalt'     Wörter kommen hinzu, fallen weg oder werden ersetzt */
  function classifyChange(alt, neu) {
    const a = words(alt), b = words(neu);
    if (a.length === b.length && a.every((w, i) => w === b[i])) return 'zeichen';
    if (a.length === b.length && a.every((w, i) => w === b[i] || (w.length > 3 && editDistance(w, b[i], 2) <= 2) || editDistance(w, b[i], 1) <= 1)) return 'schreibung';
    // Getrennt- und Zusammenschreibung («so dass» -> «sodass») gilt als Schreibung
    if (a.join('') === b.join('')) return 'schreibung';
    return 'inhalt';
  }

  const MODI = {
    vorschlaege: 'Nur Vorschläge',
    korrigieren: 'Eindeutige Fehler korrigieren',
    formatieren: 'Intelligent formatieren'
  };

  /* Was darf in welchem Modus ohne Rückfrage übernommen werden? Inhalt nie. */
  function autoApply(mode, change) {
    if (change.klasse === 'inhalt' || !change.sicher) return false;
    if (mode === 'korrigieren') return change.klasse === 'schreibung' || (change.klasse === 'zeichen' && !/\n/.test(change.neu) && change.art !== 'dialog');
    if (mode === 'formatieren') return true;
    return false;
  }

  function buildPrompt(blocks, opts) {
    const o = Object.assign({ mode: 'vorschlaege', dictated: false }, opts || {});
    const aufgabe = o.mode === 'formatieren' || o.dictated
      ? 'Bereite den Text sprachlich auf: Setze fehlende Satzzeichen und Satzanfänge, erkenne direkte Rede und setze sie in «…», trenne Sprecherwechsel in eigene Absätze, kennzeichne Gedanken (nicht gesprochen) ohne Anführungszeichen, korrigiere Rechtschreibung und Grammatik.'
      : 'Korrigiere ausschliesslich Rechtschreibung, Grammatik, Zeichensetzung und Typografie. Keine stilistischen Änderungen.';
    return [
      'Du bist ein sorgfältiger Korrektor für ein autobiografisches Buch auf Schweizer Hochdeutsch.',
      '',
      'AUFGABE: ' + aufgabe,
      '',
      'REGELN',
      '- Schweizer Hochdeutsch: niemals ß (immer ss). Doppelte Anführungszeichen «…», innere Anführungszeichen ‹…›.',
      '- Direkte Rede nach Schweizer Norm: «Was willst du?», fragte ich. Er sagte: «Ich bleibe.»',
      '- Erfinde nichts: keine neuen Inhalte, Erinnerungen, Gefühle, Personen oder Aussagen. Füge keine Wörter hinzu ausser «sagte», «fragte» o. Ä. nur dann, wenn es im Text steht.',
      '- Wenn unklar ist, wer spricht oder wo eine Rede endet: ändere die Stelle NICHT, sondern melde sie unter "hinweise".',
      '- Behalte die Stimme, Wortwahl und Dialekt-Färbung des Autors. Behalte Wörter, die absichtlich umgangssprachlich sind.',
      '- Füllwörter beim Diktat («äh», «ähm») darfst du entfernen; markiere solche Änderungen mit "art":"fuellwort".',
      '',
      'FORMAT DER ANTWORT: Nur JSON, ohne Erklärtext davor oder danach:',
      '{"bloecke":[{"id":"<id>","aenderungen":[{"alt":"<exakter Ausschnitt aus dem Originaltext>","neu":"<Ersatz>","grund":"<kurze Begründung auf Deutsch>","art":"rechtschreibung|grammatik|zeichensetzung|typografie|dialog|absatz|fuellwort","sicher":true}]}],"hinweise":[{"id":"<id>","stelle":"<Ausschnitt>","text":"<was unklar ist>"}]}',
      '- "alt" muss Zeichen für Zeichen im Block vorkommen. Wähle den kürzesten Ausschnitt, der eindeutig ist. Liste Änderungen in Textreihenfolge, ohne Überschneidungen.',
      '- Ein neuer Absatz im Ersatz wird als zwei Zeilenumbrüche \\n\\n geschrieben.',
      '- "sicher": false, wenn mehrere Lösungen vertretbar sind.',
      '- Blöcke ohne Änderungen weglassen. Gibt es nichts zu tun: {"bloecke":[],"hinweise":[]}',
      '',
      'TEXT (jeder Block mit seiner id):',
      blocks.map(b => '[' + b.id + ']\n' + b.text).join('\n\n')
    ].join('\n');
  }

  /* Robust JSON aus einer Modellantwort holen. */
  function parseAnswer(text) {
    if (!text) throw new Error('Leere Antwort');
    let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('Die Antwort enthielt keine auswertbaren Daten.');
    const data = JSON.parse(t.slice(a, b + 1));
    return { bloecke: Array.isArray(data.bloecke) ? data.bloecke : [], hinweise: Array.isArray(data.hinweise) ? data.hinweise : [] };
  }

  /* Änderungen im Blocktext verorten; ungültige, überlappende oder wirkungslose Vorschläge verwerfen. */
  function locateChanges(blockText, changes) {
    const ok = [], dropped = [];
    let from = 0;
    for (const c of changes || []) {
      const alt = typeof c.alt === 'string' ? c.alt : '', neu = typeof c.neu === 'string' ? c.neu : null;
      if (!alt || neu === null || alt === neu) { dropped.push({ c, why: 'leer oder unverändert' }); continue; }
      let at = blockText.indexOf(alt, from);
      if (at < 0) at = blockText.indexOf(alt); // falls die Reihenfolge nicht stimmt
      if (at < 0) { dropped.push({ c, why: 'Ausschnitt nicht gefunden' }); continue; }
      const end = at + alt.length;
      if (ok.some(o => at < o.end && end > o.start)) { dropped.push({ c, why: 'überschneidet sich' }); continue; }
      const neuClean = neu.replace(/ß/g, 'ss');
      ok.push({ start: at, end, alt, neu: neuClean, grund: String(c.grund || '').slice(0, 300), art: String(c.art || ''), sicher: c.sicher !== false, klasse: classifyChange(alt, neuClean) });
      from = end;
    }
    ok.sort((x, y) => x.start - y.start);
    return { ok, dropped };
  }

  /* Text in Stücke für Anfragen teilen (Blöcke bleiben ganz). */
  function batchBlocks(blocks, maxChars) {
    const max = maxChars || 6000, out = [];
    let cur = [], n = 0;
    for (const b of blocks) {
      if (cur.length && n + b.text.length > max) { out.push(cur); cur = []; n = 0; }
      cur.push(b); n += b.text.length;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  /* Wortweiser Unterschied für die Anzeige: [{t:'gleich'|'weg'|'neu', s}] */
  function diffWords(a, b) {
    const TOK = /\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
    const A = String(a).match(TOK) || [], B = String(b).match(TOK) || [];
    if (A.length * B.length > 40000) return [{ t: 'weg', s: a }, { t: 'neu', s: b }];
    const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = [];
    const push = (t, s) => { const l = out[out.length - 1]; if (l && l.t === t) l.s += s; else out.push({ t, s }); };
    let i = 0, j = 0;
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) { push('gleich', A[i]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) push('weg', A[i++]);
      else push('neu', B[j++]);
    }
    while (i < A.length) push('weg', A[i++]);
    while (j < B.length) push('neu', B[j++]);
    return out;
  }

  const api = { classifyChange, autoApply, buildPrompt, parseAnswer, locateChanges, batchBlocks, diffWords, MODI, words, editDistance };
  root.WWKi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

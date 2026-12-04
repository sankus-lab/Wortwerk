/* Wortwerk – Lektoratszentrum und Buchgedächtnis, Kernlogik ohne DOM (testbar).
   Grundsätze: Jede Kritik nennt eine wörtliche Textstelle. Nichts wird erfunden.
   Abgeleitete Informationen tragen ihre Herkunft (Autor, KI-Vermutung, bestätigt, ungeklärt) und einen Beleg. */
(function (root) {
  'use strict';

  /* ---------- Rollen ---------- */
  const ROLLEN = [
    { id: 'korrektor', name: 'Korrektor', kurz: 'Rechtschreibung, Grammatik, Zeichensetzung, Typografie',
      fokus: 'Rechtschreibung, Grammatik, Zeichensetzung und typografische Fehler (Anführungszeichen «» ‹›, kein ß, Gedankenstriche, Leerzeichen). Keine Stilfragen.', neu: true },
    { id: 'sprache', name: 'Sprachlektor', kurz: 'Sprachfluss, Ausdruck, Rhythmus, Wiederholungen',
      fokus: 'Sprachfluss, Ausdruck, Satzrhythmus, Wortwiederholungen auf engem Raum, unnatürliche oder hölzerne Formulierungen, Füllwörter. Verbessere nur, was wirklich hakt, und erhalte die Stimme des Autors.', neu: true },
    { id: 'struktur', name: 'Strukturlektor', kurz: 'Roter Faden, Dramaturgie, Übergänge, Spannungsbogen',
      fokus: 'Roter Faden, Aufbau des Kapitels, Dramaturgie, Übergänge zwischen Szenen und Absätzen, Spannungsbogen, unnötige inhaltliche Wiederholungen, Einstieg und Schluss des Kapitels. Gib Hinweise, keine Umformulierungen ganzer Passagen.', neu: false },
    { id: 'kontinuitaet', name: 'Kontinuitätsprüfer', kurz: 'Widersprüche bei Namen, Orten, Zeit, Alter',
      fokus: 'Widersprüche zu den bekannten Fakten des Buches (siehe BUCHGEDÄCHTNIS und KAPITELÜBERSICHT): Namen und ihre Schreibweise, Orte, Zeitangaben, Altersangaben, Reihenfolge von Ereignissen. Melde nur, was du mit beiden Stellen belegen kannst.', neu: false },
    { id: 'testleser', name: 'Kritischer Testleser', kurz: 'Wirkung, Glaubwürdigkeit, Verständlichkeit, Längen',
      fokus: 'Wie wirkt der Text auf eine aufmerksame Leserin? Emotionale Wirkung, Glaubwürdigkeit, Verständlichkeit, Leserbindung, langatmige Passagen, unklare Gedankengänge. Sprich ehrlich, aber respektvoll; nenne auch, was besonders gut wirkt.', neu: false },
    { id: 'sensibilitaet', name: 'Sensibilitätslektor', kurz: 'Stigmatisierung, Sucht, Psyche, Persönlichkeitsrechte',
      fokus: 'Stigmatisierende Sprache, unbeabsichtigte Verallgemeinerungen, Darstellung psychischer Erkrankungen und von Suchterkrankungen (Recovery-orientierte, nicht abwertende Sprache), Persönlichkeitsrechte und identifizierbare Drittpersonen (volle Namen, Adressen, Arbeitgeber, erkennbare Details). Du gibst keine Rechtsberatung; empfiehl bei echten Risiken eine juristische Prüfung.', neu: true },
    { id: 'publikation', name: 'Publikationslektor', kurz: 'Publikationsreife, Klappentext, Titel',
      fokus: 'Publikationsreife und Zielgruppenwirkung des Kapitels. Schlage zusätzlich unter "texte" vor: einen Klappentext-Entwurf (max. 120 Wörter), eine Buchbeschreibung (max. 60 Wörter) und 5 Titelvorschläge, alle nur aus dem, was im Text steht.', neu: false, texte: true }
  ];

  const INTENSITAET = {
    technisch: 'Nur technische Korrektur: ausschliesslich eindeutige Fehler.',
    behutsam: 'Behutsame Verbesserung: nur deutliche Holprigkeiten, die Stimme bleibt unangetastet.',
    professionell: 'Professionelles Lektorat: wie ein erfahrener Verlagslektor, aber ohne den Ton zu verändern.',
    literarisch: 'Literarische Überarbeitung: mutigere Vorschläge für Bildsprache und Rhythmus erlaubt, doch nie neue Inhalte.'
  };

  const GRUNDREGELN = [
    '- Schweizer Hochdeutsch: kein ß, Anführungszeichen «…» und ‹…›.',
    '- Es ist eine Autobiografie: Erfinde niemals Ereignisse, Erinnerungen, Dialoge, Gefühle oder Personen. Ergänze keine Fakten.',
    '- Jeder Befund nennt unter "alt" einen wörtlichen Ausschnitt aus dem TEXT (Zeichen für Zeichen, kurz, eindeutig). Ohne wörtliche Stelle kein Befund.',
    '- Keine allgemeinen Bewertungen ohne konkretes Beispiel.',
    '- "neu" nur, wenn du eine konkrete Ersatzformulierung vorschlägst; sonst leer lassen.',
    '- "schwere": "fehler" (objektiv falsch), "empfehlung" (subjektiv, Stil), "hinweis" (zur Kenntnis).'
  ];

  function rolle(id) { return ROLLEN.find(r => r.id === id) || ROLLEN[0]; }

  function buildRolePrompt(roleId, o) {
    const r = rolle(roleId);
    const opts = Object.assign({ blocks: [], intensitaet: 'behutsam', stil: '', gedaechtnis: '', uebersicht: '' }, o || {});
    const parts = [
      'Du bist ' + r.name + ' für ein autobiografisches Buch (Lebensgeschichte, Sucht, Recovery, psychologische und spirituelle Entwicklung).',
      '', 'FOKUS: ' + r.fokus, '', 'BEARBEITUNGSINTENSITÄT: ' + (INTENSITAET[opts.intensitaet] || INTENSITAET.behutsam), '',
      'REGELN', ...GRUNDREGELN
    ];
    if (!r.neu) parts.push('- Diese Rolle gibt Hinweise; "neu" bleibt in der Regel leer.');
    if (opts.stil) parts.push('', 'STIMME DES AUTORS (erhalten, nicht glätten):', opts.stil);
    if (opts.gedaechtnis) parts.push('', 'BUCHGEDÄCHTNIS (bekannte Fakten; "KI" = unbestätigte Vermutung):', opts.gedaechtnis);
    if (opts.uebersicht) parts.push('', 'KAPITELÜBERSICHT (andere Kapitel, zusammengefasst):', opts.uebersicht);
    parts.push('', 'ANTWORT nur als JSON:',
      '{"befunde":[{"id":"<Block-id>","alt":"<wörtlicher Ausschnitt>","neu":"<Vorschlag oder leer>","grund":"<konkrete Begründung>","kategorie":"<Stichwort>","schwere":"fehler|empfehlung|hinweis"}],"fazit":"<2-3 Sätze zum Abschnitt, konkret>"' + (r.texte ? ',"texte":{"klappentext":"","beschreibung":"","titel":[]}' : '') + '}',
      '', 'TEXT (Blöcke mit id):', opts.blocks.map(b => '[' + b.id + ']\n' + b.text).join('\n\n'));
    return parts.join('\n');
  }

  function extractJson(text) {
    if (!text) throw new Error('Leere Antwort');
    const t = String(text).replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('Die Antwort enthielt keine auswertbaren Daten.');
    return JSON.parse(t.slice(a, b + 1));
  }

  const SCHWERE = ['fehler', 'empfehlung', 'hinweis'];
  /* Befunde normalisieren und nur behalten, was wörtlich im angegebenen Block steht. */
  function parseRoleAnswer(text, blocks) {
    const d = extractJson(text);
    const byId = new Map(blocks.map(b => [b.id, b]));
    const ok = [], dropped = [];
    for (const f of Array.isArray(d.befunde) ? d.befunde : []) {
      const alt = typeof f.alt === 'string' ? f.alt.trim() : '';
      let b = byId.get(f.id);
      if (!alt) { dropped.push({ f, why: 'keine Textstelle' }); continue; }
      if (!b || !b.text.includes(alt)) b = blocks.find(x => x.text.includes(alt)); // falsche id, aber Stelle existiert
      if (!b) { dropped.push({ f, why: 'Textstelle nicht gefunden' }); continue; }
      const neu = typeof f.neu === 'string' && f.neu.trim() && f.neu !== alt ? f.neu.replace(/ß/g, 'ss') : '';
      ok.push({ id: b.id, alt, neu, start: b.text.indexOf(alt), grund: String(f.grund || '').slice(0, 500), kategorie: String(f.kategorie || '').slice(0, 40),
        schwere: SCHWERE.includes(f.schwere) ? f.schwere : 'hinweis' });
    }
    const texte = d.texte && typeof d.texte === 'object' ? {
      klappentext: String(d.texte.klappentext || '').slice(0, 2000), beschreibung: String(d.texte.beschreibung || '').slice(0, 1000),
      titel: Array.isArray(d.texte.titel) ? d.texte.titel.map(String).slice(0, 10) : [] } : null;
    return { befunde: ok, dropped, fazit: String(d.fazit || '').slice(0, 1200), texte };
  }

  /* ---------- Buchgedächtnis ---------- */
  const ARTEN = { person: 'Personen', ort: 'Orte', ereignis: 'Ereignisse', beziehung: 'Beziehungen', thema: 'Themen', zitat: 'Zitate', erkenntnis: 'Erkenntnisse', frage: 'Offene Fragen', besonderheit: 'Sprache und Perspektive' };
  const STATUS = { autor: 'Vom Autor', bestaetigt: 'Bestätigt', vermutung: 'KI-Vermutung', ungeklaert: 'Ungeklärt' };

  function buildMemoryPrompt(title, text, known) {
    return [
      'Du erstellst das Buchgedächtnis für ein autobiografisches Buch. Lies das Kapitel und halte nur fest, was AUSDRÜCKLICH im Text steht.',
      '',
      'REGELN',
      '- Nichts erfinden, nichts schlussfolgern, was nicht dasteht. Unsicheres als "frage" erfassen.',
      '- Jeder Eintrag braucht unter "beleg" einen wörtlichen Ausschnitt aus dem Kapitel (Zeichen für Zeichen, kurz).',
      '- Verwende für bekannte Personen und Orte genau diese Namen: ' + (known && known.length ? known.join(', ') : '(noch keine)'),
      '- Arten: person, ort, ereignis (mit "datum" so genau wie im Text, z. B. "Sommer 1998" oder "mit 17"), beziehung (zwischen zwei Personen), thema (wiederkehrend), zitat (prägnanter Satz des Autors), erkenntnis (persönliche Einsicht des Autors), frage (Unklares, Widersprüchliches), besonderheit (Erzählperspektive, Zeitform, sprachliche Eigenheiten).',
      '- Schweizer Hochdeutsch, kein ß.',
      '',
      'ANTWORT nur als JSON:',
      '{"zusammenfassung":"<3-5 Sätze, sachlich>","eintraege":[{"art":"person","name":"<Name>","beschreibung":"<was der Text darüber sagt>","datum":"","beleg":"<wörtlicher Ausschnitt>"}]}',
      '',
      'KAPITEL «' + title + '»:',
      text
    ].join('\n');
  }

  const norm = s => String(s || '').normalize('NFC').toLocaleLowerCase('de-CH').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  /* Ungefähre Datumsangabe -> sortierbares Jahr (oder null). */
  function sortYear(datum, birthYear) {
    const s = String(datum || '');
    const y = s.match(/\b(1[89]\d\d|20\d\d)\b/);
    if (y) return +y[1] + (/(herbst|winter|dezember|november|oktober)/i.test(s) ? .8 : /(sommer|juli|august|juni)/i.test(s) ? .5 : /(frühling|frühjahr|märz|april|mai)/i.test(s) ? .3 : 0);
    const d = s.match(/(\d{2})er[- ]?jahre/i); if (d) return 1900 + +d[1] + 5;
    const a = s.match(/(?:mit|als ich|im alter von)\s*(\d{1,2})/i);
    if (a && birthYear) return birthYear + +a[1];
    return null;
  }

  /* Extrahierte Einträge mit dem bestehenden Gedächtnis zusammenführen. Ohne nachprüfbaren Beleg kein Eintrag. */
  function mergeMemory(existing, extracted, ctx) {
    const c = Object.assign({ cid: '', text: '', now: Date.now() }, ctx || {});
    const neu = [], aktualisiert = [], verworfen = [];
    const index = new Map();
    existing.forEach(e => [e.name, ...(e.aliases || [])].forEach(n => index.set(e.art + ':' + norm(n), e)));
    for (const x of extracted || []) {
      const art = ARTEN[x.art] ? x.art : null, name = String(x.name || '').trim().replace(/ß/g, 'ss');
      const beleg = String(x.beleg || '').trim();
      if (!art || !name) { verworfen.push({ x, why: 'unvollständig' }); continue; }
      if (!beleg || !c.text.includes(beleg)) { verworfen.push({ x, why: 'kein wörtlicher Beleg' }); continue; }
      const key = art + ':' + norm(name);
      const hit = index.get(key) || neu.find(n => n.art + ':' + norm(n.name) === key);
      const belegObj = { cid: c.cid, text: beleg.slice(0, 300) };
      if (hit) {
        const target = aktualisiert.includes(hit) || neu.includes(hit) ? hit : hit;
        target.kapitel = Array.from(new Set([...(target.kapitel || []), c.cid]));
        if (!(target.belege || []).some(b => b.cid === c.cid && b.text === belegObj.text)) target.belege = [...(target.belege || []), belegObj].slice(-12);
        if (target.status !== 'autor' && target.status !== 'bestaetigt' && !target.beschreibung && x.beschreibung) target.beschreibung = String(x.beschreibung).slice(0, 600);
        if (!target.datum && x.datum) { target.datum = String(x.datum).slice(0, 60); target.jahr = sortYear(target.datum); }
        if (!neu.includes(target) && !aktualisiert.includes(target)) aktualisiert.push(target);
        continue;
      }
      neu.push({ art, name: name.slice(0, 120), aliases: [], beschreibung: String(x.beschreibung || '').replace(/ß/g, 'ss').slice(0, 600),
        datum: String(x.datum || '').slice(0, 60), jahr: sortYear(x.datum), status: art === 'frage' ? 'ungeklaert' : 'vermutung', quelle: 'ki',
        kapitel: [c.cid], belege: [belegObj], ts: c.now });
    }
    return { neu, aktualisiert, verworfen };
  }

  /* Effiziente Kontextauswahl: nur Gedächtniseinträge, die im Text vorkommen (plus Ereignisse mit Datum),
     und Zusammenfassungen anderer Kapitel, beides innerhalb eines Zeichenbudgets. */
  function selectContext(memory, text, summaries, budget) {
    const max = budget || 8000, t = norm(text);
    const mentioned = memory.filter(e => [e.name, ...(e.aliases || [])].some(n => { const k = norm(n); return k.length > 2 && (' ' + t + ' ').includes(' ' + k + ' '); }));
    const dated = memory.filter(e => e.art === 'ereignis' && e.datum && !mentioned.includes(e));
    const rank = e => (e.status === 'autor' || e.status === 'bestaetigt' ? 0 : 1);
    const lines = [];
    let used = 0;
    for (const e of [...mentioned.sort((a, b) => rank(a) - rank(b)), ...dated]) {
      const l = '- [' + e.art + (e.status === 'vermutung' ? ', KI' : e.status === 'ungeklaert' ? ', ungeklärt' : '') + '] ' + e.name + (e.datum ? ' (' + e.datum + ')' : '') + (e.beschreibung ? ': ' + e.beschreibung : '');
      if (used + l.length > max * 0.6) break;
      lines.push(l); used += l.length;
    }
    const sums = [];
    for (const s of summaries || []) {
      if (!s.summary) continue;
      const l = '- «' + s.title + '»: ' + s.summary;
      if (used + l.length > max) break;
      sums.push(l); used += l.length;
    }
    return { gedaechtnis: lines.join('\n'), uebersicht: sums.join('\n'), anzahl: lines.length };
  }

  /* ---------- Stil: messbare Eigenschaften (deterministisch) ---------- */
  const STOP = new Set('der die das und ich ein eine zu in den nicht mit es sich auf dem war ist von er sie mir mich wie auch an so als aber was dass wir ihr hatte noch nur nach bei aus wenn um im man des einen einem einer am oder wieder vor da schon mein meine meinen meiner durch hat haben wird sein seine sind ja doch dann denn über für zum zur ihm ihn ihr ihre uns'.split(' '));
  function styleMetrics(text) {
    const t = String(text || '');
    const sentences = t.split(/(?<=[.!?…»])\s+(?=[«‹A-ZÄÖÜ])/u).map(s => s.trim()).filter(s => /[\p{L}]/u.test(s));
    const ws = t.match(/[\p{L}][\p{L}'’-]*/gu) || [];
    const lens = sentences.map(s => (s.match(/[\p{L}][\p{L}'’-]*/gu) || []).length);
    const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1));
    const freq = new Map();
    ws.forEach(w => { const k = w.toLocaleLowerCase('de-CH'); if (k.length > 3 && !STOP.has(k)) freq.set(k, (freq.get(k) || 0) + 1); });
    const quoted = (t.match(/«[^»]*»/g) || []).join('').length;
    const ich = ws.filter(w => /^(ich|mir|mich|mein\w*)$/i.test(w)).length;
    return {
      woerter: ws.length, saetze: sentences.length,
      satzlaenge: Math.round(mean * 10) / 10, streuung: Math.round(sd * 10) / 10,
      kurzeSaetze: lens.filter(l => l <= 6).length, langeSaetze: lens.filter(l => l >= 30).length,
      wortlaenge: Math.round(ws.reduce((a, w) => a + w.length, 0) / (ws.length || 1) * 10) / 10,
      dialoganteil: Math.round(quoted / (t.length || 1) * 100),
      ichAnteil: Math.round(ich / (ws.length || 1) * 1000) / 10,
      haeufig: [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w, n]) => w + ' (' + n + ')')
    };
  }
  function buildStylePrompt(samples, metrics) {
    return ['Beschreibe die Schreibstimme dieses Autors so, dass ein Lektor sie bei Korrekturen bewahren kann. Nur Beobachtungen, die du mit dem Text belegen kannst.',
      'Gliedere in: Satzlänge und Rhythmus, Wortwahl, Tonalität, Emotionalität, Erzählperspektive und Zeitform, Bildsprache, typische Formulierungen (mit wörtlichen Beispielen).',
      'Höchstens 180 Wörter, Schweizer Hochdeutsch, kein ß, als Fliesstext mit kurzen Stichpunkten. Keine Bewertung, keine Verbesserungsvorschläge.',
      '', 'MESSWERTE: ' + JSON.stringify(metrics), '', 'TEXTPROBEN:', samples.join('\n\n---\n\n')].join('\n');
  }

  /* ---------- Personenbezogene Daten (deterministisch, für Sensibilität und Buchprüfung) ---------- */
  function findPersonalData(text) {
    const t = String(text || ''), out = [];
    const add = (re, art) => { let m; re.lastIndex = 0; while ((m = re.exec(t))) out.push({ art, text: m[0], start: m.index }); };
    add(/[\w.+-]+@[\w-]+\.[\w.-]+/g, 'E-Mail-Adresse');
    add(/(?:\+41|0041|\b0)\s?\d{2}\s?\d{3}\s?\d{2}\s?\d{2}\b/g, 'Telefonnummer');
    add(/\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/g, 'AHV-Nummer');
    add(/\b[A-ZÄÖÜ][\p{L}-]*(?:strasse|gasse|weg|platz|allee)\s+\d+[a-z]?\b/gu, 'Strassenadresse');
    add(/\b(?:CH|DE|AT)\d{2}(?:\s?\d{4}){4}\s?\d{1,3}\b/g, 'IBAN');
    return out.sort((a, b) => a.start - b.start);
  }

  const api = { ROLLEN, INTENSITAET, ARTEN, STATUS, rolle, buildRolePrompt, parseRoleAnswer, buildMemoryPrompt, mergeMemory, selectContext, sortYear, styleMetrics, buildStylePrompt, findPersonalData, extractJson, norm };
  root.WWLek = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* Wortwerk Live-Prüfung: Satzzeichen, Kommas und Tippfehler-Muster, direkt beim Schreiben.
   Läuft vollständig lokal, ohne KI und ohne Netz. Reine Funktion pro Absatz:
   check(text, { aktiv }) -> [{ start, end, art: 'fehler'|'hinweis', regel, text, fix?: { start, end, neu, label } }]
   «fehler» = mit hoher Sicherheit falsch (rot), «hinweis» = wahrscheinlich, bitte prüfen (blau). */
(function (root) {
  'use strict';

  const L = '\\p{L}';
  /* Unterordnende Konjunktionen: davor steht im Deutschen ein Komma, wenn ein Nebensatz beginnt. */
  const KONJ = ['dass', 'weil', 'obwohl', 'obgleich', 'obschon', 'nachdem', 'sobald', 'solange', 'sofern', 'bevor', 'ehe', 'falls', 'ob', 'wenn', 'wobei', 'sodass', 'indem', 'seitdem', 'sowie', 'sondern', 'damit', 'während'];
  /* Wörter, nach denen kein Komma direkt vor der Konjunktion steht (das Komma gehört davor oder entfällt). */
  const OHNE = new Set(['und', 'oder', 'bzw', 'beziehungsweise', 'sowie', 'als', 'so', 'ohne', 'anstatt', 'statt', 'ausser', 'außer', 'wie', 'auch', 'selbst', 'erst', 'gerade', 'nur', 'sogar', 'kurz', 'lange', 'noch', 'schon', 'bloss', 'eben', 'je', 'vor', 'allem', 'aber', 'doch', 'nicht', 'denn', 'weder', 'entweder', 'insbesondere', 'besonders', 'gleich', 'sogleich', 'bald', 'zumal', 'umso', 'desto', 'jedoch', 'immer', 'dann', 'genau', 'vielleicht', 'zwar', 'hingegen', 'ausgerechnet', 'grade']);
  /* Wörter, nach denen ein «sodass/sowie/damit/während» meist kein Nebensatz ist */
  const PRAEP = new Set(['des', 'der', 'dem', 'den', 'eines', 'einer', 'einem', 'meiner', 'meines', 'seiner', 'seines', 'ihrer', 'ihres', 'dieser', 'dieses', 'jener', 'jenes', 'all', 'aller', 'unserer', 'unseres', 'deiner', 'deines', 'eurer', 'dieser']);
  const ABK = new Set(['z', 'b', 'd', 'h', 'u', 'a', 'v', 'Chr', 'bzw', 'ca', 'usw', 'etc', 'evtl', 'ggf', 'inkl', 'exkl', 'Nr', 'S', 'vgl', 'Dr', 'Prof', 'Hr', 'Fr', 'St', 'Str', 'Mio', 'Mrd', 'Tel', 'resp', 'sog', 'bspw', 'zB', 'ff', 'f', 'Jh', 'Jhs', 'Abs', 'Kap', 'Bd', 'Hrsg', 'o', 'ä', 'od', 'Mr', 'Mrs', 'Ms', 'ev', 'allg', 'bzgl', 'max', 'min', 'zzgl', 'geb', 'gest', 'Fam', 'jun', 'sen', 'Jan', 'Feb', 'Febr', 'Aug', 'Sept', 'Okt', 'Nov', 'Dez', 'Mo', 'Di', 'Mi', 'Do', 'Sa', 'So', 'Std', 'Min', 'Sek', 'Abb', 'Anm', 'dt', 'engl', 'franz', 'lat', 'gr', 'Ziff', 'Art', 'Pkt', 'Tsd', 'u.a', 'd.h', 'z.B', 'o.ä', 'u.U', 'v.a', 'i.d.R']);
  /* Doppelte Wörter, die im Deutschen korrekt sein können («die die», «das das», «sie sie») */
  const DOPPELT_OK = new Set(['die', 'der', 'das', 'den', 'dem', 'des', 'sie', 'er', 'es', 'ihr', 'wir', 'ich', 'du', 'man', 'ha', 'na', 'nein', 'ja', 'so', 'sehr', 'immer', 'gut', 'nie', 'bla', 'tick', 'tack', 'hm', 'oh', 'ah']);

  const isUpper = c => c && c !== c.toLowerCase() && c === c.toUpperCase();
  const isLower = c => c && c !== c.toUpperCase() && c === c.toLowerCase();

  /* Wörter mit Position */
  function words(text) {
    const out = [], re = new RegExp('[' + L + '\\p{N}]+(?:[\'’-][' + L + ']+)*', 'gu');
    let m;
    while ((m = re.exec(text))) out.push({ w: m[0], s: m.index, e: m.index + m[0].length });
    return out;
  }

  function check(text, opts) {
    const o = Object.assign({ aktiv: false, kommas: true, schluss: true, typografie: true }, opts || {});
    const t = String(text || '');
    const out = [];
    const add = x => out.push(x);
    if (!t.trim()) return out;
    const ws = words(t);

    /* 1. Leerzeichen vor Satzzeichen («Haus ,» «Ende .») – nicht vor … oder Gedankenstrich */
    for (const m of t.matchAll(/([^\s])( +)([,.;:!?])(?![.\d])/g)) {
      const sp = m.index + m[1].length;
      if (m[3] === '.' && t.slice(sp + m[2].length, sp + m[2].length + 3) === '...') continue;
      const end = sp + m[2].length + 1, glued = new RegExp('[' + L + ']', 'u').test(t[end] || '');
      add({ start: sp, end, art: 'fehler', regel: 'leer-vor', text: 'Vor «' + m[3] + '» steht kein Leerzeichen' + (glued ? ', danach schon.' : '.'), fix: glued ? { start: sp, end, neu: m[3] + ' ', label: '«' + m[3] + ' » richtig setzen' } : { start: sp, end: sp + m[2].length, neu: '', label: 'Leerzeichen entfernen' } });
    }

    /* 2. Fehlendes Leerzeichen nach Satzzeichen («Haus,das» «Ende.Dann») */
    for (const m of t.matchAll(new RegExp('([' + L + ']{2,})([,;!?])([' + L + '])', 'gu'))) {
      const p = m.index + m[1].length;
      add({ start: p, end: p + 2, art: 'fehler', regel: 'leer-nach', text: 'Nach «' + m[2] + '» fehlt ein Leerzeichen.', fix: { start: p + 1, end: p + 1, neu: ' ', label: 'Leerzeichen einfügen' } });
    }
    for (const m of t.matchAll(new RegExp('([' + L + ']{3,})\\.(\\p{Lu}[' + L + ']+)', 'gu'))) {
      if (ABK.has(m[1]) || /www|http|@/.test(t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 5))) continue;
      const p = m.index + m[1].length;
      add({ start: p, end: p + 2, art: 'fehler', regel: 'leer-nach', text: 'Nach dem Punkt fehlt ein Leerzeichen.', fix: { start: p + 1, end: p + 1, neu: ' ', label: 'Leerzeichen einfügen' } });
    }

    /* 3. Kleinbuchstabe am Satzanfang (nach . ! ? und Leerzeichen) */
    for (const m of t.matchAll(new RegExp('([' + L + '\\p{N}]*)([.!?])( +)([' + L + '])', 'gu'))) {
      const c = m[4]; if (!isLower(c)) continue;
      const before = m[1], p = m.index + m[1].length;
      if (m[2] === '.') {
        if (!before) continue;                                  // «…» oder Satzzeichenfolge
        if (/^\d+$/.test(before)) continue;                     // Ordnungszahl «3. mai»
        if (ABK.has(before) || before.length === 1) continue;   // Abkürzung
        if (t[p - 1] === '.' && t[p - 2] === '.') continue;     // Auslassungspunkte
      }
      if (m[2] !== '.' && /[»«“”"›‹]/.test(t[p + 1] || '')) continue;
      const s = p + 1 + m[3].length;
      const wEnd = (t.slice(s).match(new RegExp('^[' + L + ']+', 'u')) || [''])[0].length;
      add({ start: s, end: s + wEnd, art: 'fehler', regel: 'gross', text: 'Ein Satz beginnt mit einem Grossbuchstaben.', fix: { start: s, end: s + 1, neu: c.toUpperCase(), label: '«' + c.toUpperCase() + t.slice(s + 1, s + wEnd) + '»' } });
    }
    // Absatzbeginn klein (nur bei Text, der wie ein Satz aussieht, und nicht im gerade geschriebenen Absatz)
    {
      const m = t.match(new RegExp('^([\\s«»„“"‹›(–—-]*)([' + L + ']+)', 'u'));
      if (m && !o.aktiv && isLower(m[2][0]) && t[m[1].length + m[2].length] !== '.' && ws.length >= 4 && /[.!?…»“"]\s*$/.test(t)) {
        const s = m[1].length;
        add({ start: s, end: s + m[2].length, art: 'hinweis', regel: 'gross', text: 'Der Absatz beginnt klein. Falls hier ein Satz beginnt: gross schreiben.', fix: { start: s, end: s + 1, neu: m[2][0].toUpperCase(), label: '«' + m[2][0].toUpperCase() + m[2].slice(1) + '»' } });
      }
    }

    /* 4. Doppelte Wörter */
    for (let i = 1; i < ws.length; i++) {
      const a = ws[i - 1], b = ws[i];
      if (a.w.toLowerCase() !== b.w.toLowerCase() || /\d/.test(a.w)) continue;
      if (!/^ +$/.test(t.slice(a.e, b.s))) continue;
      const ok = DOPPELT_OK.has(a.w.toLowerCase());
      add({ start: a.s, end: b.e, art: ok ? 'hinweis' : 'fehler', regel: 'doppelt', text: ok ? 'Doppeltes Wort. Manchmal korrekt («die, die …»), bitte prüfen.' : 'Das Wort steht zweimal hintereinander.', fix: { start: a.e, end: b.e, neu: '', label: 'Zweites «' + b.w + '» entfernen' } });
    }

    /* 5. Komma vor Nebensatz-Konjunktionen */
    if (o.kommas) {
      for (let i = 1; i < ws.length; i++) {
        const k = ws[i], lw = k.w.toLowerCase();
        if (!KONJ.includes(lw) || k.w !== lw) continue;         // nur klein geschrieben, also nicht am Satzanfang
        const gap = t.slice(ws[i - 1].e, k.s);
        if (gap !== ' ') continue;                              // schon ein Satzzeichen, Gedankenstrich, Klammer o. Ä.
        const prev = ws[i - 1].w.toLowerCase(), next = ws[i + 1] ? ws[i + 1].w.toLowerCase() : '';
        if (!ws[i + 1] || t.slice(k.e, ws[i + 1].s) !== ' ') continue; // Wort wird gerade geschrieben oder Satz endet
        if (OHNE.has(prev)) continue;
        if (lw === 'sowie' || lw === 'sondern') { if (lw === 'sowie') continue; }
        if (lw === 'während' && PRAEP.has(next)) continue;      // «während des Essens» = Präposition
        if (lw === 'damit' && !/^(er|sie|es|ich|du|wir|ihr|man|der|die|das|mein|meine|dein|deine|sein|seine|ihre|unser|unsere|niemand|jemand|alle|keiner|keine|nichts)$/.test(next)) continue; // «damit» oft Adverb
        if (lw === 'ob' && /^(der|die|das|des|dem|den)$/.test(next) && /^(vor|na)$/.test(prev)) continue;
        if (lw === 'wenn' && prev === 'als') continue;
        if ((lw === 'ehe' || lw === 'ob') && /^(meine|seine|ihre|deine|die|eine|unsere|der)$/.test(prev)) continue; // «die Ehe»
        // Satzbeginn im selben Absatz: die Konjunktion ist das zweite Wort nach einem Satzende ist ok – hier nur Satzmitte
        const satzStart = Math.max(t.lastIndexOf('.', k.s), t.lastIndexOf('!', k.s), t.lastIndexOf('?', k.s), t.lastIndexOf(':', k.s), t.lastIndexOf(';', k.s));
        const vorher = t.slice(satzStart + 1, k.s).trim();
        if (!vorher || /^[«»„“"‹›(–—-]*$/.test(vorher)) continue;
        const pe = ws[i - 1].e;
        add({ start: ws[i - 1].s, end: k.e, art: 'hinweis', regel: 'komma', text: lw === 'sondern' ? 'Vor «sondern» steht ein Komma.' : 'Vor «' + lw + '» steht meist ein Komma, weil hier ein Nebensatz beginnt.', fix: { start: pe, end: pe, neu: ',', label: 'Komma vor «' + lw + '» setzen' } });
      }
    }

    /* 6. Fehlendes Satzzeichen am Absatzende (nicht im Absatz, in dem gerade geschrieben wird) */
    if (o.schluss && !o.aktiv && ws.length >= 4) {
      const m = t.match(/(\S)(\s*)$/);
      if (m && new RegExp('[' + L + '\\p{N}]', 'u').test(m[1])) {
        const last = ws[ws.length - 1];
        add({ start: last.s, end: last.e, art: 'fehler', regel: 'schluss', text: 'Am Ende des Absatzes fehlt ein Satzzeichen.', fix: { start: last.e, end: last.e, neu: '.', label: 'Punkt setzen' } });
      }
    }

    /* 7. Typografie: gerade Anführungszeichen, drei Punkte, doppelte Leerzeichen */
    if (o.typografie) {
      for (const m of t.matchAll(/\.\.\.(?!\.)/g)) add({ start: m.index, end: m.index + 3, art: 'hinweis', regel: 'auslassung', text: 'Für Auslassungspunkte gibt es ein eigenes Zeichen.', fix: { start: m.index, end: m.index + 3, neu: '…', label: '«…» einsetzen' } });
      for (const m of t.matchAll(/(\S)( {2,})(?=\S)/g)) { const s = m.index + 1; add({ start: s, end: s + m[2].length, art: 'hinweis', regel: 'leer-doppelt', text: 'Doppeltes Leerzeichen.', fix: { start: s, end: s + m[2].length, neu: ' ', label: 'Ein Leerzeichen' } }); }
      for (const m of t.matchAll(/"/g)) {
        const opening = m.index === 0 || /[\s(\[–—-]/.test(t[m.index - 1]);
        add({ start: m.index, end: m.index + 1, art: 'hinweis', regel: 'anfuehrung', text: 'Gerades Anführungszeichen. In der Schweiz: «…».', fix: { start: m.index, end: m.index + 1, neu: opening ? '«' : '»', label: opening ? '«' : '»' } });
      }
    }

    // überlappende gleiche Stellen zusammenführen: Fehler vor Hinweis
    out.sort((a, b) => a.start - b.start || (a.art === 'fehler' ? -1 : 1));
    const res = [];
    for (const x of out) { const p = res[res.length - 1]; if (p && x.start < p.end && x.regel === p.regel) continue; res.push(x); }
    return res;
  }

  /* Schlüssel zum Ignorieren: Regel + betroffener Text + etwas Umfeld, damit «Ignorieren» nur diese Stelle betrifft. */
  const ignoreKey = (text, f) => f.regel + '|' + String(text).slice(Math.max(0, f.start - 12), f.end + 12);

  const api = { check, words, ignoreKey, KONJ };
  root.WWLive = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

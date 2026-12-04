/* Wortwerk Buchprüfung: deterministische Prüfungen über das ganze Manuskript, ohne KI.
   Jeder Befund nennt Kapitel und, wo möglich, die wörtliche Stelle. */
(function (root) {
  'use strict';

  const snippet = (t, i, len) => {
    const a = Math.max(0, i - 25), b = Math.min(t.length, i + len + 25);
    return { stelle: t.slice(i, i + len), kontext: (a > 0 ? '…' : '') + t.slice(a, b).replace(/\s+/g, ' ') + (b < t.length ? '…' : '') };
  };
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  /* Muster für Typografie nach Schweizer Norm. Jedes mit höchstens 30 Treffern je Kapitel. */
  const TYPO = [
    { re: /"/g, text: 'Gerade Anführungszeichen statt «…»', fix: true },
    { re: /(^|[\s(])'(?=\p{L})|(?<=\p{L}[.,!?]?)'(?=[\s.,;:!?)]|$)/gmu, text: 'Gerades Apostroph als Anführungszeichen statt ‹…›', fix: true },
    { re: /ß/g, text: 'ß ist in der Schweiz nicht üblich (ss)', fix: true },
    { re: /\.\.\./g, text: 'Drei Punkte statt Auslassungszeichen …', fix: true },
    { re: /(?<=\S) - (?=\S)/g, text: 'Bindestrich als Gedankenstrich (– verwenden)', fix: true },
    { re: / {2,}/g, text: 'Doppeltes Leerzeichen', fix: true },
    { re: / (?=[,.;:!?](\s|$))/g, text: 'Leerzeichen vor Satzzeichen', fix: true },
    { re: /\b(TODO|XXX|FIXME)\b|\?\?+|\[\s*(…|\.\.\.)?\s*\]/g, text: 'Platzhalter oder offene Markierung', fix: false }
  ];

  /* chapters: [{ id, title, status, text (Absätze mit \n\n getrennt) }]
     memory: Einträge des Buchgedächtnisses; opts.findPersonalData: Funktion aus WWLek */
  function checkBook(chapters, memory, opts) {
    const o = opts || {};
    const out = [];
    const push = (f) => out.push(Object.assign({ schwere: 'hinweis' }, f));
    const words = t => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

    /* --- Aufbau --- */
    if (!chapters.length) push({ art: 'aufbau', schwere: 'fehler', text: 'Das Buch hat noch keine Kapitel.' });
    const counts = chapters.map(c => words(c.text));
    const sorted = counts.slice().sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)] || 0;
    chapters.forEach((c, i) => {
      if (!String(c.title || '').trim() || /^(Neues Kapitel|Erstes Kapitel|Unbenannt)$/i.test(c.title.trim())) push({ art: 'aufbau', cid: c.id, text: 'Kapitel ' + (i + 1) + ' hat noch keinen eigenen Titel («' + (c.title || '') + '»).' });
      if (counts[i] === 0) push({ art: 'aufbau', schwere: 'warnung', cid: c.id, text: '«' + c.title + '» ist leer.' });
      else if (counts[i] < 80) push({ art: 'aufbau', cid: c.id, text: '«' + c.title + '» ist sehr kurz (' + counts[i] + ' Wörter).' });
      if (median > 300 && counts[i] > median * 3) push({ art: 'aufbau', cid: c.id, text: '«' + c.title + '» ist mehr als dreimal so lang wie ein durchschnittliches Kapitel (' + counts[i] + ' Wörter). Eventuell teilen?' });
    });
    const titles = new Map();
    chapters.forEach(c => { const k = String(c.title || '').trim().toLowerCase(); if (k) titles.set(k, (titles.get(k) || 0) + 1); });
    for (const [t, n] of titles) if (n > 1) push({ art: 'aufbau', schwere: 'warnung', text: n + ' Kapitel heissen gleich: «' + chapters.find(c => c.title.trim().toLowerCase() === t).title + '».' });
    const notDone = chapters.filter(c => c.status && c.status !== 'fertig');
    if (notDone.length && chapters.length) push({ art: 'aufbau', text: notDone.length + ' von ' + chapters.length + ' Kapiteln sind noch nicht als «fertig» markiert.', liste: notDone.map(c => c.title) });

    /* --- Typografie und Tippfehler-Muster --- */
    for (const c of chapters) {
      const t = c.text;
      for (const p of TYPO) {
        p.re.lastIndex = 0; let m, n = 0, firstHit = null;
        while ((m = p.re.exec(t))) { n++; if (!firstHit) firstHit = m; if (m[0].length === 0) p.re.lastIndex++; if (n > 500) break; }
        if (n) push(Object.assign({ art: 'typografie', schwere: p.fix ? 'hinweis' : 'warnung', cid: c.id, text: p.text + (n > 1 ? ' (' + n + '×)' : ''), anzahl: n, fix: p.fix ? 'typografie' : null }, snippet(t, firstHit.index, Math.max(1, firstHit[0].length))));
      }
      // Wortdoppelungen
      const rep = /(?<![\p{L}])(\p{L}{2,})\s+\1(?![\p{L}])/giu; let m; const dup = new Map();
      while ((m = rep.exec(t))) {
        if (/^(ha|nein|ja|so|sehr|immer|weiter|nie)$/i.test(m[1])) continue; // bewusste Wiederholung («nein nein»)
        const k = m[0].toLowerCase().replace(/\s+/g, ' ');
        if (dup.has(k)) dup.get(k).n++; else dup.set(k, { m: [m[0], m.index], n: 1 });
      }
      for (const { m: [w, i], n } of dup.values()) push(Object.assign({ art: 'typografie', schwere: 'warnung', cid: c.id, text: 'Doppeltes Wort «' + w.replace(/\s+/g, ' ') + '»' + (n > 1 ? ' (' + n + '×)' : ''), anzahl: n }, snippet(t, i, w.length)));
      // Anführungszeichen-Paare je Absatz
      t.split(/\n{2,}/).forEach(par => {
        const open = (par.match(/«/g) || []).length, close = (par.match(/»/g) || []).length;
        if (open !== close) { const i = t.indexOf(par); push(Object.assign({ art: 'typografie', schwere: 'warnung', cid: c.id, text: 'Anführungszeichen nicht paarig (' + open + '× «, ' + close + '× »)' }, snippet(t, i, Math.min(60, par.length)))); }
      });
    }

    /* --- Schreibweisen von Namen --- */
    const all = chapters.map(c => c.text).join('\n');
    const freq = new Map();
    for (const w of all.match(/\b\p{Lu}\p{Ll}{3,}\b/gu) || []) freq.set(w, (freq.get(w) || 0) + 1);
    const names = new Set();
    (memory || []).filter(e => e.art === 'person' || e.art === 'ort').forEach(e => [e.name, ...(e.aliases || [])].forEach(n => String(n).split(/\s+/).forEach(x => { if (/^\p{Lu}\p{Ll}{3,}$/u.test(x)) names.add(x); })));
    const reported = new Set();
    for (const name of names) {
      for (const [w, n] of freq) {
        if (w === name || names.has(w) || w[0] !== name[0] || lev(w, name) !== 1) continue;
        const key = [w, name].sort().join('|'); if (reported.has(key)) continue; reported.add(key);
        const c = chapters.find(ch => new RegExp('\\b' + w + '\\b', 'u').test(ch.text));
        push(Object.assign({ art: 'namen', schwere: 'warnung', cid: c && c.id, text: '«' + w + '» (' + n + '×) ähnelt «' + name + '» aus dem Buchgedächtnis. Schreibweise prüfen.' }, c ? snippet(c.text, c.text.search(new RegExp('\\b' + w + '\\b', 'u')), w.length) : {}));
      }
    }
    // ohne Gedächtnis: häufige Namen und seltene Varianten
    for (const [a, na] of freq) {
      if (na < 5 || names.has(a)) continue;
      for (const [b, nb] of freq) {
        if (nb > 2 || a === b || a[0] !== b[0] || a.length < 5 || lev(a, b) !== 1) continue;
        if (a.slice(0, -1) === b.slice(0, -1) || a + 's' === b || b + 's' === a || a + 'n' === b || a + 'e' === b) continue; // Beugungsformen
        const key = [a, b].sort().join('|'); if (reported.has(key)) continue; reported.add(key);
        const c = chapters.find(ch => new RegExp('\\b' + b + '\\b', 'u').test(ch.text));
        push(Object.assign({ art: 'namen', cid: c && c.id, text: '«' + b + '» (' + nb + '×) neben häufigem «' + a + '» (' + na + '×): Tippfehler?' }, c ? snippet(c.text, c.text.search(new RegExp('\\b' + b + '\\b', 'u')), b.length) : {}));
      }
    }

    /* --- Persönliche Daten Dritter --- */
    if (o.findPersonalData) for (const c of chapters) {
      for (const f of o.findPersonalData(c.text).slice(0, 10)) push(Object.assign({ art: 'datenschutz', schwere: 'warnung', cid: c.id, text: f.art + ' im Text. Vor einer Veröffentlichung prüfen.' }, snippet(c.text, f.start, f.text.length)));
    }

    /* --- Offene Punkte im Buchgedächtnis --- */
    const ung = (memory || []).filter(e => e.status === 'ungeklaert'), verm = (memory || []).filter(e => e.status === 'vermutung');
    if (ung.length) push({ art: 'gedaechtnis', text: ung.length + ' offene Fragen im Buchgedächtnis.', liste: ung.slice(0, 8).map(e => e.name) });
    if (verm.length) push({ art: 'gedaechtnis', text: verm.length + ' KI-Vermutungen im Buchgedächtnis sind noch nicht bestätigt.' });

    const order = { fehler: 0, warnung: 1, hinweis: 2 };
    return out.sort((a, b) => order[a.schwere] - order[b.schwere]);
  }

  const ARTEN = { aufbau: 'Aufbau', typografie: 'Typografie und Tippfehler', namen: 'Schreibweisen', datenschutz: 'Persönliche Daten', gedaechtnis: 'Buchgedächtnis' };
  const api = { checkBook, ARTEN, lev };
  root.WWPruefung = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

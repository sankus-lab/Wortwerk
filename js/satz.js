/* Wortwerk Buchsatz: Seitengeometrie, Absatzumbruch nach Knuth-Plass mit Silbentrennung,
   Seitenumbruch mit Schusterjungen- und Hurenkinderregel, Titelei, Inhaltsverzeichnis.
   Reine Funktionen: Messung (Glyphenbreiten) und Trennung werden von aussen hineingegeben,
   damit Vorschau, PDF und Tests exakt dieselben Werte verwenden. Alle Masse in Punkt (pt). */
(function (root) {
  'use strict';

  const MM = 72 / 25.4;
  const INF = 10000;

  /* Formate: Breite × Höhe in mm, dazu Ränder (innen, aussen, oben, unten) und Grundschrift. */
  const FORMATE = {
    '120x190': { name: '12 × 19 cm (Taschenbuch)', w: 120, h: 190, innen: 17, aussen: 14, oben: 15, unten: 20, size: 10, lead: 13.4 },
    '125x205': { name: '12,5 × 20,5 cm (Roman, Paperback)', w: 125, h: 205, innen: 18, aussen: 15, oben: 16, unten: 21, size: 10.5, lead: 14 },
    '135x215': { name: '13,5 × 21,5 cm (Roman, Hardcover)', w: 135, h: 215, innen: 19, aussen: 16, oben: 17, unten: 22, size: 10.5, lead: 14.2 },
    '148x210': { name: '14,8 × 21 cm (A5)', w: 148, h: 210, innen: 20, aussen: 17, oben: 17, unten: 22, size: 11, lead: 14.8 },
    '152x229': { name: '15,24 × 22,86 cm (6 × 9 Zoll)', w: 152.4, h: 228.6, innen: 21, aussen: 17, oben: 18, unten: 23, size: 11, lead: 15 }
  };
  const SCHRIFTEN = { literata: 'Literata', garamond: 'EB Garamond' };

  function defaults(formatId) {
    const f = FORMATE[formatId] || FORMATE['125x205'];
    return { format: formatId in FORMATE ? formatId : '125x205', schrift: 'literata', size: f.size, lead: f.lead,
      innen: f.innen, aussen: f.aussen, oben: f.oben, unten: f.unten,
      blocksatz: true, trennung: true, einzug: 1, kapitelRechts: true, kapitelNummer: true, kapitelAbstand: 0.25,
      kolumnentitel: true, seitenzahl: 'unten-mitte', szene: '* * *',
      schmutztitel: true, titelseite: true, impressum: true, inhalt: true, widmung: '',
      impressumText: '', isbn: '', jahr: new Date().getFullYear() };
  }

  /* ---------- Sanitisiertes Editor-HTML in Blöcke mit Auszeichnungsläufen ---------- */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '­' };
  function decode(s) {
    return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m));
  }
  function htmlToBlocks(html) {
    const blocks = [];
    let cur = null, it = 0, bo = 0, quote = 0;
    const open = type => { cur = { type, runs: [] }; };
    const close = () => {
      if (!cur) return;
      cur.runs = cur.runs.filter(r => r.t);
      const txt = cur.runs.map(r => r.t).join('').replace(/\s+/g, ' ').trim();
      if (txt || cur.type === 'scene') blocks.push(cur);
      cur = null;
    };
    const push = t => {
      if (!cur) open(quote ? 'quote' : 'p');
      const st = (bo ? 'b' : '') + (it ? 'i' : '') || 'r';
      const last = cur.runs[cur.runs.length - 1];
      if (last && last.s === st) last.t += t; else cur.runs.push({ t, s: st });
    };
    const re = /<\/?([a-z0-9]+)[^>]*>|([^<]+)/gi;
    let m;
    while ((m = re.exec(String(html || '')))) {
      if (m[2] != null) { const t = decode(m[2]).replace(/[\r\n\t]+/g, ' '); if (t.trim() || cur) push(t); continue; }
      const tag = m[1].toLowerCase(), end = m[0][1] === '/';
      if (tag === 'p' || tag === 'div') { close(); if (!end) open(quote ? 'quote' : 'p'); }
      else if (tag === 'h1' || tag === 'h2') { close(); if (!end) open('h2'); }
      else if (/^h[3-6]$/.test(tag)) { close(); if (!end) open('h3'); }
      else if (tag === 'blockquote') { close(); quote += end ? -1 : 1; if (quote < 0) quote = 0; }
      else if (tag === 'hr') { close(); blocks.push({ type: 'scene', runs: [] }); }
      else if (tag === 'em' || tag === 'i') it += end ? -1 : 1;
      else if (tag === 'strong' || tag === 'b') bo += end ? -1 : 1;
      else if (tag === 'br') push(' ');
      it = Math.max(0, it); bo = Math.max(0, bo);
    }
    close();
    blocks.forEach(b => { if (b.runs.length) { b.runs[0].t = b.runs[0].t.replace(/^\s+/, ''); const l = b.runs[b.runs.length - 1]; l.t = l.t.replace(/\s+$/, ''); } });
    return blocks;
  }

  /* ---------- Absatz in Kästen, Leim und Strafpunkte ---------- */
  const DASH = /^[–—]$/;
  function words(runs) {
    // Wörter = Folgen von Segmenten (Text + Stil) zwischen Leerräumen
    const out = []; let w = null;
    for (const r of runs) {
      for (const part of r.t.split(/([ \t\n ]+)/)) {
        if (!part) continue;
        if (/^[ \t\n ]+$/.test(part)) { if (w) { out.push(w); w = null; } continue; }
        if (!w) w = [];
        const last = w[w.length - 1];
        if (last && last.s === r.s) last.t += part; else w.push({ t: part, s: r.s });
      }
    }
    if (w) out.push(w);
    return out;
  }

  /* Trennstellen eines Wortes (Positionen im zusammengesetzten Text). */
  function breakPoints(text, hyph) {
    const pts = new Set();
    for (let i = 0; i < text.length; i++) if (text[i] === '­') pts.add(i); // vom Autor gesetzte weiche Trennung
    if (!hyph) return pts;
    const re = /[\p{L}]+/gu; let m;
    while ((m = re.exec(text))) {
      const core = m[0];
      if (core.length < 6) continue;
      if (core === core.toUpperCase()) continue; // Abkürzungen
      const h = hyph(core).split('­');
      let pos = m.index;
      for (let k = 0; k < h.length - 1; k++) {
        pos += h[k].length;
        const left = pos - m.index, right = core.length - left;
        if (left >= 2 && right >= 3) pts.add(pos);
      }
    }
    return pts;
  }

  /* opts: { width, measure(text, style)->pt, space, hyph, indent, ragged } */
  function paragraphItems(runs, o) {
    const items = [];
    const sp = o.space, ws = words(runs);
    if (o.indent) items.push({ type: 'box', w: o.indent, segs: [] });
    ws.forEach((word, wi) => {
      if (wi > 0) {
        const isDash = DASH.test(word.map(s => s.t).join(''));
        if (isDash) items.push({ type: 'penalty', w: 0, p: INF, f: false });
        if (o.ragged) {
          items.push({ type: 'glue', w: 0, y: 3 * sp * 2, z: 0 });
          items.push({ type: 'penalty', w: 0, p: 0, f: false });
          items.push({ type: 'glue', w: sp, y: -3 * sp * 2, z: 0 });
        } else items.push({ type: 'glue', w: sp, y: sp * 0.6, z: sp * 0.3 });
      }
      const text = word.map(s => s.t).join('');
      const pts = breakPoints(text, o.hyph);
      // explizite Bindestriche: Umbruch danach erlaubt (ohne zusätzlichen Strich)
      const hard = new Set();
      for (let i = 1; i < text.length - 2; i++) if (text[i] === '-' && /\p{L}/u.test(text[i - 1]) && /\p{L}/u.test(text[i + 1])) hard.add(i + 1);
      const cuts = [...new Set([...pts, ...hard])].sort((a, b) => a - b);
      let pos = 0, si = 0, off = 0;
      const take = n => { // n Zeichen ab aktueller Position als Segmente
        const segs = []; let need = n;
        while (need > 0 && si < word.length) {
          const s = word[si], avail = s.t.length - off, k = Math.min(avail, need);
          const t = s.t.slice(off, off + k).replace(/­/g, '');
          if (t) segs.push({ t, s: s.s });
          off += k; need -= k;
          if (off >= s.t.length) { si++; off = 0; }
        }
        return segs;
      };
      for (const c of cuts.concat(text.length)) {
        if (c <= pos) continue;
        const segs = take(c - pos);
        const w = segs.reduce((a, s) => a + o.measure(s.t, s.s), 0);
        items.push({ type: 'box', w, segs });
        pos = c;
        if (c < text.length) {
          const lastStyle = segs.length ? segs[segs.length - 1].s : 'r';
          if (hard.has(c)) items.push({ type: 'penalty', w: 0, p: 50, f: true });
          else items.push({ type: 'penalty', w: o.measure('-', lastStyle), p: 50, f: true, hy: lastStyle });
        }
      }
    });
    items.push({ type: 'penalty', w: 0, p: INF, f: false });
    items.push({ type: 'glue', w: 0, y: INF, z: 0 });
    items.push({ type: 'penalty', w: 0, p: -INF, f: true });
    return items;
  }

  /* Knuth-Plass: optimale Umbruchstellen für den ganzen Absatz. */
  function knuthPlass(items, width, tol) {
    const n = items.length;
    const sw = new Float64Array(n + 1), sy = new Float64Array(n + 1), sz = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const it = items[i];
      sw[i + 1] = sw[i] + (it.type === 'penalty' ? 0 : it.w);
      sy[i + 1] = sy[i] + (it.type === 'glue' ? it.y : 0);
      sz[i + 1] = sz[i] + (it.type === 'glue' ? it.z : 0);
    }
    // Summen nach einem Umbruch: Leim und Strafpunkte bis zum nächsten Kasten fallen weg
    const after = b => { let i = b + 1; while (i < n && items[i].type !== 'box' && !(items[i].type === 'penalty' && items[i].p === -INF)) i++; return i; };
    let active = [{ pos: 0, start: 0, line: 0, fit: 1, dem: 0, prev: null }];
    for (let b = 0; b < n; b++) {
      const it = items[b];
      const legal = (it.type === 'penalty' && it.p < INF) || (it.type === 'glue' && b > 0 && items[b - 1].type === 'box');
      if (!legal) continue;
      const best = [null, null, null, null];
      const keep = [];
      for (const a of active) {
        const s = a.start;
        let L = sw[b] - sw[s] + (it.type === 'penalty' ? it.w : 0);
        let r;
        if (L < width) { const Y = sy[b] - sy[s]; r = Y > 0 ? (Y >= INF ? 0 : (width - L) / Y) : INF; }
        else if (L > width) { const Z = sz[b] - sz[s]; r = Z > 0 ? (width - L) / Z : -INF; }
        else r = 0;
        const forced = it.type === 'penalty' && it.p === -INF;
        if (r < -1 || forced) { /* deaktivieren */ } else keep.push(a);
        if (r >= -1 && r <= tol) {
          const bad = 100 * Math.pow(Math.abs(r), 3);
          let d;
          const p = it.type === 'penalty' ? it.p : 0;
          if (p >= 0) d = Math.pow(1 + bad + p, 2);
          else if (p > -INF) d = Math.pow(1 + bad, 2) - p * p;
          else d = Math.pow(1 + bad, 2);
          if (it.type === 'penalty' && it.f && items[a.pos] && items[a.pos].type === 'penalty' && items[a.pos].f && a.pos > 0) d += 3000;
          const fit = r < -0.5 ? 0 : r <= 0.5 ? 1 : r <= 1 ? 2 : 3;
          if (Math.abs(fit - a.fit) > 1) d += 3000;
          d += a.dem;
          if (!best[fit] || d < best[fit].dem) best[fit] = { pos: b, start: after(b), line: a.line + 1, fit, dem: d, prev: a, r };
        }
      }
      active = keep;
      for (const c of best) if (c) active.push(c);
      if (!active.length) return null;
    }
    const last = active.filter(a => a.pos === n - 1).sort((x, y) => x.dem - y.dem)[0];
    if (!last) return null;
    const breaks = [];
    for (let a = last; a && a.prev; a = a.prev) breaks.unshift({ pos: a.pos, start: a.prev.start, r: a.r });
    return breaks;
  }

  /* Notlösung, falls kein Umbruch innerhalb der Toleranz existiert: gierig, überlange Zeilen erlaubt. */
  function greedy(items, width) {
    const breaks = []; let start = 0, L = 0, Y = 0, Z = 0, lastBreak = -1, lastSums = null;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const legal = (it.type === 'penalty' && it.p < INF) || (it.type === 'glue' && i > 0 && items[i - 1].type === 'box');
      if (legal) {
        const w = L + (it.type === 'penalty' ? it.w : 0);
        if (w > width && lastBreak >= 0) {
          const s = lastSums; const r = s.L < width ? (s.Y > 0 ? Math.min((width - s.L) / s.Y, 10) : 0) : (s.Z > 0 ? Math.max((width - s.L) / s.Z, -1) : 0);
          breaks.push({ pos: lastBreak, start, r, over: s.L - width > 0.5 });
          start = lastBreak + 1; while (start < items.length && items[start].type !== 'box') start++;
          i = start - 1; L = Y = Z = 0; lastBreak = -1; continue;
        }
        lastBreak = i; lastSums = { L: w, Y, Z };
        if (it.type === 'penalty' && it.p === -INF) { breaks.push({ pos: i, start, r: 0 }); break; }
      }
      if (it.type === 'box') L += it.w;
      if (it.type === 'glue') { L += it.w; Y += it.y; Z += it.z; }
    }
    return breaks;
  }

  /* Zeilen mit absoluten x-Positionen der Textstücke. */
  function setLines(items, breaks, width, x0, align, ragged) {
    return breaks.map((b, li) => {
      const last = li === breaks.length - 1;
      const parts = []; let x = 0, cur = null, natural = 0;
      let r = b.r || 0; if ((last && r > 0) || ragged) r = 0;
      for (let i = b.start; i < b.pos; i++) {
        const it = items[i];
        if (it.type === 'glue') { if (it.y >= INF) continue; x += it.w + (r > 0 ? r * it.y : r * it.z); cur = null; continue; }
        if (it.type === 'penalty') continue;
        for (const s of it.segs) {
          if (cur && cur.s === s.s) cur.t += s.t; else { cur = { x, t: s.t, s: s.s }; parts.push(cur); }
        }
        x += it.w;
      }
      const end = items[b.pos];
      if (end && end.type === 'penalty' && end.hy) { if (cur && cur.s === end.hy) cur.t += '-'; else parts.push({ x, t: '-', s: end.hy }); x += end.w; }
      natural = x;
      let shift = 0;
      if (align === 'center') shift = (width - natural) / 2;
      parts.forEach(p => { p.x += x0 + shift; });
      return { parts, r, over: !!b.over || natural - width > 0.5, loose: !last && r > 1 };
    });
  }

  /* Absatz setzen: mehrere Durchgänge wie in TeX. */
  function setParagraph(runs, o) {
    const width = o.width;
    let items = paragraphItems(runs, Object.assign({}, o, { hyph: null }));
    let br = o.ragged ? null : knuthPlass(items, width, 1);
    if (!br) { items = paragraphItems(runs, o); br = knuthPlass(items, width, o.ragged ? 10 : 2.5); }
    let emergency = false;
    if (!br) { br = knuthPlass(items, width, 10); emergency = true; }
    if (!br) { br = greedy(items, width); emergency = true; }
    const lines = setLines(items, br, width, o.x || 0, o.align, o.ragged);
    return { lines, emergency };
  }

  /* ---------- Buch setzen ---------- */
  /* book: { title, subtitle, author, chapters: [{ title, blocks }] }
     env: { measure(text, style, size) -> pt, hyph(word) -> mit ­, hasGlyph(ch) } */
  function layoutBook(book, settings, env) {
    const s = Object.assign(defaults(settings && settings.format), settings || {});
    const f = FORMATE[s.format];
    const W = f.w * MM, H = f.h * MM;
    const inner = s.innen * MM, outer = s.aussen * MM, top = s.oben * MM, bottom = s.unten * MM;
    const size = +s.size, lead = +s.lead;
    const textW = W - inner - outer;
    const firstBase = top + size;
    const nLines = Math.max(8, Math.floor((H - bottom - firstBase) / lead) + 1);
    const m = (t, st, sz) => env.measure(t, st, sz || size);
    const hyph = s.trennung && env.hyph ? env.hyph : null;
    const report = { notlinien: 0, ueberlang: 0, locker: 0, schusterjungen: 0, hurenkinder: 0, kurzseiten: 0, fehlendeZeichen: new Set() };
    const pages = [];
    const geo = { W, H, inner, outer, top, bottom, textW, firstBase, lead, size, nLines };

    const newPage = kind => { const p = { kind, lines: [], items: [], no: pages.length + 1 }; pages.push(p); return p; };
    const xLeft = p => (p.no % 2 === 1 ? inner : outer);
    const baseY = i => firstBase + i * lead;
    const centerText = (p, text, style, sz, y) => { const w = m(text, style, sz); p.items.push({ x: xLeft(p) + (textW - w) / 2, y, t: text, s: style, size: sz }); };
    const checkGlyphs = text => { if (env.hasGlyph) for (const ch of text) if (!/\s/.test(ch) && !env.hasGlyph(ch, 'r')) report.fehlendeZeichen.add(ch); };

    const setPara = (runs, opts) => {
      runs.forEach(r => checkGlyphs(r.t));
      const sz = opts.size || size;
      const res = setParagraph(runs, { width: opts.width, measure: (t, st) => m(t, st, sz), space: m(' ', 'r', sz), hyph, indent: opts.indent || 0, ragged: !s.blocksatz || opts.ragged, align: opts.align, x: opts.x || 0 });
      if (res.emergency) report.notlinien++;
      res.lines.forEach(l => { if (l.over) report.ueberlang++; if (l.loose) report.locker++; l.size = sz; });
      return res.lines;
    };

    /* --- Titelei --- */
    const front = [];
    if (s.schmutztitel) { const p = newPage('schmutztitel'); centerText(p, book.title || '', 'r', size * 1.3, baseY(Math.round(nLines * 0.3))); front.push(p); newPage('leer'); }
    if (s.titelseite) {
      if (pages.length % 2 === 1) newPage('leer');
      const p = newPage('titel');
      let li = Math.round(nLines * 0.18);
      if (book.author) { centerText(p, book.author, 'r', size * 1.1, baseY(li)); li += 3; }
      const tl = setPara([{ t: book.title || 'Ohne Titel', s: 'b' }], { width: textW, size: size * 2, align: 'center', ragged: true });
      tl.forEach(l => { l.parts.forEach(pt => p.items.push({ x: xLeft(p) + pt.x, y: baseY(li), t: pt.t, s: pt.s, size: size * 2 })); li += 2; });
      if (book.subtitle) { li += 1; setPara([{ t: book.subtitle, s: 'i' }], { width: textW, size: size * 1.15, align: 'center', ragged: true }).forEach(l => { l.parts.forEach(pt => p.items.push({ x: xLeft(p) + pt.x, y: baseY(li), t: pt.t, s: pt.s, size: size * 1.15 })); li += 1; }); }
      if (s.impressum) {
        const q = newPage('impressum');
        const txt = [('© ' + (s.jahr || '') + ' ' + (book.author || '')).trim(), 'Alle Rechte vorbehalten.', s.isbn ? 'ISBN ' + s.isbn : '', ...(String(s.impressumText || '').split('\n'))].filter(x => x && x.trim());
        let k = nLines - txt.length * 1;
        txt.forEach(t => { setPara([{ t, s: 'r' }], { width: textW, size: size * 0.8, ragged: true }).forEach(l => { l.parts.forEach(pt => q.items.push({ x: xLeft(q) + pt.x, y: baseY(Math.min(k, nLines - 1)), t: pt.t, s: pt.s, size: size * 0.8 })); k++; }); });
      }
    }
    if (s.widmung && s.widmung.trim()) {
      if (pages.length % 2 === 1) newPage('leer');
      const p = newPage('widmung'); let li = Math.round(nLines * 0.3);
      setPara([{ t: s.widmung.trim(), s: 'i' }], { width: textW * 0.8, align: 'center', ragged: true }).forEach(l => { l.parts.forEach(pt => p.items.push({ x: xLeft(p) + textW * 0.1 + pt.x, y: baseY(li), t: pt.t, s: pt.s, size })); li++; });
    }
    let tocPages = [];
    const chapters = (book.chapters || []).filter(c => c.blocks && (c.blocks.length || c.title));
    if (s.inhalt && chapters.length > 1) {
      if (pages.length % 2 === 1) newPage('leer');
      const per = nLines - 4;
      const count = Math.max(1, Math.ceil((chapters.length + 0) / per));
      for (let i = 0; i < count; i++) tocPages.push(newPage('inhalt'));
    }

    /* --- Kapitel --- */
    const toc = [];
    let chapterNo = 0, paraCounter = 0;
    for (const ch of chapters) {
      chapterNo++;
      if (s.kapitelRechts && pages.length % 2 === 1) newPage('leer');
      let page = newPage('kapitelstart');
      page.chapter = ch.title; page.chapterStart = true;
      toc.push({ title: ch.title, page: page.no, no: chapterNo });
      let line = Math.max(2, Math.round(nLines * s.kapitelAbstand));
      if (s.kapitelNummer) { centerText(page, 'Kapitel ' + chapterNo, 'r', size * 0.85, baseY(line - 2)); }
      const tsz = size * 1.6;
      const tl = setPara([{ t: ch.title || '', s: 'r' }], { width: textW * 0.85, size: tsz, align: 'center', ragged: true });
      const tStep = Math.ceil((tsz * 1.25) / lead);
      tl.forEach(l => { l.parts.forEach(pt => page.items.push({ x: xLeft(page) + textW * 0.075 + pt.x, y: baseY(line), t: pt.t, s: pt.s, size: tsz })); line += tStep; });
      line += 1;

      // Zeilen aller Blöcke vorbereiten
      const flow = [];
      let noIndent = true;
      ch.blocks.forEach((b, bi) => {
        if (b.type === 'scene') {
          const sym = s.szene === 'leer' ? '' : (s.szene || '* * *');
          flow.push({ kind: 'scene', sym });
          noIndent = true; return;
        }
        if (b.type === 'h2' || b.type === 'h3') {
          const ls = setPara(b.runs.map(r => ({ t: r.t, s: 'b' })), { width: textW, ragged: true, align: b.type === 'h2' ? 'center' : null });
          flow.push({ kind: 'head', lines: ls, space: bi > 0 });
          noIndent = true; return;
        }
        const isQ = b.type === 'quote';
        const qIn = isQ ? size * 1.5 : 0;
        const ls = setPara(b.runs, { width: textW - 2 * qIn, x: qIn, indent: (noIndent || isQ) ? 0 : size * s.einzug });
        const pid = ++paraCounter; ls.forEach((l, i) => { l.pid = pid; l.pi = i; l.pn = ls.length; });
        flow.push({ kind: isQ ? 'quote' : 'para', lines: ls });
        noIndent = isQ;
      });

      const put = l => { page.lines.push({ idx: line, parts: l.parts, size: l.size || size, pid: l.pid, pi: l.pi, pn: l.pn }); line++; };
      const remaining = () => nLines - line;
      const next = () => { page = newPage('text'); page.chapter = ch.title; line = 0; };
      for (let fi = 0; fi < flow.length; fi++) {
        const el = flow[fi];
        if (el.kind === 'scene') {
          if (remaining() < 3) { next(); }
          if (el.sym || (line > 0 && remaining() > 0)) { if (el.sym) page.lines.push({ idx: line, parts: [{ x: (textW - m(el.sym, 'r')) / 2, t: el.sym, s: 'r' }], size }); line++; }
          continue;
        }
        if (el.kind === 'head') {
          const nx = flow[fi + 1];
          const needNext = nx && nx.lines ? Math.min(2, nx.lines.length) : 0;
          if (el.space && line > 0) line++;
          if (remaining() < el.lines.length + needNext) { next(); }
          el.lines.forEach(put);
          if (line < nLines) line++;
          continue;
        }
        // Absatz mit Schusterjungen- und Hurenkinderregel
        let ls = el.lines.slice(), first = true;
        while (ls.length) {
          if (remaining() <= 0) next();
          const R = remaining();
          if (ls.length <= R) { ls.forEach(put); ls = []; break; }
          let k = R;
          if (first && k < 2) { report.schusterjungen++; if (k < nLines) { page.short = true; next(); continue; } }
          if (ls.length - k < 2) { k = ls.length - 2; report.hurenkinder++; page.short = true; }
          if (first && k < 2) { k = 0; }
          if (k <= 0) { next(); continue; }
          ls.slice(0, k).forEach(put); ls = ls.slice(k); first = false;
          next();
        }
      }
    }

    /* --- Inhaltsverzeichnis füllen --- */
    if (tocPages.length) {
      let ti = 0, li = 0;
      let p = tocPages[0];
      centerText(p, 'Inhalt', 'r', size * 1.4, baseY(1)); li = 4;
      for (const e of toc) {
        if (li >= nLines) { ti++; p = tocPages[ti]; li = 1; if (!p) break; }
        const num = String(e.page), nw = m(num, 'r');
        const maxT = textW - nw - size * 2;
        let t = e.title || ''; while (t && m(t, 'r') > maxT) t = t.slice(0, -2).trimEnd() + '…';
        p.items.push({ x: xLeft(p), y: baseY(li), t, s: 'r', size });
        p.items.push({ x: xLeft(p) + textW - nw, y: baseY(li), t: num, s: 'r', size });
        li++;
      }
    }

    /* --- Zeilen in Seitenkoordinaten, Kolumnentitel, Seitenzahlen --- */
    const bodyStart = pages.findIndex(p => p.kind === 'kapitelstart');
    for (const p of pages) {
      for (const l of p.lines) for (const pt of l.parts) p.items.push({ x: xLeft(p) + pt.x, y: baseY(l.idx), t: pt.t, s: pt.s, size: l.size });
      if (p.kind === 'text' || p.kind === 'kapitelstart') {
        if (p.kind === 'text' && p.lines.length && p.lines[p.lines.length - 1].idx < nLines - 1) { p.short = true; }
      }
      const isBody = bodyStart >= 0 && p.no > bodyStart && (p.kind === 'text' || p.kind === 'kapitelstart');
      if (isBody && s.kolumnentitel && p.kind === 'text') {
        const t = p.no % 2 === 0 ? (book.title || '') : (p.chapter || '');
        const sz = size * 0.82;
        let tt = t; while (tt && m(tt, 'i', sz) > textW * 0.7) tt = tt.slice(0, -2).trimEnd() + '…';
        const w = m(tt, 'i', sz);
        const y = top - lead * 1.15;
        p.items.push({ x: xLeft(p) + (textW - w) / 2, y, t: tt, s: 'i', size: sz, kolumne: true });
      }
      if (isBody || p.kind === 'inhalt') {
        const num = String(p.no), sz = size * 0.9, w = m(num, 'r', sz);
        const recto = p.no % 2 === 1;
        let pos = s.seitenzahl;
        if (p.kind === 'kapitelstart' && pos === 'aussen-oben') pos = 'unten-mitte';
        let x, y;
        if (pos === 'aussen-oben') { y = top - lead * 1.15; x = recto ? xLeft(p) + textW - w : xLeft(p); }
        else { y = H - bottom + lead * 1.6; x = pos === 'aussen-unten' ? (recto ? xLeft(p) + textW - w : xLeft(p)) : xLeft(p) + (textW - w) / 2; }
        p.items.push({ x, y, t: num, s: 'r', size: sz, seitenzahl: true });
      }
    }
    report.kurzseiten = pages.filter(p => p.short).length;
    report.fehlendeZeichen = [...report.fehlendeZeichen];
    report.seiten = pages.length;
    report.leerseiten = pages.filter(p => p.kind === 'leer').length;
    return { pages: pages.map(p => ({ no: p.no, kind: p.kind, items: p.items, chapter: p.chapter || '', absatz: p.lines.filter(l => l.pid).map(l => [l.pid, l.pi, l.pn]) })), geo, settings: s, report, toc };
  }

  /* PDF erzeugen (pdf-lib). fontBytes: { r, i, b, bi } als ArrayBuffer/Uint8Array. */
  /* Ligaturen und kontextuelle Formen aus: pdf-lib überträgt Glyphenpositionen nicht, und im Deutschen
     dürfen Ligaturen nicht über Wortfugen laufen. Messung und PDF verwenden dieselben Einstellungen. */
  const FEATURES = { liga: false, clig: false, calt: false, dlig: false, kern: false, rlig: false };
  const SUBSET = false; // Teilmengen-Einbettung von pdf-lib verliert bei EB Garamond Glyphen (geprüft), darum ganze Schrift einbetten
  async function renderPdf(layout, libs, fontBytes, meta) {
    const { PDFLib, fontkit } = libs;
    const doc = await PDFLib.PDFDocument.create();
    doc.registerFontkit(fontkit);
    const fonts = {};
    for (const k of ['r', 'i', 'b', 'bi']) fonts[k] = await doc.embedFont(fontBytes[k], { subset: SUBSET, features: FEATURES });
    const ink = PDFLib.rgb(0, 0, 0);
    for (const p of layout.pages) {
      const page = doc.addPage([layout.geo.W, layout.geo.H]);
      for (const it of p.items) page.drawText(it.t, { x: it.x, y: layout.geo.H - it.y, size: it.size, font: fonts[it.s] || fonts.r, color: ink });
      if (meta && meta.onPage) await meta.onPage(p.no, layout.pages.length);
    }
    const m = meta || {};
    doc.setTitle(m.title || 'Ohne Titel', { showInWindowTitleBar: true });
    if (m.author) doc.setAuthor(m.author);
    if (m.subtitle) doc.setSubject(m.subtitle);
    doc.setLanguage('de-CH');
    doc.setCreator('Wortwerk');
    doc.setProducer('Wortwerk (pdf-lib)');
    doc.setCreationDate(new Date()); doc.setModificationDate(new Date());
    return doc.save({ useObjectStreams: false });
  }

  const api = { MM, FEATURES, renderPdf, FORMATE, SCHRIFTEN, defaults, htmlToBlocks, words, breakPoints, paragraphItems, knuthPlass, greedy, setParagraph, layoutBook };
  root.WWSatz = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

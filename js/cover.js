/* Wortwerk Umschlag: Vorlagen, Rückentext, ISBN-Strichcode (EAN-13), Gesamtumschlag mit Rücken und Beschnitt.
   Eine Szene in Millimetern (y nach unten) wird gleich in SVG (Vorschau), Canvas (E-Book-Bild) und PDF (Druck) gezeichnet.
   Alle Textpositionen werden mit denselben Schriftmetriken berechnet. */
(function (root) {
  'use strict';
  const MM = 72 / 25.4;

  const VORLAGEN = { klassisch: 'Klassisch: Schrift auf Farbe', bild: 'Bild über die ganze Fläche', rahmen: 'Bild im Rahmen', band: 'Farbband mit Bild' };
  const SCHRIFTEN = { literata: 'Literata', garamond: 'EB Garamond', instrument: 'Instrument Sans' };
  const PALETTEN = [
    { name: 'Nachtblau', f1: '#1f2a44', f2: '#c9a227', tx: '#f4efe6' },
    { name: 'Leinen', f1: '#efe8dc', f2: '#8a3b2e', tx: '#2a2522' },
    { name: 'Moos', f1: '#2f3e34', f2: '#d8c9a3', tx: '#f2efe6' },
    { name: 'Ziegel', f1: '#8a3b2e', f2: '#f2e6d0', tx: '#fbf6ee' },
    { name: 'Schiefer', f1: '#3b3f45', f2: '#e07a3f', tx: '#f5f3ef' },
    { name: 'Morgen', f1: '#f3d9b1', f2: '#3a4a6b', tx: '#24314a' }
  ];

  function defaults(meta) {
    const m = meta || {};
    return { vorlage: 'klassisch', schrift: 'literata', f1: PALETTEN[0].f1, f2: PALETTEN[0].f2, tx: PALETTEN[0].tx,
      titel: m.title || '', untertitel: m.subtitle || '', autor: m.author || '', klappentext: '', bio: '', isbn: '',
      ruecken: 0, beschnitt: 3, ruecklauf: 'unten-oben', schnittmarken: false,
      bild: null, bildX: 0.5, bildY: 0.5, bildZoom: 1, abdunkeln: 0.55 };
  }

  /* ---------- ISBN und EAN-13 ---------- */
  function eanCheck(d12) { let s = 0; for (let i = 0; i < 12; i++) s += +d12[i] * (i % 2 ? 3 : 1); return (10 - s % 10) % 10; }
  /* Liefert { ok, digits (13), anzeige, error }. ISBN-10 wird gültig umgerechnet. Bindestriche bleiben so, wie der Autor sie geschrieben hat,
     denn ihre richtige Stellung hängt von Verlagsnummern ab, die Wortwerk nicht kennt. */
  function isbn(raw) {
    const input = String(raw || '').trim().replace(/^ISBN(-1[03])?:?\s*/i, '');
    const s = input.replace(/[\s-]/g, '').toUpperCase();
    if (!s) return { ok: false, leer: true, error: '' };
    if (/^\d{9}[\dX]$/.test(s)) {
      let sum = 0; for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : +s[i]) * (10 - i);
      if (sum % 11) return { ok: false, error: 'Die Prüfziffer dieser zehnstelligen ISBN stimmt nicht. Bitte genau abschreiben.' };
      const d = '978' + s.slice(0, 9) + eanCheck('978' + s.slice(0, 9));
      return { ok: true, digits: d, anzeige: d, von10: true };
    }
    if (!/^\d{13}$/.test(s)) return { ok: false, error: 'Eine ISBN hat 13 Ziffern (ältere Nummern 10).' };
    if (!/^97[89]/.test(s)) return { ok: false, error: 'Eine ISBN-13 beginnt mit 978 oder 979.' };
    if (eanCheck(s) !== +s[12]) return { ok: false, error: 'Die Prüfziffer stimmt nicht (erwartet wäre ' + eanCheck(s) + '). Bitte die ISBN genau abschreiben.' };
    return { ok: true, digits: s, anzeige: /-/.test(input) ? input.replace(/\s+/g, '') : s };
  }
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map(c => c.replace(/./g, b => b === '0' ? '1' : '0'));
  const G = R.map(c => c.split('').reverse().join(''));
  const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  /* 95 Module als Folge von 0/1 */
  function eanBits(d) {
    if (!/^\d{13}$/.test(d)) throw new Error('EAN-13 braucht 13 Ziffern');
    const p = PARITY[+d[0]];
    let b = '101';
    for (let i = 1; i <= 6; i++) b += (p[i - 1] === 'L' ? L : G)[+d[i]];
    b += '01010';
    for (let i = 7; i <= 12; i++) b += R[+d[i]];
    return b + '101';
  }
  /* Balken als { x, w } in Modulen; guard = verlängerte Randzeichen */
  function eanBars(d) {
    const b = eanBits(d), out = [];
    for (let i = 0; i < b.length;) {
      if (b[i] === '1') { let j = i; while (b[j] === '1') j++; out.push({ x: i, w: j - i, guard: i < 3 || (i >= 45 && i < 50) || i >= 92 }); i = j; } else i++;
    }
    return out;
  }

  /* ---------- Text ---------- */
  function wrap(t, s, size, maxW, measure) {
    const lines = [];
    for (const para of String(t || '').split(/\n/)) {
      const ws = para.split(/\s+/).filter(Boolean);
      if (!ws.length) { lines.push(''); continue; }
      let cur = '';
      for (const w of ws) {
        const next = cur ? cur + ' ' + w : w;
        if (!cur || measure(next, s, size) <= maxW) cur = next; else { lines.push(cur); cur = w; }
      }
      lines.push(cur);
    }
    return lines;
  }
  /* Grösste Schrift, bei der der Text in höchstens maxLines Zeilen passt und kein Wort übersteht */
  function fit(t, s, maxW, maxLines, big, small, measure) {
    let size = big, lines;
    for (;;) {
      lines = wrap(t, s, size, maxW, measure);
      const widest = Math.max(0, ...lines.map(l => measure(l, s, size)));
      if ((lines.length <= maxLines && widest <= maxW) || size <= small) break;
      size = Math.max(small, size * 0.94);
    }
    return { size, lines, passt: lines.length <= maxLines && Math.max(0, ...lines.map(l => measure(l, s, size))) <= maxW };
  }

  /* ---------- Szene ---------- */
  /* cfg: Einstellungen; fmt: { w, h } Endformat in mm; env: { measure(t, s, size), sans(t, s, size) };
     img: { iw, ih } oder null; art: 'druck' (ganzer Umschlag) | 'ebook' (nur Vorderseite) */
  function buildScene(cfgIn, fmt, env, img, art) {
    const cfg = Object.assign(defaults(), cfgIn || {});
    const druck = art !== 'ebook';
    const b = druck ? Math.max(0, +cfg.beschnitt || 0) : 0;
    const sp = druck ? Math.max(0, +cfg.ruecken || 0) : 0;
    const w = fmt.w, h = fmt.h;
    const W = druck ? 2 * b + 2 * w + sp : w, H = h + 2 * b;
    const items = [], report = [];
    const M = env.measure, SANS = env.sans || env.measure;
    const ser = cfg.schrift === 'instrument' ? 'b' : 'r', ital = cfg.schrift === 'instrument' ? 'r' : 'i';
    const rect = (x, y, rw, rh, fill, opacity) => items.push({ type: 'rect', x, y, w: rw, h: rh, fill, opacity: opacity == null ? 1 : opacity });
    const text = (t, x, y, s, size, color, anchor, f, rot) => {
      if (!t) return;
      const tw = (f === 'sans' ? SANS : M)(t, s, size);
      const off = anchor === 'middle' ? tw / 2 : anchor === 'end' ? tw : 0;
      const r = rot || 0, a = r * Math.PI / 180;
      items.push({ type: 'text', t, x: x - off * Math.cos(a), y: y - off * Math.sin(a), s, size, color, f: f || 'main', rot: r, w: tw });
    };
    let dpi = null;
    const image = (cx, cy, cw, ch) => {
      if (!img) return false;
      const zoom = Math.max(1, +cfg.bildZoom || 1);
      const sc = Math.max(cw / img.iw, ch / img.ih) * zoom;
      const dw = img.iw * sc, dh = img.ih * sc;
      const dx = cx + (cw - dw) * clamp01(cfg.bildX), dy = cy + (ch - dh) * clamp01(cfg.bildY);
      items.push({ type: 'image', clip: { x: cx, y: cy, w: cw, h: ch }, x: dx, y: dy, w: dw, h: dh });
      const d = img.iw / dw * 25.4; dpi = dpi == null ? d : Math.min(dpi, d);
      return true;
    };

    /* Vorderseite */
    const T = { x: druck ? b + w + sp : 0, y: b, w, h };            // Endformat
    const B = { x: T.x, y: 0, w: w + b, h: H };                       // mit Beschnitt
    const m = Math.max(10, w * 0.09);                                 // Sicherheitsabstand zum Schnitt
    const inner = w - 2 * m, cx = T.x + w / 2;
    const titleBlock = (top, color, maxLines, big) => {
      const ft = fit(cfg.titel || 'Ohne Titel', ser, inner, maxLines, big || w * 0.105, w * 0.05, M);
      if (!ft.passt) report.push(['bad', 'Der Titel ist für die Vorderseite zu lang und wird nicht vollständig gezeigt. Kürzer fassen oder Untertitel nutzen.']);
      let y = top + ft.size * 0.8;
      ft.lines.forEach((l, i) => { text(l, cx, y, ser, ft.size, color, 'middle'); if (i < ft.lines.length - 1) y += ft.size * 1.12; });
      if (cfg.untertitel) {
        const su = fit(cfg.untertitel, ital, inner, 3, Math.min(5.6, Math.max(3.6, ft.size * 0.42)), 3.2, M);
        y += su.size * 1.9;
        su.lines.forEach((l, i) => { text(l, cx, y, ital, su.size, color, 'middle'); if (i < su.lines.length - 1) y += su.size * 1.3; });
      }
      return y;
    };
    const author = (y, color) => { if (!cfg.autor) return; const fa = fit(cfg.autor, 'r', inner, 2, Math.min(6, w * 0.042), 3.4, M); fa.lines.forEach((l, i) => text(l, cx, y - (fa.lines.length - 1 - i) * fa.size * 1.25, 'r', fa.size, color, 'middle')); };

    const v = cfg.vorlage in VORLAGEN ? cfg.vorlage : 'klassisch';
    if ((v === 'bild' || v === 'rahmen' || v === 'band') && !img) report.push(['info', 'Für diese Vorlage fehlt noch ein Bild. Bis dahin steht dort die Grundfarbe.']);
    if (v === 'klassisch') {
      rect(B.x, B.y, B.w, B.h, cfg.f1);
      rect(cx - 9, T.y + h * 0.2, 18, 0.6, cfg.f2);
      titleBlock(T.y + h * 0.24, cfg.tx, 4);
      rect(cx - 9, T.y + h - m - 14, 18, 0.6, cfg.f2);
      author(T.y + h - m, cfg.tx);
    } else if (v === 'bild') {
      rect(B.x, B.y, B.w, B.h, cfg.f1);
      image(B.x, B.y, B.w, B.h);
      const top = T.y + h * 0.58;
      if (img) rect(B.x, top, B.w, B.y + B.h - top, cfg.f1, clamp01(cfg.abdunkeln));
      titleBlock(top + h * 0.05, cfg.tx, 3, w * 0.095);
      author(T.y + h - m, cfg.tx);
    } else if (v === 'rahmen') {
      rect(B.x, B.y, B.w, B.h, cfg.f1);
      const top = T.y + m * 0.9;
      const ty = titleBlock(top, cfg.tx, 3, w * 0.09);
      const fy = Math.max(T.y + h * 0.36, ty + 9), fh = T.y + h - m - 16 - fy;
      rect(T.x + m - 0.8, fy - 0.8, inner + 1.6, fh + 1.6, cfg.f2);
      if (!image(T.x + m, fy, inner, fh)) rect(T.x + m, fy, inner, fh, cfg.f1);
      author(T.y + h - m, cfg.tx);
    } else if (v === 'band') {
      const by = T.y + h * 0.62;
      rect(B.x, B.y, B.w, by, cfg.f1);
      image(B.x, B.y, B.w, by);
      rect(B.x, by, B.w, H - by, cfg.f2);
      titleBlock(by + 6, cfg.f1, 3, w * 0.085);
      author(T.y + h - m, cfg.f1);
    }

    if (druck) {
      /* Rückseite */
      const BT = { x: b, y: b, w, h };
      rect(0, 0, b + w, H, cfg.f1);
      if (v === 'band') rect(0, T.y + h * 0.62, b + w, H - (T.y + h * 0.62), cfg.f2);
      const bx = BT.x + m, bw = w - 2 * m;
      const code = isbn(cfg.isbn);
      const mod = 0.33 * 0.9, barH = 22.85 * 0.9;
      const boxW = (11 + 95 + 7) * mod, boxH = barH + 5 * mod + 9.5;
      const boxX = BT.x + w - m - boxW, boxY = BT.y + h - m - boxH;
      const textBottom = (code.ok ? boxY : BT.y + h - m) - 8;
      const textColor = cfg.tx;
      const avail = (v === 'band' ? Math.min(textBottom, T.y + h * 0.62 - 6) : textBottom) - (BT.y + m);
      if (cfg.klappentext || cfg.bio) {
        let size = 3.9, lines;
        const lay = sz => {
          const out = []; let y = 0;
          for (const l of wrap(cfg.klappentext, 'r', sz, bw, M)) { y += sz * 1.42; out.push({ t: l, s: 'r', size: sz, y }); }
          if (cfg.bio) {
            y += sz * 1.6;
            for (const l of wrap(cfg.bio, ital, sz * 0.88, bw, M)) { y += sz * 0.88 * 1.42; out.push({ t: l, s: ital, size: sz * 0.88, y }); }
          }
          return { out, hgt: y };
        };
        for (;;) { lines = lay(size); if (lines.hgt <= avail || size <= 2.85) break; size = Math.max(2.85, size * 0.96); }
        let shown = lines.out.filter(l => l.y <= avail);
        if (shown.length < lines.out.length) report.push(['bad', 'Klappentext und Kurzbiografie passen auch in kleiner Schrift (8 pt) nicht ganz auf die Rückseite. ' + (lines.out.length - shown.length) + ' Zeilen fehlen. Bitte kürzen.']);
        else if (size < 3.4) report.push(['info', 'Der Rückentext ist lang und steht in kleiner Schrift (' + (size / 25.4 * 72).toFixed(1).replace('.', ',') + ' pt).']);
        for (const l of shown) text(l.t, bx, BT.y + m + l.y - l.size * 0.35, l.s, l.size, textColor, 'start');
      }
      if (code.ok) {
        rect(boxX, boxY, boxW, boxH, '#ffffff');
        const x0 = boxX + 11 * mod, top = boxY + 4.6;
        text('ISBN ' + code.anzeige, boxX + boxW / 2, boxY + 3.4, 'r', 2.5, '#000000', 'middle', 'sans');
        for (const bar of eanBars(code.digits)) rect(x0 + bar.x * mod, top, bar.w * mod, barH + (bar.guard ? 5 * mod : 0), '#000000');
        const dy = top + barH + 5 * mod + 0.2, ds = 2.75;
        text(code.digits[0], x0 - 7 * mod, dy + ds * 0.72, 'r', ds, '#000000', 'start', 'sans');
        for (let i = 1; i <= 12; i++) {
          const mx = i <= 6 ? 3 + (i - 1) * 7 + 3.5 : 50 + (i - 7) * 7 + 3.5;
          text(code.digits[i], x0 + mx * mod, dy + ds * 0.72, 'r', ds, '#000000', 'middle', 'sans');
        }
        if (code.von10) report.push(['info', 'Die zehnstellige ISBN wurde in die gültige 13-stellige Form umgerechnet: ' + code.digits + '.']);
        report.push(['ok', 'Strichcode EAN-13 aus der ISBN erzeugt (Prüfziffer gültig, 90 % Nenngrösse). Vor dem Druck mit einem Scanner oder einer Handy-App testen.']);
      } else if (code.leer) report.push(['info', 'Ohne ISBN kein Strichcode. Für den Verkauf im Buchhandel braucht es eine ISBN, für Eigenexemplare nicht.']);
      else report.push(['bad', 'ISBN: ' + code.error + ' Ohne gültige ISBN wird kein Strichcode gedruckt.']);

      /* Rücken */
      const sx = b + w;
      if (sp > 0) {
        rect(sx, 0, sp, H, cfg.f1);
        if (sp >= 6) {
          const size = Math.min(5.2, (sp - 2.4) * 0.62), mid = sx + sp / 2;
          const up = cfg.ruecklauf !== 'oben-unten';
          const rot = up ? -90 : 90, base = up ? mid + size * 0.34 : mid - size * 0.34;
          const startY = up ? b + h - 10 : b + 10, endY = up ? b + 10 : b + h - 10;
          const colTop = cfg.tx;
          const tw = M(cfg.titel, ser, size), aw = M(cfg.autor, 'r', size * 0.85);
          let s1 = size; if (tw + aw * 0.85 + 12 > h - 20) s1 = size * (h - 32) / (tw + aw);
          text(cfg.autor, base, startY, 'r', s1 * 0.85, colTop, 'start', 'main', rot);
          text(cfg.titel, base, endY, ser, s1, colTop, 'end', 'main', rot);
        } else report.push(['info', 'Der Rücken ist schmaler als 6 mm. Darauf steht kein Text, weil er beim Binden leicht verrutscht.']);
      } else report.push(['bad', 'Rückenbreite fehlt. Sie hängt von Seitenzahl, Papier und Bindung ab und muss von der Druckerei kommen.']);
      if (b < 3) report.push(['info', 'Beschnittzugabe unter 3 mm. Die meisten Druckereien verlangen 3 mm oder mehr.']);
    }
    if (dpi != null) {
      const d = Math.round(dpi);
      if (druck) report.push([d < 200 ? 'bad' : d < 300 ? 'info' : 'ok', 'Bildauflösung auf dem Umschlag: etwa ' + d + ' dpi.' + (d < 300 ? ' Für den Druck sind 300 dpi üblich. Ein grösseres Bild verwenden oder weniger vergrössern.' : '')]);
    }
    return { W, H, art: druck ? 'druck' : 'ebook', b, sp, fmt: { w, h }, trim: druck ? { back: { x: b, y: b, w, h }, spine: { x: b + w, y: b, w: sp, h }, front: T } : { front: T }, safe: m, items, report, cfg };
  }
  function clamp01(v) { v = +v; return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5; }

  /* ---------- SVG ---------- */
  function toSvg(scene, o) {
    const opt = o || {}, f = n => (+n).toFixed(3);
    const font = opt.font || ((ff, s) => ff === 'sans' ? 'sans-serif' : 'serif');
    const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    let defs = '', body = '', k = 0;
    for (const it of scene.items) {
      if (it.type === 'rect') body += `<rect x="${f(it.x)}" y="${f(it.y)}" width="${f(it.w)}" height="${f(it.h)}" fill="${esc(it.fill)}"${it.opacity < 1 ? ` fill-opacity="${f(it.opacity)}"` : ''}/>`;
      if (it.type === 'image' && opt.image) {
        const id = 'c' + (k++);
        defs += `<clipPath id="${id}"><rect x="${f(it.clip.x)}" y="${f(it.clip.y)}" width="${f(it.clip.w)}" height="${f(it.clip.h)}"/></clipPath>`;
        body += `<image clip-path="url(#${id})" href="${esc(opt.image)}" x="${f(it.x)}" y="${f(it.y)}" width="${f(it.w)}" height="${f(it.h)}" preserveAspectRatio="none"/>`;
      }
      if (it.type === 'text') body += `<text x="${f(it.x)}" y="${f(it.y)}" font-size="${f(it.size)}" fill="${esc(it.color)}" font-family="${esc(font(it.f, it.s))}"${it.rot ? ` transform="rotate(${it.rot} ${f(it.x)} ${f(it.y)})"` : ''}>${esc(it.t)}</text>`;
    }
    let guides = '';
    if (opt.guides) {
      const g = (x1, y1, x2, y2) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
      const { W, H, b, sp, trim, safe } = scene;
      guides = '<g class="guides" fill="none" stroke="#e0218a" stroke-width="0.35" stroke-dasharray="2 1.2">';
      guides += `<rect x="${f(b)}" y="${f(b)}" width="${f(W - 2 * b)}" height="${f(H - 2 * b)}"/>`;
      if (scene.art === 'druck' && sp > 0) guides += g(trim.spine.x, 0, trim.spine.x, H) + g(trim.spine.x + sp, 0, trim.spine.x + sp, H);
      guides += '</g><g class="guides" fill="none" stroke="#1d8fe0" stroke-width="0.25" stroke-dasharray="1 1">';
      for (const p of [trim.front, trim.back].filter(Boolean)) guides += `<rect x="${f(p.x + safe)}" y="${f(p.y + safe)}" width="${f(p.w - 2 * safe)}" height="${f(p.h - 2 * safe)}"/>`;
      guides += '</g>';
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(scene.W)} ${f(scene.H)}" role="img" aria-label="${scene.art === 'druck' ? 'Ganzer Umschlag' : 'Vorderseite'}">${defs ? '<defs>' + defs + '</defs>' : ''}${body}${guides}</svg>`;
  }

  /* ---------- Canvas (E-Book-Bild) ---------- */
  function toCanvas(scene, canvas, pxPerMm, image, font) {
    canvas.width = Math.round(scene.W * pxPerMm); canvas.height = Math.round(scene.H * pxPerMm);
    const c = canvas.getContext('2d');
    c.scale(pxPerMm, pxPerMm);
    if ('fontKerning' in c) c.fontKerning = 'none';
    for (const it of scene.items) {
      c.save();
      if (it.type === 'rect') { c.globalAlpha = it.opacity; c.fillStyle = it.fill; c.fillRect(it.x, it.y, it.w, it.h); }
      if (it.type === 'image' && image) { c.beginPath(); c.rect(it.clip.x, it.clip.y, it.clip.w, it.clip.h); c.clip(); c.drawImage(image, it.x, it.y, it.w, it.h); }
      if (it.type === 'text') {
        c.fillStyle = it.color; c.font = it.size + 'px ' + font(it.f, it.s); c.textBaseline = 'alphabetic';
        c.translate(it.x, it.y); if (it.rot) c.rotate(it.rot * Math.PI / 180); c.fillText(it.t, 0, 0);
      }
      c.restore();
    }
    return canvas;
  }

  /* ---------- PDF (Druck) ---------- */
  const hex = h => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  /* fonts: { main: { r, i, b, bi }, sans: { r } } als Bytes; image: { bytes, type } oder null */
  async function renderPdf(scene, libs, fonts, image, meta) {
    const { PDFLib, fontkit } = libs;
    const P = PDFLib;
    const FEATURES = { liga: false, clig: false, calt: false, dlig: false, kern: false, rlig: false };
    const doc = await P.PDFDocument.create();
    doc.registerFontkit(fontkit);
    const used = {};
    for (const it of scene.items) if (it.type === 'text') used[it.f + '/' + it.s] = true;
    const emb = {};
    for (const k of Object.keys(used)) {
      const [ff, s] = k.split('/');
      const bytes = ff === 'sans' ? fonts.sans.r : (fonts.main[s] || fonts.main.r);
      emb[k] = await doc.embedFont(bytes, { subset: false, features: FEATURES });
    }
    let pimg = null;
    if (image && scene.items.some(i => i.type === 'image')) pimg = /png/.test(image.type) ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes);
    const marks = scene.art === 'druck' && meta && meta.schnittmarken ? 10 : 0;
    const PW = (scene.W + 2 * marks) * MM, PH = (scene.H + 2 * marks) * MM;
    const page = doc.addPage([PW, PH]);
    const X = x => (x + marks) * MM, Y = y => PH - (y + marks) * MM;
    for (const it of scene.items) {
      if (it.type === 'rect') { const [r, g, bl] = hex(it.fill); page.drawRectangle({ x: X(it.x), y: Y(it.y + it.h), width: it.w * MM, height: it.h * MM, color: P.rgb(r, g, bl), opacity: it.opacity }); }
      if (it.type === 'image' && pimg) {
        page.pushOperators(P.pushGraphicsState(), P.rectangle(X(it.clip.x), Y(it.clip.y + it.clip.h), it.clip.w * MM, it.clip.h * MM), P.clip(), P.endPath());
        page.drawImage(pimg, { x: X(it.x), y: Y(it.y + it.h), width: it.w * MM, height: it.h * MM });
        page.pushOperators(P.popGraphicsState());
      }
      if (it.type === 'text') { const [r, g, bl] = hex(it.color); page.drawText(it.t, { x: X(it.x), y: Y(it.y), size: it.size * MM, font: emb[it.f + '/' + it.s], color: P.rgb(r, g, bl), rotate: P.degrees(-it.rot) }); }
    }
    const b = scene.b;
    page.setTrimBox(X(b), Y(scene.H - b), (scene.W - 2 * b) * MM, (scene.H - 2 * b) * MM);
    page.setBleedBox(X(0), Y(scene.H), scene.W * MM, scene.H * MM);
    if (marks) {
      const k = P.rgb(0, 0, 0), t = 0.25;
      const ln = (x1, y1, x2, y2) => page.drawLine({ start: { x: X(x1), y: Y(y1) }, end: { x: X(x2), y: Y(y2) }, thickness: t, color: k });
      const xs = [b, scene.W - b], ys = [b, scene.H - b];
      for (const x of xs) { ln(x, -marks, x, -2); ln(x, scene.H + 2, x, scene.H + marks); }
      for (const y of ys) { ln(-marks, y, -2, y); ln(scene.W + 2, y, scene.W + marks, y); }
      if (scene.sp > 0) for (const x of [scene.trim.spine.x, scene.trim.spine.x + scene.sp]) { ln(x, -marks, x, -4); ln(x, scene.H + 4, x, scene.H + marks); }
    }
    const m = meta || {};
    doc.setTitle((m.title || 'Ohne Titel') + ' – Umschlag', { showInWindowTitleBar: true });
    if (m.author) doc.setAuthor(m.author);
    doc.setLanguage('de-CH'); doc.setCreator('Wortwerk'); doc.setProducer('Wortwerk (pdf-lib)');
    doc.setCreationDate(new Date()); doc.setModificationDate(new Date());
    return doc.save({ useObjectStreams: false });
  }

  /* Rückenbreite grob schätzen: Blattzahl × Papierdicke (Volumen 1,0 bei 80 g/m² ≈ 0,1 mm je Blatt). Nur als Anhaltspunkt. */
  function schaetzeRuecken(seiten, mmProBlatt) { return Math.round((Math.ceil(seiten / 2) * (mmProBlatt || 0.1) + 1) * 10) / 10; }

  const api = { VORLAGEN, SCHRIFTEN, PALETTEN, defaults, isbn, eanCheck, eanBits, eanBars, wrap, fit, buildScene, toSvg, toCanvas, renderPdf, schaetzeRuecken };
  root.WWCover = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

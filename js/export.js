/* Wortwerk Export: EPUB 3 und Word (DOCX, Office Open XML).
   Reine Funktionen; Zip über fflate, Zerlegung des Editor-HTML über WWSatz.htmlToBlocks. */
(function (root) {
  'use strict';

  const xml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // in XML 1.0 verbotene Steuerzeichen entfernen
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
  const enc = s => new TextEncoder().encode(s);
  const utcStamp = d => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

  function uuid() {
    const b = new Uint8Array(16);
    (root.crypto || require('crypto').webcrypto).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* book: { title, subtitle, author, lang, id, year, isbn, impressum, widmung, chapters: [{ title, html }] , cover: { bytes, type } } */
  function prepare(book) {
    const S = root.WWSatz;
    return Object.assign({}, book, {
      lang: book.lang || 'de-CH',
      chapters: (book.chapters || []).map(c => ({ title: c.title || '', blocks: S.htmlToBlocks(c.html || '') }))
    });
  }

  /* ---------- EPUB 3 ---------- */
  const runsXhtml = runs => runs.map(r => { const t = xml(r.t); return r.s === 'i' ? '<em>' + t + '</em>' : r.s === 'b' ? '<strong>' + t + '</strong>' : r.s === 'bi' ? '<strong><em>' + t + '</em></strong>' : t; }).join('');
  const page = (title, lang, body, extraHead) => '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + lang + '" lang="' + lang + '">\n<head>\n<meta charset="UTF-8"/>\n<title>' + xml(title) + '</title>\n' +
    '<link rel="stylesheet" type="text/css" href="buch.css"/>' + (extraHead || '') + '\n</head>\n' + body + '\n</html>\n';

  const CSS = [
    '@charset "UTF-8";',
    'body { margin: 0 5%; font-family: serif; line-height: 1.5; text-align: justify; -epub-hyphens: auto; hyphens: auto; }',
    'p { margin: 0; text-indent: 1.2em; orphans: 2; widows: 2; }',
    'p.erst, h1 + p, h2 + p, h3 + p, hr + p, blockquote + p { text-indent: 0; }',
    'h1 { font-weight: normal; font-size: 1.6em; text-align: center; margin: 3em 0 2em; page-break-before: always; break-before: page; hyphens: none; -epub-hyphens: none; }',
    'h1 .nr { display: block; font-size: 0.55em; margin-bottom: 0.6em; letter-spacing: 0.05em; }',
    'h2 { font-size: 1.1em; text-align: center; margin: 1.5em 0 0.8em; font-weight: 600; }',
    'h3 { font-size: 1em; margin: 1.2em 0 0.5em; font-weight: 600; }',
    'blockquote { margin: 0.8em 1.5em; }',
    'blockquote p { text-indent: 0; }',
    'hr.szene { border: 0; margin: 1em 0; text-align: center; height: 1.5em; }',
    'hr.szene::after { content: "* * *"; }',
    '.titelei { text-align: center; text-indent: 0; hyphens: none; -epub-hyphens: none; }',
    '.titel { font-size: 2em; margin-top: 25%; }',
    '.untertitel { font-style: italic; margin-top: 1em; }',
    '.autor { margin-top: 3em; font-size: 1.15em; }',
    '.impressum p { text-indent: 0; font-size: 0.85em; margin-bottom: 0.4em; text-align: left; }',
    '.widmung { font-style: italic; text-align: center; text-indent: 0; margin-top: 30%; }',
    'nav ol { list-style: none; padding-left: 0; }',
    'nav li { margin: 0.4em 0; }',
    'img.cover { display: block; max-width: 100%; max-height: 100%; margin: 0 auto; }',
    'body.cover { margin: 0; text-align: center; }'
  ].join('\n');

  function blocksXhtml(blocks) {
    const out = []; let first = true; let inQuote = false;
    const closeQ = () => { if (inQuote) { out.push('</blockquote>'); inQuote = false; } };
    for (const b of blocks) {
      if (b.type === 'quote') { if (!inQuote) { out.push('<blockquote>'); inQuote = true; } out.push('<p>' + runsXhtml(b.runs) + '</p>'); continue; }
      closeQ();
      if (b.type === 'scene') { out.push('<hr class="szene"/>'); first = true; continue; }
      if (b.type === 'h2' || b.type === 'h3') { out.push('<' + b.type + '>' + runsXhtml(b.runs) + '</' + b.type + '>'); first = true; continue; }
      out.push('<p' + (first ? ' class="erst"' : '') + '>' + runsXhtml(b.runs) + '</p>'); first = false;
    }
    closeQ();
    return out.join('\n');
  }

  function buildEpub(bookIn, fflate, now) {
    const book = prepare(bookIn);
    const lang = book.lang, id = book.id || ('urn:uuid:' + uuid());
    const files = []; // [Pfad, Inhalt, Optionen]
    const manifest = [], spine = [];
    const add = (path, content, mediaType, idName, props, inSpine, linear) => {
      files.push(['OEBPS/' + path, typeof content === 'string' ? enc(content) : content]);
      manifest.push('<item id="' + idName + '" href="' + path + '" media-type="' + mediaType + '"' + (props ? ' properties="' + props + '"' : '') + '/>');
      if (inSpine) spine.push('<itemref idref="' + idName + '"' + (linear === false ? ' linear="no"' : '') + '/>');
    };
    add('buch.css', CSS, 'text/css', 'css');
    if (book.cover && book.cover.bytes) {
      const ext = book.cover.type === 'image/png' ? 'png' : 'jpg';
      add('bilder/umschlag.' + ext, book.cover.bytes, ext === 'png' ? 'image/png' : 'image/jpeg', 'cover-image', 'cover-image');
      add('umschlag.xhtml', page('Umschlag', lang, '<body class="cover" epub:type="cover">\n<section><img class="cover" src="bilder/umschlag.' + ext + '" alt="' + xml('Umschlag: ' + book.title) + '"/></section>\n</body>'), 'application/xhtml+xml', 'umschlag', null, true);
    }
    add('titel.xhtml', page(book.title, lang, '<body epub:type="frontmatter">\n<section epub:type="titlepage">\n<p class="titelei titel">' + xml(book.title) + '</p>\n' +
      (book.subtitle ? '<p class="titelei untertitel">' + xml(book.subtitle) + '</p>\n' : '') + (book.author ? '<p class="titelei autor">' + xml(book.author) + '</p>\n' : '') + '</section>\n</body>'), 'application/xhtml+xml', 'titel', null, true);
    const imp = ['© ' + (book.year || new Date().getFullYear()) + ' ' + (book.author || ''), 'Alle Rechte vorbehalten.', book.isbn ? 'ISBN ' + book.isbn : '', ...String(book.impressum || '').split('\n')].filter(x => x && x.trim());
    add('impressum.xhtml', page('Impressum', lang, '<body epub:type="frontmatter">\n<section class="impressum" epub:type="copyright-page">\n' + imp.map(l => '<p>' + xml(l) + '</p>').join('\n') + '\n</section>\n</body>'), 'application/xhtml+xml', 'impressum', null, true);
    if (book.widmung && book.widmung.trim()) add('widmung.xhtml', page('Widmung', lang, '<body epub:type="frontmatter">\n<section epub:type="dedication">\n<p class="widmung">' + xml(book.widmung.trim()) + '</p>\n</section>\n</body>'), 'application/xhtml+xml', 'widmung', null, true);
    const toc = [];
    book.chapters.forEach((c, i) => {
      const n = String(i + 1).padStart(3, '0'), file = 'kapitel-' + n + '.xhtml';
      toc.push({ file, title: c.title || 'Kapitel ' + (i + 1) });
      add(file, page(c.title || 'Kapitel ' + (i + 1), lang, '<body epub:type="bodymatter">\n<section epub:type="chapter" aria-labelledby="k' + n + '">\n<h1 id="k' + n + '"><span class="nr">Kapitel ' + (i + 1) + '</span>' + xml(c.title || '') + '</h1>\n' + blocksXhtml(c.blocks) + '\n</section>\n</body>'), 'application/xhtml+xml', 'k' + n, null, true);
    });
    const nav = page('Inhalt', lang, '<body>\n<nav epub:type="toc" id="toc">\n<h1>Inhalt</h1>\n<ol>\n' + toc.map(t => '<li><a href="' + t.file + '">' + xml(t.title) + '</a></li>').join('\n') + '\n</ol>\n</nav>\n' +
      '<nav epub:type="landmarks" hidden="hidden">\n<ol>\n' + (toc.length ? '<li><a epub:type="bodymatter" href="' + toc[0].file + '">Text</a></li>\n' : '') + '<li><a epub:type="toc" href="nav.xhtml">Inhalt</a></li>\n</ol>\n</nav>\n</body>');
    add('nav.xhtml', nav, 'application/xhtml+xml', 'nav', 'nav', true, false);
    const modified = utcStamp(now || new Date());
    const opf = '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="' + lang + '">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="uid">' + xml(id) + '</dc:identifier>\n<dc:title>' + xml(book.title || 'Ohne Titel') + '</dc:title>\n' +
      (book.author ? '<dc:creator>' + xml(book.author) + '</dc:creator>\n' : '') + '<dc:language>' + lang + '</dc:language>\n' +
      (book.subtitle ? '<dc:description>' + xml(book.subtitle) + '</dc:description>\n' : '') +
      '<meta property="dcterms:modified">' + modified + '</meta>\n' +
      '<meta property="schema:accessMode">textual</meta>\n<meta property="schema:accessModeSufficient">textual</meta>\n' +
      '<meta property="schema:accessibilityFeature">structuralNavigation</meta>\n<meta property="schema:accessibilityFeature">tableOfContents</meta>\n<meta property="schema:accessibilityHazard">none</meta>\n' +
      '<meta property="schema:accessibilitySummary">Fliesstext mit Kapitelüberschriften und Inhaltsverzeichnis.</meta>\n' +
      '</metadata>\n<manifest>\n' + manifest.join('\n') + '\n</manifest>\n<spine>\n' + spine.join('\n') + '\n</spine>\n</package>\n';
    const container = '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n<rootfiles>\n<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n</rootfiles>\n</container>\n';
    // Reihenfolge zählt: mimetype zuerst und unkomprimiert
    const zipIn = {};
    zipIn['mimetype'] = [enc('application/epub+zip'), { level: 0 }];
    zipIn['META-INF/container.xml'] = [enc(container), { level: 6 }];
    zipIn['OEBPS/content.opf'] = [enc(opf), { level: 6 }];
    for (const [p, c] of files) zipIn[p] = [c, { level: /\.(jpe?g|png)$/.test(p) ? 0 : 6 }];
    return fflate.zipSync(zipIn, { mtime: now || new Date() });
  }

  /* ---------- Word (DOCX) ---------- */
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const wText = t => '<w:t xml:space="preserve">' + xml(t) + '</w:t>';
  const wRuns = runs => runs.map(r => '<w:r>' + (r.s !== 'r' ? '<w:rPr>' + (r.s.includes('b') ? '<w:b/>' : '') + (r.s.includes('i') ? '<w:i/>' : '') + '</w:rPr>' : '') + wText(r.t) + '</w:r>').join('');
  /* Läufe mit Kommentar-Ankern: marks = [{ s, e, id }] in Zeichen des Absatztexts */
  function wRunsC(runs, marks) {
    if (!marks || !marks.length) return wRuns(runs);
    const ev = [];
    marks.forEach(m => { ev.push({ at: m.s, k: 0, id: m.id }); ev.push({ at: m.e, k: 1, id: m.id }); });
    ev.sort((a, b) => a.at - b.at || b.k - a.k);
    const tag = e => e.k === 0 ? '<w:commentRangeStart w:id="' + e.id + '"/>' : '<w:commentRangeEnd w:id="' + e.id + '"/><w:r><w:rPr><w:rStyle w:val="Kommentarzeichen"/></w:rPr><w:commentReference w:id="' + e.id + '"/></w:r>';
    let out = '', pos = 0, ei = 0;
    for (const r of runs) {
      let t = r.t, start = pos;
      const end = pos + t.length;
      while (ei < ev.length && ev[ei].at <= end) {
        const cut = ev[ei].at - start;
        if (cut > 0) { out += wRuns([{ t: t.slice(0, cut), s: r.s }]); t = t.slice(cut); start += cut; }
        out += tag(ev[ei]); ei++;
      }
      if (t) out += wRuns([{ t, s: r.s }]);
      pos = end;
    }
    while (ei < ev.length) out += tag(ev[ei++]);
    return out;
  }
  /* Kommentar im Kapitel finden: Zitat plus möglichst viel passendes Umfeld */
  function anchorComments(blocks, kommentare) {
    const texts = blocks.map(b => b.runs.map(r => r.t).join(''));
    const per = new Map(), lost = [];
    (kommentare || []).forEach(k => {
      let best = null;
      texts.forEach((t, bi) => {
        let i = t.indexOf(k.quote);
        while (i >= 0) {
          let sc = 0; const b = t.slice(0, i), a = t.slice(i + k.quote.length), kb = k.before || '', ka = k.after || '';
          for (let j = 1; j <= Math.min(kb.length, b.length) && kb[kb.length - j] === b[b.length - j]; j++) sc++;
          for (let j = 0; j < Math.min(ka.length, a.length) && ka[j] === a[j]; j++) sc++;
          if (!best || sc > best.sc) best = { bi, i, sc };
          i = t.indexOf(k.quote, i + 1);
        }
      });
      if (best) { if (!per.has(best.bi)) per.set(best.bi, []); per.get(best.bi).push({ k, s: best.i, e: best.i + k.quote.length }); }
      else lost.push(k);
    });
    return { per, lost };
  }
  const wPara = (style, inner, extraPPr) => '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + (extraPPr || '') + '</w:pPr>' + inner + '</w:p>';

  function stylesXml(font) {
    const f = xml(font || 'Georgia');
    const st = (id, name, pPr, rPr, based, next) => '<w:style w:type="paragraph" w:styleId="' + id + '"' + (id === 'Standard' ? ' w:default="1"' : '') + '><w:name w:val="' + name + '"/>' +
      (based ? '<w:basedOn w:val="' + based + '"/>' : '') + (next ? '<w:next w:val="' + next + '"/>' : '') + '<w:qFormat/><w:pPr>' + pPr + '</w:pPr><w:rPr>' + rPr + '</w:rPr></w:style>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ' + W + '>' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + f + '" w:hAnsi="' + f + '" w:cs="' + f + '" w:eastAsia="' + f + '"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="de-CH"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      st('Standard', 'Normal', '<w:ind w:firstLine="425"/><w:jc w:val="both"/><w:widowControl/>', '') +
      st('Erstabsatz', 'Erstabsatz', '<w:ind w:firstLine="0"/>', '', 'Standard', 'Standard') +
      st('Titel', 'Title', '<w:jc w:val="center"/><w:spacing w:before="2400" w:after="480"/><w:ind w:firstLine="0"/>', '<w:sz w:val="56"/>', 'Standard') +
      st('Untertitel', 'Subtitle', '<w:jc w:val="center"/><w:spacing w:after="960"/><w:ind w:firstLine="0"/>', '<w:i/><w:sz w:val="30"/>', 'Standard') +
      st('Autor', 'Autor', '<w:jc w:val="center"/><w:ind w:firstLine="0"/>', '<w:sz w:val="30"/>', 'Standard') +
      st('berschrift1', 'heading 1', '<w:keepNext/><w:pageBreakBefore/><w:jc w:val="center"/><w:spacing w:before="1440" w:after="720"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="0"/>', '<w:sz w:val="40"/>', 'Standard', 'Erstabsatz') +
      st('berschrift2', 'heading 2', '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="360" w:after="240"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="26"/>', 'Standard', 'Erstabsatz') +
      st('berschrift3', 'heading 3', '<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="2"/>', '<w:b/>', 'Standard', 'Erstabsatz') +
      st('Zitat', 'Quote', '<w:ind w:left="567" w:right="567" w:firstLine="0"/><w:spacing w:before="120" w:after="120"/>', '', 'Standard') +
      st('Szene', 'Szenentrenner', '<w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/><w:ind w:firstLine="0"/>', '', 'Standard', 'Erstabsatz') +
      st('Impressum', 'Impressum', '<w:jc w:val="left"/><w:ind w:firstLine="0"/>', '<w:sz w:val="20"/>', 'Standard') +
      '<w:style w:type="paragraph" w:styleId="Kommentartext"><w:name w:val="annotation text"/><w:basedOn w:val="Standard"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="left"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Kommentarzeichen"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>' +
      '</w:styles>';
  }

  function buildDocx(bookIn, fflate, now) {
    const book = prepare(bookIn);
    const body = [];
    body.push(wPara('Titel', '<w:r>' + wText(book.title || 'Ohne Titel') + '</w:r>'));
    if (book.subtitle) body.push(wPara('Untertitel', '<w:r>' + wText(book.subtitle) + '</w:r>'));
    if (book.author) body.push(wPara('Autor', '<w:r>' + wText(book.author) + '</w:r>'));
    const imp = ['© ' + (book.year || new Date().getFullYear()) + ' ' + (book.author || ''), 'Alle Rechte vorbehalten.', book.isbn ? 'ISBN ' + book.isbn : '', ...String(book.impressum || '').split('\n')].filter(x => x && x.trim());
    imp.forEach((l, i) => body.push(wPara('Impressum', '<w:r>' + wText(l) + '</w:r>', i === 0 ? '<w:pageBreakBefore/>' : '')));
    if (book.widmung && book.widmung.trim()) body.push(wPara('Szene', '<w:r><w:rPr><w:i/></w:rPr>' + wText(book.widmung.trim()) + '</w:r>', '<w:pageBreakBefore/>'));
    const coms = [];
    const comId = (k, prefix) => { const id = coms.length; coms.push({ id, k, prefix: prefix || '' }); return id; };
    book.chapters.forEach((c, ci) => {
      const kom = book.kommentare ? anchorComments(c.blocks, bookIn.chapters[ci].kommentare) : { per: new Map(), lost: [] };
      const lostMarks = kom.lost.map(k => ({ s: 0, e: (c.title || '').length, id: comId(k, 'Stelle nicht mehr gefunden: «' + k.quote + '»\n') }));
      body.push(wPara('berschrift1', wRunsC([{ t: c.title || '', s: 'r' }], lostMarks)));
      let first = true;
      c.blocks.forEach((b, bi) => {
        const marks = (kom.per.get(bi) || []).map(x => ({ s: x.s, e: x.e, id: comId(x.k) }));
        if (b.type === 'scene') { body.push(wPara('Szene', '<w:r>' + wText('* * *') + '</w:r>')); first = true; return; }
        if (b.type === 'h2' || b.type === 'h3') { body.push(wPara(b.type === 'h2' ? 'berschrift2' : 'berschrift3', wRunsC(b.runs, marks))); first = true; return; }
        if (b.type === 'quote') { body.push(wPara('Zitat', wRunsC(b.runs, marks))); first = true; return; }
        body.push(wPara(first ? 'Erstabsatz' : 'Standard', wRunsC(b.runs, marks))); first = false;
      });
    });
    const t = utcStamp(now || new Date());
    const comXml = coms.length ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:comments ' + W + '>' + coms.map(c => {
      const who = c.k.quelle === 'lektorat' ? 'Lektorat (KI-Vorschlag)' : (book.author || 'Autor');
      const ini = who.split(/\s+/).map(w => w[0] || '').join('').slice(0, 3);
      return '<w:comment w:id="' + c.id + '" w:author="' + xml(who) + '" w:date="' + utcStamp(new Date(c.k.ts || now || Date.now())) + '" w:initials="' + xml(ini) + '">' +
        (c.prefix + c.k.text).split('\n').map((l, i) => '<w:p><w:pPr><w:pStyle w:val="Kommentartext"/></w:pPr>' + (i === 0 ? '<w:r><w:rPr><w:rStyle w:val="Kommentarzeichen"/></w:rPr><w:annotationRef/></w:r>' : '') + '<w:r>' + wText(l) + '</w:r></w:p>').join('') + '</w:comment>';
    }).join('') + '</w:comments>' : '';
    const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + W + '><w:body>' + body.join('') + sect + '</w:body></w:document>';
    const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      (comXml ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : '') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>';
    const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      (comXml ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>' : '') + '</Relationships>';
    const settings = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings ' + W + '><w:defaultTabStop w:val="709"/><w:autoHyphenation/><w:characterSpacingControl w:val="doNotCompress"/></w:settings>';
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xml(book.title) + '</dc:title><dc:creator>' + xml(book.author || '') + '</dc:creator><dc:language>' + book.lang + '</dc:language>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + t + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + t + '</dcterms:modified></cp:coreProperties>';
    const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Wortwerk</Application></Properties>';
    const z = { '[Content_Types].xml': enc(ct), '_rels/.rels': enc(rels), 'word/document.xml': enc(doc), 'word/styles.xml': enc(stylesXml(book.font)),
      'word/settings.xml': enc(settings), 'word/_rels/document.xml.rels': enc(docRels), 'docProps/core.xml': enc(core), 'docProps/app.xml': enc(app) };
    if (comXml) z['word/comments.xml'] = enc(comXml);
    return fflate.zipSync(z, { level: 6, mtime: now || new Date() });
  }

  const api = { buildEpub, buildDocx, uuid, xml, CSS, anchorComments, wRunsC };
  root.WWExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

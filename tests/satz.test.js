/* Tests für den Buchsatz mit echten Schriftmetriken (pdf-lib + fontkit) und echter Trennung. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../js/satz.js');
const PDFLib = require('../vendor/pdf-lib.min.js'), fontkit = require('../vendor/fontkit.umd.min.js');
const createHyphenator = require('../vendor/hyphen.js'), pat = require('../vendor/hyphen-de-1996.js');

async function env() {
  const doc = await PDFLib.PDFDocument.create(); doc.registerFontkit(fontkit);
  const f = {}, raw = {};
  for (const [k, file] of Object.entries({ r: '400-normal', i: '400-italic', b: '600-normal', bi: '600-italic' })) {
    const buf = fs.readFileSync(path.join(__dirname, '../fonts/Literata-' + file + '.ttf'));
    f[k] = await doc.embedFont(buf, { subset: false, features: S.FEATURES }); raw[k] = fontkit.create(buf);
  }
  const cache = new Map();
  const measure = (t, s, sz) => { const k = s + t; let w = cache.get(k); if (w == null) { w = f[s].widthOfTextAtSize(t, 1); cache.set(k, w); } return w * sz; };
  return { measure, hyph: createHyphenator(pat), hasGlyph: (ch, s) => raw[s || 'r'].hasGlyphForCodePoint(ch.codePointAt(0)), fonts: f, doc };
}
const P = 'Damals, im Sommer 1998, zog ich nach Zürich, und mein Bruder Marco half mir beim Umzug in die kleine Wohnung an der Langstrasse, wo ich die nächsten Jahre verbringen sollte. «Du schaffst das», sagte er, aber ich glaubte ihm nicht. Die Selbsthilfegruppe kam erst viel später, nach der Entzugsklinik und den Nächten, an die ich mich kaum erinnere.';

test('HTML aus dem Editor wird zu Blöcken mit Auszeichnung', () => {
  const b = S.htmlToBlocks('<h2>Teil&nbsp;1</h2><p>Er sagte <em>nichts</em> &amp; ging.</p><p></p><hr class="scene"><blockquote>Zitat <strong>fett</strong></blockquote><p>Ende<br>Zeile</p>');
  assert.deepEqual(b.map(x => x.type), ['h2', 'p', 'scene', 'quote', 'p']);
  assert.deepEqual(b[1].runs, [{ t: 'Er sagte ', s: 'r' }, { t: 'nichts', s: 'i' }, { t: ' & ging.', s: 'r' }]);
  assert.equal(b[3].runs[1].s, 'b');
  assert.equal(b[4].runs[0].t, 'Ende Zeile');
});

test('Trennstellen: mindestens 2 Zeichen links, 3 rechts, keine Abkürzungen', async () => {
  const e = await env();
  const pts = [...S.breakPoints('Selbsthilfegruppe,', e.hyph)];
  assert.ok(pts.length >= 3);
  assert.ok(pts.every(p => p >= 2 && 'Selbsthilfegruppe'.length - p >= 3));
  assert.equal(S.breakPoints('UNESCO-Bericht', e.hyph).has(2), false);
  assert.ok(S.breakPoints('Ver­antwortung', null).has(3), 'weiche Trennung des Autors');
});

test('Blocksatz: alle Zeilen ausser der letzten exakt auf Satzbreite, keine überlangen', async () => {
  const e = await env();
  const width = 260, size = 10.5;
  const res = S.setParagraph([{ t: P, s: 'r' }], { width, measure: (t, s) => e.measure(t, s, size), space: e.measure(' ', 'r', size), hyph: e.hyph, indent: 0 });
  assert.ok(res.lines.length >= 6);
  for (const l of res.lines.slice(0, -1)) {
    const last = l.parts[l.parts.length - 1];
    const right = last.x + e.measure(last.t, last.s, size);
    assert.ok(Math.abs(right - width) < 0.05, 'Zeile endet bei ' + right);
    assert.ok(!l.over);
  }
  const text = res.lines.map(l => l.parts.map(p => p.t).join(' ')).join(' ');
  assert.ok(text.replace(/- /g, '').replace(/\s+/g, ' ').includes('Selbsthilfegruppe kam erst'), 'Text vollständig, Trennstriche nur am Zeilenende');
});

test('Gedankenstrich beginnt keine Zeile', async () => {
  const e = await env();
  const t = 'Ich wusste es – und doch – wieder und wieder – fing ich an – trank – schwieg – und log.';
  for (const width of [80, 95, 110, 125, 140]) {
    const res = S.setParagraph([{ t, s: 'r' }], { width, measure: (x, s) => e.measure(x, s, 10), space: e.measure(' ', 'r', 10), hyph: e.hyph });
    for (const l of res.lines) assert.notEqual(l.parts[0].t.trim()[0], '–', 'Breite ' + width);
  }
});

test('Ganzes Buch: Titelei, rechte Kapitelanfänge, Seitenzahlen, Inhaltsverzeichnis, Regeln', async () => {
  const e = await env();
  const chapters = Array.from({ length: 4 }, (_, i) => ({ title: 'Kapitel über ' + ['Kindheit', 'Zürich', 'den Absturz', 'den Neuanfang'][i],
    blocks: S.htmlToBlocks(Array.from({ length: 14 + i * 5 }, (_, k) => k === 6 ? '<hr class="scene">' : k === 9 ? '<h2>Zwischentitel</h2>' : '<p>' + P + '</p>').join('')) }));
  const r = S.layoutBook({ title: 'Mein Weg', subtitle: 'Eine Geschichte', author: 'A. Autor', chapters }, { format: '125x205', widmung: 'Für alle, die weitermachen.' }, e);
  const starts = r.pages.filter(p => p.kind === 'kapitelstart');
  assert.equal(starts.length, 4);
  assert.ok(starts.every(p => p.no % 2 === 1), 'Kapitel beginnen rechts');
  assert.deepEqual(r.toc.map(t => t.page), starts.map(p => p.no));
  const toc = r.pages.find(p => p.kind === 'inhalt');
  assert.ok(toc.items.some(i => i.t === String(starts[2].no)), 'Seitenzahl im Inhaltsverzeichnis');
  const body = r.pages.filter(p => p.kind === 'text');
  assert.ok(body.every(p => p.items.some(i => i.seitenzahl)), 'Seitenzahlen auf Textseiten');
  assert.ok(r.pages.filter(p => p.kind === 'leer').every(p => p.items.length === 0), 'Vakatseiten leer');
  assert.ok(r.pages.filter(p => p.kind === 'text').every(p => p.items.some(i => i.kolumne)));
  const { nLines, firstBase, lead, H, bottom } = r.geo;
  for (const p of r.pages) for (const it of p.items) if (!it.seitenzahl && !it.kolumne) assert.ok(it.y <= firstBase + (nLines - 1) * lead + 0.01 && it.y < H - bottom + 1, 'Text im Satzspiegel');
  assert.equal(r.report.ueberlang, 0);
  assert.deepEqual(r.report.fehlendeZeichen, []);
  // Jeder über eine Seite hinweg umbrochene Absatz hat auf beiden Seiten mindestens zwei Zeilen
  let split = 0;
  for (const p of r.pages) {
    const byPid = new Map();
    p.absatz.forEach(([pid, i, n]) => { const e = byPid.get(pid) || { min: i, max: i, n }; e.min = Math.min(e.min, i); e.max = Math.max(e.max, i); byPid.set(pid, e); });
    for (const [pid, e] of byPid) if (e.min > 0 || e.max < e.n - 1) { split++; assert.ok(e.max - e.min + 1 >= 2, 'Absatz ' + pid + ' auf Seite ' + p.no + ' mit nur einer Zeile'); }
  }
  assert.ok(split > 3, 'Test deckt Seitenumbrüche in Absätzen ab');
});

test('PDF wird erzeugt und ist gültig lesbar', async () => {
  const e = await env();
  const r = S.layoutBook({ title: 'Test', author: 'X', chapters: [{ title: 'Eins', blocks: S.htmlToBlocks('<p>' + P + '</p>') }] }, { format: '120x190' }, e);
  for (const p of r.pages) {
    const page = e.doc.addPage([r.geo.W, r.geo.H]);
    for (const it of p.items) page.drawText(it.t, { x: it.x, y: r.geo.H - it.y, size: it.size, font: e.fonts[it.s] });
  }
  const bytes = await e.doc.save();
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  const again = await PDFLib.PDFDocument.load(bytes);
  assert.equal(again.getPageCount(), r.pages.length);
  assert.ok(Math.abs(again.getPage(0).getWidth() - 120 * S.MM) < 0.01);
});

test('PDF: Text Zeichen für Zeichen korrekt und alle Glyphen sichtbar gezeichnet (beide Schriften)', async t => {
  const { execFileSync } = require('child_process');
  try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch (e) { t.skip('pdftotext nicht installiert'); return; }
  const os = require('os');
  const src = 'Er hat es geschafft, «schaffst du das?», fragte sie. Office, Affe, Auflage, fünfzig Äpfel, Öl und Übermut – ‹so› ist es… 1998 bis 2005.';
  for (const fam of ['Literata', 'EBGaramond']) {
    const bytes = {}, kit = {};
    for (const [k, file] of Object.entries({ r: '400-normal', i: '400-italic', b: '600-normal', bi: '600-italic' })) { bytes[k] = fs.readFileSync(path.join(__dirname, '../fonts/' + fam + '-' + file + '.ttf')); kit[k] = fontkit.create(bytes[k]); }
    const measure = (x, s, sz) => { let a = 0; for (const g of kit[s].layout(x, S.FEATURES).glyphs) a += g.advanceWidth; return a / kit[s].unitsPerEm * sz; };
    const L = S.layoutBook({ title: 'T', author: 'A', chapters: [{ title: 'Eins', blocks: [{ type: 'p', runs: [{ t: src, s: 'r' }] }] }] },
      { format: '120x190', schmutztitel: false, titelseite: false, inhalt: false, trennung: false, kolumnentitel: false }, { measure, hyph: null });
    const pdf = await S.renderPdf(L, { PDFLib, fontkit }, bytes, { title: 'T' });
    const file = path.join(os.tmpdir(), 'ww-' + fam + '.pdf'); fs.writeFileSync(file, pdf);
    const text = execFileSync('pdftotext', ['-raw', file, '-']).toString('utf8');
    const norm = x => x.replace(/\s+/g, ' ').trim();
    assert.ok(norm(text).includes(norm(src)), fam + ': ' + norm(text));
    ink[fam] = inkOf(execFileSync('pdftoppm', ['-r', '100', '-gray', '-f', '1', '-l', '1', file]));
  }
  // Sichtprüfung: fehlende Glyphen zeigen sich als viel weniger Druckfarbe (Textschicht allein beweist nichts)
  const ratio = ink.EBGaramond / ink.Literata;
  assert.ok(ratio > 0.5 && ratio < 1.6, 'Farbmenge Garamond/Literata = ' + ratio.toFixed(2));
  assert.ok(ink.Literata > 2000, 'Literata gezeichnet: ' + ink.Literata);
});

const ink = {};
function inkOf(pgm) { // P5-Graustufenbild: Anzahl dunkler Pixel
  let i = 0, fields = [];
  while (fields.length < 4) { while (pgm[i] === 0x20 || pgm[i] === 0x0a) i++; if (pgm[i] === 0x23) { while (pgm[i] !== 0x0a) i++; continue; } let s = ''; while (pgm[i] !== 0x20 && pgm[i] !== 0x0a) s += String.fromCharCode(pgm[i++]); fields.push(s); }
  i++;
  let n = 0; for (; i < pgm.length; i++) if (pgm[i] < 128) n++;
  return n;
}

test('Grosses Manuskript: 150 000 Wörter in 60 Kapiteln setzen', async () => {
  const e = await env();
  const para = P.split(' ').length;
  const per = Math.ceil(150000 / 60 / para);
  const chapters = Array.from({ length: 60 }, (_, i) => ({ title: 'Kapitel ' + (i + 1), blocks: Array.from({ length: per }, (_, k) => ({ type: 'p', runs: [{ t: P.replace('1998', String(1950 + k % 70)), s: 'r' }] })) }));
  const t0 = Date.now();
  const r = S.layoutBook({ title: 'Gross', author: 'A', chapters }, { format: '125x205' }, e);
  const ms = Date.now() - t0;
  const words = chapters.length * per * para;
  console.log('     ' + words + ' Wörter, ' + r.pages.length + ' Seiten in ' + ms + ' ms');
  assert.ok(words >= 150000);
  assert.ok(r.pages.length > 400);
  assert.equal(r.report.ueberlang, 0);
  assert.ok(ms < 60000, 'Dauer ' + ms + ' ms');
});

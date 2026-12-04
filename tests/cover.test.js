/* Umschlag: ISBN, EAN-13 (unabhängig gelesen aus dem gerasterten PDF), Geometrie mit Rücken und Beschnitt, PDF-Boxen. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const CV = require('../js/cover.js');
const PDFLib = require('../vendor/pdf-lib.min.js'), fontkit = require('../vendor/fontkit.umd.min.js');

const FEAT = { liga: false, clig: false, calt: false, dlig: false, kern: false, rlig: false };
const font = f => fs.readFileSync(path.join(__dirname, '../fonts/' + f + '.ttf'));
const kits = {
  r: fontkit.create(font('Literata-400-normal')), i: fontkit.create(font('Literata-400-italic')),
  b: fontkit.create(font('Literata-600-normal')), bi: fontkit.create(font('Literata-600-italic')), sans: fontkit.create(font('InstrumentSans-400-normal'))
};
const adv = (k, t, size) => { let a = 0; for (const g of k.layout(t, FEAT).glyphs) a += g.advanceWidth; return a / k.unitsPerEm * size; };
const env = { measure: (t, s, size) => adv(kits[s] || kits.r, t, size), sans: (t, s, size) => adv(kits.sans, t, size) };
const fonts = { main: { r: font('Literata-400-normal'), i: font('Literata-400-italic'), b: font('Literata-600-normal'), bi: font('Literata-600-italic') }, sans: { r: font('InstrumentSans-400-normal') } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ww-cover-'));
const has = cmd => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch (e) { return false; } };

test('ISBN: Prüfziffer, ISBN-10-Umrechnung, verständliche Fehler', () => {
  assert.deepEqual(CV.isbn('978-3-16-148410-0'), { ok: true, digits: '9783161484100', anzeige: '978-3-16-148410-0' });
  assert.equal(CV.isbn('ISBN 9783161484100').anzeige, '9783161484100');
  const ten = CV.isbn('3-16-148410-X');
  assert.equal(ten.ok, true); assert.equal(ten.digits, '9783161484100'); assert.equal(ten.von10, true);
  assert.match(CV.isbn('978-3-16-148410-1').error, /Prüfziffer stimmt nicht \(erwartet wäre 0\)/);
  assert.match(CV.isbn('3-16-148410-1').error, /zehnstellig/);
  assert.match(CV.isbn('123-4-56-789012-8').error, /978 oder 979/);
  assert.match(CV.isbn('97831614841').error, /13 Ziffern/);
  assert.equal(CV.isbn('').leer, true);
  assert.equal(CV.eanCheck('400638133393'), 1, 'bekanntes Beispiel 4006381333931');
});

/* Unabhängiger Leser: Breitenfolgen nach GS1 (Zeichensatz A als Strich-Lücke-Breiten), nicht die Bit-Tabellen des Programms */
const WID = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const FIRST = { AAAAAA: 0, AABABB: 1, AABBAB: 2, AABBBA: 3, ABAABB: 4, ABBAAB: 5, ABBBAA: 6, ABABAB: 7, ABABBA: 8, ABBABA: 9 };
function decodeRuns(runs) { // runs: Breiten in Modulen, beginnend mit dem ersten Strich
  const r = runs.slice();
  assert.deepEqual(r.slice(0, 3), [1, 1, 1], 'Startzeichen');
  let i = 3, par = '', ds = '';
  for (let k = 0; k < 6; k++, i += 4) {
    const w = r.slice(i, i + 4).join(''), a = WID.indexOf(w), b = WID.indexOf(w.split('').reverse().join(''));
    if (a >= 0) { par += 'A'; ds += a; } else if (b >= 0) { par += 'B'; ds += b; } else throw new Error('unlesbar links ' + w);
  }
  assert.deepEqual(r.slice(i, i + 5), [1, 1, 1, 1, 1], 'Mittelzeichen'); i += 5;
  for (let k = 0; k < 6; k++, i += 4) { const a = WID.indexOf(r.slice(i, i + 4).join('')); if (a < 0) throw new Error('unlesbar rechts'); ds += a; }
  assert.deepEqual(r.slice(i, i + 3), [1, 1, 1], 'Endzeichen');
  assert.ok(par in FIRST, 'Paritätsmuster ' + par);
  return FIRST[par] + ds;
}

test('EAN-13: 95 Module, Bitfolge liest sich mit unabhängigem Leser zurück', () => {
  for (const d of ['9783161484100', '4006381333931', '9790260000438', '9781234567897']) {
    const bits = CV.eanBits(d);
    assert.equal(bits.length, 95);
    const runs = []; let cur = bits[0], n = 0;
    for (const c of bits) { if (c === cur) n++; else { runs.push(n); cur = c; n = 1; } } runs.push(n);
    assert.equal(decodeRuns(runs), d);
  }
});

test('Geometrie: Gesamtbreite = 2 × Beschnitt + 2 × Breite + Rücken; Vorder- und Rückseite liegen richtig', () => {
  const cfg = Object.assign(CV.defaults({ title: 'Der lange Weg zurück', author: 'Andrea Muster' }), { ruecken: 14.2, beschnitt: 3, isbn: '978-3-16-148410-0', klappentext: 'Ein Buch über Sucht und den Weg hinaus.' });
  const s = CV.buildScene(cfg, { w: 125, h: 205 }, env, null, 'druck');
  assert.equal(s.W, 2 * 3 + 2 * 125 + 14.2); assert.equal(s.H, 211);
  assert.deepEqual(s.trim.front, { x: 3 + 125 + 14.2, y: 3, w: 125, h: 205 });
  assert.deepEqual(s.trim.spine, { x: 128, y: 3, w: 14.2, h: 205 });
  // jede Fläche reicht bis in den Beschnitt; Hintergründe decken die ganze Breite ohne Lücke
  const bg = s.items.filter(i => i.type === 'rect' && i.h === s.H).sort((a, b) => a.x - b.x);
  let x = 0; for (const r of bg) { assert.ok(r.x <= x + 1e-9, 'Lücke bei ' + x); x = Math.max(x, r.x + r.w); }
  assert.ok(Math.abs(x - s.W) < 1e-9);
  // Text der Vorderseite im Sicherheitsabstand; Rückentitel gedreht und innerhalb des Rückens
  const front = s.items.filter(i => i.type === 'text' && i.x > s.trim.front.x - 1 && !i.rot);
  assert.ok(front.length >= 2);
  for (const t of front) { assert.ok(t.x >= s.trim.front.x + s.safe - 0.01, t.t); assert.ok(t.x + t.w <= s.trim.front.x + 125 - s.safe + 0.01, t.t); }
  const spine = s.items.filter(i => i.type === 'text' && i.rot);
  assert.equal(spine.length, 2);
  for (const t of spine) { assert.equal(t.rot, -90); assert.ok(t.x > 128 && t.x < 142.2); assert.ok(t.y <= 3 + 205 - 9.99 && t.y - t.w >= 3 + 9.99, 'Rückentext im Endformat'); }
  // Strichcode auf der Rückseite, im Sicherheitsabstand
  const white = s.items.find(i => i.type === 'rect' && i.fill === '#ffffff');
  assert.ok(white.x >= 3 + s.safe - 0.01 && white.x + white.w <= 3 + 125 - s.safe + 0.01);
  assert.ok(s.report.some(r => r[0] === 'ok' && /EAN-13/.test(r[1])));
  // Rückenlauf umkehrbar
  const down = CV.buildScene(Object.assign({}, cfg, { ruecklauf: 'oben-unten' }), { w: 125, h: 205 }, env, null, 'druck');
  assert.ok(down.items.filter(i => i.rot).every(i => i.rot === 90));
});

test('Hinweise: fehlende Rückenbreite, schmaler Rücken, ungültige ISBN, zu langer Klappentext, Bildauflösung', () => {
  const base = CV.defaults({ title: 'T', author: 'A' });
  const r1 = CV.buildScene(base, { w: 125, h: 205 }, env, null, 'druck').report;
  assert.ok(r1.some(r => r[0] === 'bad' && /Rückenbreite fehlt/.test(r[1])));
  assert.ok(r1.some(r => /Ohne ISBN kein Strichcode/.test(r[1])));
  const r2 = CV.buildScene(Object.assign({}, base, { ruecken: 4, isbn: '978-3-16-148410-9' }), { w: 125, h: 205 }, env, null, 'druck');
  assert.ok(r2.report.some(r => /schmaler als 6 mm/.test(r[1])));
  assert.ok(r2.report.some(r => r[0] === 'bad' && /ISBN: Die Prüfziffer/.test(r[1])));
  assert.equal(r2.items.filter(i => i.rot).length, 0);
  const lang = Array(260).fill('Dieser Satz ist ein langer Klappentext über das Leben.').join(' ');
  const r3 = CV.buildScene(Object.assign({}, base, { ruecken: 10, klappentext: lang }), { w: 125, h: 205 }, env, null, 'druck').report;
  assert.ok(r3.some(r => r[0] === 'bad' && /passen auch in kleiner Schrift/.test(r[1])));
  const r4 = CV.buildScene(Object.assign({}, base, { vorlage: 'bild', ruecken: 10 }), { w: 125, h: 205 }, env, { iw: 900, ih: 1400 }, 'druck').report;
  assert.ok(r4.some(r => r[0] === 'bad' && /etwa 1\d\d dpi/.test(r[1])), JSON.stringify(r4));
  const r5 = CV.buildScene(Object.assign({}, base, { vorlage: 'bild', ruecken: 10 }), { w: 125, h: 205 }, env, { iw: 2000, ih: 3000 }, 'druck').report;
  assert.ok(r5.some(r => r[0] === 'ok' && /dpi/.test(r[1])));
  // Titel passt nicht
  const r6 = CV.buildScene(Object.assign({}, base, { titel: Array(40).fill('Wort').join(' ') }), { w: 125, h: 205 }, env, null, 'ebook').report;
  assert.ok(r6.some(r => /Titel ist für die Vorderseite zu lang/.test(r[1])));
});

test('E-Book-Szene: nur Vorderseite ohne Beschnitt, alle Vorlagen erzeugen gültiges SVG', () => {
  for (const v of Object.keys(CV.VORLAGEN)) {
    const s = CV.buildScene(Object.assign(CV.defaults({ title: 'Der lange Weg <zurück> & weiter', subtitle: 'Eine Geschichte', author: 'Andrea Muster' }), { vorlage: v }), { w: 125, h: 205 }, env, { iw: 2000, ih: 3000 }, 'ebook');
    assert.equal(s.W, 125); assert.equal(s.H, 205);
    const svg = CV.toSvg(s, { image: 'data:image/jpeg;base64,AAAA', guides: true });
    const f = path.join(tmp, v + '.svg'); fs.writeFileSync(f, svg);
    if (has('xmllint')) execFileSync('xmllint', ['--noout', f]);
    assert.match(svg, /&lt;zurück&gt;/); assert.match(svg, /&amp;/); assert.doesNotMatch(svg, /<zurück>/);
    if (v !== 'klassisch') assert.match(svg, /<image clip-path=/);
  }
});

test('Druck-PDF: Seitengrösse, TrimBox/BleedBox, Schriften eingebettet, Text und Strichcode lesbar', async () => {
  const cfg = Object.assign(CV.defaults({ title: 'Der lange Weg zurück', subtitle: 'Eine Geschichte', author: 'Andrea Muster' }), {
    vorlage: 'bild', ruecken: 14, isbn: '978-3-16-148410-0', klappentext: 'Ein Buch über Sucht, Rückfall und den Weg hinaus.', bio: 'Andrea Muster lebt in Zürich.' });
  const jpg = fs.readFileSync(path.join(__dirname, 'fixtures/cover.jpg'));
  const s = CV.buildScene(cfg, { w: 125, h: 205 }, env, { iw: 1200, ih: 1800 }, 'druck');
  for (const marks of [false, true]) {
    const bytes = await CV.renderPdf(s, { PDFLib, fontkit }, fonts, { bytes: jpg, type: 'image/jpeg' }, { title: 'Der lange Weg zurück', author: 'Andrea Muster', schnittmarken: marks });
    const file = path.join(tmp, 'umschlag' + (marks ? '-marken' : '') + '.pdf'); fs.writeFileSync(file, bytes);
    const doc = await PDFLib.PDFDocument.load(bytes);
    const p = doc.getPage(0), MM = 72 / 25.4, o = marks ? 10 : 0;
    const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, a + ' ≠ ' + b);
    near(p.getWidth(), (s.W + 2 * o) * MM); near(p.getHeight(), (s.H + 2 * o) * MM);
    const tb = p.getTrimBox(), bb = p.getBleedBox();
    near(tb.width, (2 * 125 + 14) * MM); near(tb.height, 205 * MM); near(tb.x, (3 + o) * MM);
    near(bb.width, s.W * MM); near(bb.x, o * MM);
    const raw = Buffer.from(bytes).toString('latin1');
    assert.ok((raw.match(/\/FontFile2/g) || []).length >= 3, 'Schriften eingebettet');
    assert.match(raw, /\/Subtype \/Image/);
    if (has('pdftotext')) {
      const txt = execFileSync('pdftotext', ['-layout', file, '-']).toString();
      for (const w of ['Der lange Weg', 'Andrea Muster', 'Ein Buch über Sucht', 'ISBN 978-3-16-148410-0', 'lebt in Zürich']) assert.ok(txt.includes(w), 'fehlt: ' + w + '\n' + txt);
    }
  }
  if (!has('pdftoppm')) return;
  // Strichcode aus dem gerasterten PDF lesen: eine Bildzeile quer durch die Balken abtasten
  const dpi = 1200, file = path.join(tmp, 'umschlag.pdf');
  const white = s.items.find(i => i.type === 'rect' && i.fill === '#ffffff');
  const MMpx = dpi / 25.4, x0 = Math.floor(white.x * MMpx), y = Math.round((white.y + 12) * MMpx);
  const pgm = execFileSync('pdftoppm', ['-r', String(dpi), '-gray', '-x', String(x0), '-y', String(y), '-W', String(Math.ceil(white.w * MMpx)), '-H', '1', file]);
  const hdr = pgm.toString('latin1').match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
  const row = pgm.subarray(hdr[0].length);
  const runs = []; let cur = null, n = 0;
  for (const v of row) { const d = v < 128; if (cur === null && !d) continue; if (d === cur) n++; else { if (cur !== null) runs.push(n); cur = d; n = 1; } }
  if (cur) runs.push(n);
  const mod = 0.33 * 0.9 * MMpx;
  const modules = runs.map(r => Math.round(r / mod));
  assert.equal(modules.reduce((a, b) => a + b, 0), 95, 'Breite des Codes in Modulen: ' + modules.join(','));
  assert.equal(decodeRuns(modules), '9783161484100');
});

test('Rückenschätzung ist nur ein Anhaltspunkt und steigt mit der Seitenzahl', () => {
  assert.equal(CV.schaetzeRuecken(300), 16);
  assert.ok(CV.schaetzeRuecken(120) < CV.schaetzeRuecken(400));
});

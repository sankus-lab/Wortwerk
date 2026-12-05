/* EPUB- und DOCX-Export: Struktur und Gültigkeit mit unabhängigen Werkzeugen (unzip, xmllint, python-docx, LibreOffice). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
require('../js/satz.js');
const E = require('../js/export.js');
const fflate = require('../vendor/fflate.min.js');

const has = cmd => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
const book = {
  title: 'Der lange Weg <zurück> & weiter', subtitle: 'Eine Geschichte', author: 'Andrea Muster', year: 2026, isbn: '978-3-16-148410-0',
  impressum: 'Lektorat: Wortwerk\nUmschlag: eigene Gestaltung', widmung: 'Für alle, die wieder aufstehen.', font: 'Literata',
  chapters: [
    { title: 'Ankunft', html: '<p>Im Sommer 1998 zog ich nach Zürich. «Du schaffst das», sagte er.</p><p>Ich wusste es <em>nicht</em> &amp; schwieg.</p><hr class="scene"><p>Später.</p>' },
    { title: 'Absturz & Neubeginn', html: '<h2>Der Winter</h2><p>Kalt.</p><blockquote>Gott, gib mir die Gelassenheit.</blockquote><blockquote>Zweite Zeile.</blockquote><p><strong>Fett</strong> und <b><i>beides</i></b>.</p>' }
  ]
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ww-exp-'));

test('EPUB 3: Zip-Aufbau, Pflichtdateien, Metadaten, gültiges XML', () => {
  const bytes = E.buildEpub(Object.assign({}, book, { cover: { bytes: fs.readFileSync(path.join(__dirname, 'fixtures/cover.jpg')), type: 'image/jpeg' } }), fflate, new Date('2026-12-04T10:00:00Z'));
  const file = path.join(tmp, 'buch.epub'); fs.writeFileSync(file, bytes);
  // mimetype als erster Eintrag, unkomprimiert, ohne Zusatzfeld (Bytes 26-29 des lokalen Kopfes)
  assert.equal(Buffer.from(bytes.slice(30, 38)).toString(), 'mimetype');
  assert.equal(Buffer.from(bytes.slice(38, 58)).toString(), 'application/epub+zip');
  assert.equal(bytes[8] | (bytes[9] << 8), 0, 'Methode: gespeichert');
  assert.equal(bytes[28] | (bytes[29] << 8), 0, 'kein Zusatzfeld');
  const files = fflate.unzipSync(bytes);
  for (const f of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/buch.css', 'OEBPS/kapitel-001.xhtml', 'OEBPS/kapitel-002.xhtml', 'OEBPS/umschlag.xhtml', 'OEBPS/bilder/umschlag.jpg']) assert.ok(files[f], f);
  const opf = Buffer.from(files['OEBPS/content.opf']).toString();
  assert.match(opf, /<dc:identifier id="uid">urn:uuid:[0-9a-f-]{36}<\/dc:identifier>/);
  assert.match(opf, /<meta property="dcterms:modified">2026-12-04T10:00:00Z<\/meta>/);
  assert.match(opf, /<dc:language>de-CH<\/dc:language>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(opf, /properties="nav"/);
  // jede Manifest-Datei existiert, jedes Spine-Element steht im Manifest
  const ids = new Set([...opf.matchAll(/<item id="([^"]+)" href="([^"]+)"/g)].map(m => { assert.ok(files['OEBPS/' + m[2]], 'fehlt ' + m[2]); return m[1]; }));
  for (const m of opf.matchAll(/<itemref idref="([^"]+)"/g)) assert.ok(ids.has(m[1]), m[1]);
  const xmlFiles = Object.keys(files).filter(f => /\.(xml|opf|xhtml)$/.test(f));
  if (has('xmllint')) {
    const dir = path.join(tmp, 'epub');
    for (const f of xmlFiles) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, files[f]); }
    execFileSync('xmllint', ['--noout', ...xmlFiles.map(f => path.join(dir, f))]); // wirft bei ungültigem XML
  }
  const k1 = Buffer.from(files['OEBPS/kapitel-001.xhtml']).toString();
  assert.match(k1, /<em>nicht<\/em> &amp; schwieg/);
  assert.match(k1, /<hr class="szene"\/>/);
  assert.match(Buffer.from(files['OEBPS/titel.xhtml']).toString(), /Der lange Weg &lt;zurück&gt; &amp; weiter/);
  const k2 = Buffer.from(files['OEBPS/kapitel-002.xhtml']).toString();
  assert.equal((k2.match(/<blockquote>/g) || []).length, 1, 'aufeinanderfolgende Zitate in einem blockquote');
  assert.match(k2, /<strong><em>beides<\/em><\/strong>/);
});

test('DOCX: öffnet in python-docx und LibreOffice, Inhalt und Formate stimmen', t => {
  const bytes = E.buildDocx(book, fflate);
  const file = path.join(tmp, 'buch.docx'); fs.writeFileSync(file, bytes);
  const files = fflate.unzipSync(bytes);
  if (has('xmllint')) {
    const dir = path.join(tmp, 'docx');
    for (const f of Object.keys(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, files[f]); }
    execFileSync('xmllint', ['--noout', ...Object.keys(files).map(f => path.join(dir, f))]);
  }
  let py = null;
  try { py = execFileSync('python3', ['-c', `
import docx, json, sys
d = docx.Document(sys.argv[1])
print(json.dumps([[p.style.name, p.text, [bool(r.italic) for r in p.runs], [bool(r.bold) for r in p.runs]] for p in d.paragraphs], ensure_ascii=False))
`, file]).toString(); } catch (e) { if (/No module named/.test(String(e.stderr))) { t.skip('python-docx fehlt'); return; } throw e; }
  const paras = JSON.parse(py);
  const texts = paras.map(p => p[1]);
  assert.equal(texts[0], book.title);
  assert.ok(texts.includes('Ankunft') && texts.includes('Absturz & Neubeginn'));
  const h = paras.find(p => p[1] === 'Ankunft'); assert.equal(h[0], 'Heading 1');
  const it = paras.find(p => p[1].startsWith('Ich wusste es')); assert.deepEqual(it[2], [false, true, false]);
  const both = paras.find(p => p[1].startsWith('Fett')); assert.deepEqual(both[3], [true, false, true, false]); assert.deepEqual(both[2], [false, false, true, false]);
  assert.equal(paras.find(p => p[1] === 'Gott, gib mir die Gelassenheit.')[0], 'Quote');
  assert.ok(texts.includes('* * *'));
  if (has('soffice')) {
    const out = path.join(tmp, 'lo');
    execFileSync('soffice', ['--headless', '-env:UserInstallation=file://' + path.join(tmp, 'lo-profil'), '--convert-to', 'pdf', '--outdir', out, file], { stdio: 'ignore', timeout: 120000 });
    const pdf = path.join(out, 'buch.pdf');
    assert.ok(fs.existsSync(pdf), 'LibreOffice konnte die Datei öffnen');
    const txt = execFileSync('pdftotext', [pdf, '-']).toString();
    assert.ok(txt.includes('Im Sommer 1998 zog ich nach Zürich.') && txt.includes('«Du schaffst das»'));
  }
});

test('DOCX mit Word-Kommentaren: verankert, Autor, verlorene Stellen, gültiges XML', t => {
  const b = JSON.parse(JSON.stringify(book));
  b.kommentare = true;
  b.chapters[0].kommentare = [
    { id: 'a', quote: 'nach Zürich', before: 'zog ich ', after: '. «Du', text: 'Jahr prüfen.\nMit Marco.', ts: Date.UTC(2026, 11, 1), quelle: 'autor' },
    { id: 'b', quote: 'nicht', before: 'Ich wusste es ', after: ' & schwieg', text: 'Kursiv lassen?', ts: 1, quelle: 'lektorat' },
    { id: 'c', quote: 'gibt es nicht mehr', before: '', after: '', text: 'Alte Stelle', ts: 1, quelle: 'autor' }
  ];
  const bytes = E.buildDocx(b, fflate, new Date(Date.UTC(2026, 11, 5)));
  const files = fflate.unzipSync(bytes);
  const doc = Buffer.from(files['word/document.xml']).toString(), com = Buffer.from(files['word/comments.xml']).toString();
  assert.match(doc, /<w:commentRangeStart w:id="1"\/><w:r><w:t xml:space="preserve">nach Zürich<\/w:t><\/w:r><w:commentRangeEnd w:id="1"\/>/);
  assert.match(doc, /<w:commentRangeStart w:id="2"\/><w:r><w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">nicht<\/w:t><\/w:r><w:commentRangeEnd w:id="2"\/>/);
  assert.match(com, /w:author="Andrea Muster"/);
  assert.match(com, /w:author="Lektorat \(KI-Vorschlag\)"/);
  assert.match(com, /Stelle nicht mehr gefunden: «gibt es nicht mehr»/);
  assert.match(Buffer.from(files['[Content_Types].xml']).toString(), /comments\+xml/);
  assert.match(Buffer.from(files['word/_rels/document.xml.rels']).toString(), /Target="comments.xml"/);
  // ohne Zustimmung keine Kommentare
  const plain = fflate.unzipSync(E.buildDocx(Object.assign({}, b, { kommentare: false }), fflate));
  assert.ok(!plain['word/comments.xml'] && !Buffer.from(plain['word/document.xml']).toString().includes('commentRange'));
  const file = path.join(tmp, 'kommentare.docx'); fs.writeFileSync(file, bytes);
  if (has('xmllint')) {
    const dir = path.join(tmp, 'kdocx');
    for (const f of Object.keys(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, files[f]); }
    execFileSync('xmllint', ['--noout', ...Object.keys(files).map(f => path.join(dir, f))]);
  }
  let py;
  try { py = execFileSync('python3', ['-c', 'import docx,sys,json; d=docx.Document(sys.argv[1]); print(json.dumps([[c.author, c.text] for c in d.comments], ensure_ascii=False))', file]).toString(); }
  catch (e) { if (/No module named|has no attribute/.test(String(e.stderr))) { t.skip('python-docx ohne Kommentar-Unterstützung'); return; } throw e; }
  const cs = JSON.parse(py);
  assert.equal(cs.length, 3);
  assert.deepEqual(cs.find(c => c[1].startsWith('Jahr')), ['Andrea Muster', 'Jahr prüfen.\nMit Marco.']);
  if (has('soffice')) {
    const out = path.join(tmp, 'klo');
    execFileSync('soffice', ['--headless', '-env:UserInstallation=file://' + path.join(tmp, 'lo-profil2'), '--convert-to', 'odt', '--outdir', out, file], { stdio: 'ignore', timeout: 120000 });
    const odt = fflate.unzipSync(new Uint8Array(fs.readFileSync(path.join(out, 'kommentare.odt'))));
    const content = Buffer.from(odt['content.xml']).toString();
    assert.equal((content.match(/<office:annotation[ >]/g) || []).length, 3, 'LibreOffice liest drei Kommentare');
    assert.ok(content.includes('Jahr prüfen.'));
  }
});

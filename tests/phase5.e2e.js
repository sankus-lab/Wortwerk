/* Browser-Test Phase 5: Buchprüfung, EPUB- und Word-Export, Umschlag. Ausführen: node tests/phase5.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const PDFLib = require('../vendor/pdf-lib.min.js');
const fflate = require('../vendor/fflate.min.js');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const results = [];
const check = (name, ok, info) => { results.push({ name, ok }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !info ? '' : ' – ' + info)); };
const SHOT = '/tmp/claude-0/s/067917776692/scratchpad/';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ww-p5-'));
const has = cmd => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch (e) { return false; } };

const mock = `(() => {
  window.__saved = [];
  const downloads = { save: async ({ filename, data }) => {
    const buf = new Uint8Array(await (data instanceof Blob ? data.arrayBuffer() : new Blob([data]).arrayBuffer()));
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    window.__saved.push({ filename, b64: btoa(bin) });
    return { status: 'saved' };
  } };
  window.claude = { use: async n => n === 'downloads' ? downloads : null };
})();`;

const K1 = ['Im Sommer 1998 zog ich nach Zürich. Mein Bruder Marco half mir beim Umzug in die kleine Wohnung an der Langstrasse.',
  'Er sagte "Du schaffst das" und trug die letzte Kiste die Treppe hinauf. Ich nickte, aber ich glaubte ihm nicht.',
  'Marco kam jeden Sonntag. Marco brachte Brot. Marco schwieg, wenn ich trank. Marco wusste es längst.',
  'Später erzählte er mir, wie sehr er sich damals gefürchtet hatte. Das das war ein Fehler, sagte er.'];
const K2 = ['Die Selbsthilfegruppe traf sich im Kirchgemeindehaus. Ich kam zu spät, setzte mich hinten hin und sagte nichts...',
  'Erst beim dritten Mal sprach ich. Meine Stimme zitterte. «Ich heisse Andrea, und ich bin Alkoholikerin.»'];

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await ctx.addInitScript(mock);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.click('#newBook'); await page.fill('#nbT', 'Der lange Weg zurück'); await page.fill('#nbA', 'Andrea Muster'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  const setText = async ps => {
    await page.evaluate(ps => { const ed = document.querySelector('#editor'); ed.innerHTML = ps.map(p => '<p>' + p + '</p>').join(''); ed.dispatchEvent(new InputEvent('input', { bubbles: true })); }, ps);
    await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  };
  await page.fill('#chTitle', 'Ankunft'); await page.press('#chTitle', 'Enter');
  await setText(Array.from({ length: 6 }, () => K1).flat().concat(['Später erzählte Marko mir alles.']));
  await page.click('#addChapter'); await page.waitForTimeout(400);
  await page.fill('#chTitle', 'Die Gruppe'); await page.press('#chTitle', 'Enter');
  await setText(Array.from({ length: 6 }, () => K2).flat());
  const saved = async (re, n) => { await page.waitForTimeout(10); try { await page.waitForFunction(([re, n]) => window.__saved.length >= n && new RegExp(re).test(window.__saved[n - 1].filename), [re.source, n], { timeout: 30000 }); } catch (e) { throw new Error('Download ' + n + ' fehlt; bisher: ' + JSON.stringify(await page.evaluate(() => window.__saved.map(x => x.filename))) + ' Toast: ' + await page.evaluate(() => document.body.innerText.slice(-300))); } return page.evaluate(n => window.__saved[n - 1], n); };

  /* ---------- Buchprüfung ---------- */
  await page.click('[data-open=buchpruefung]');
  await page.click('#bpRun');
  await page.waitForSelector('#bpL li', { timeout: 15000 });
  const bp = await page.textContent('#tabBody');
  check('Buchprüfung: gerade Anführungszeichen gefunden', bp.includes('Gerade Anführungszeichen'), bp.slice(0, 400));
  check('Buchprüfung: Wortdoppelung gefunden', /Doppeltes Wort «Das das» \(6×\)/i.test(bp));
  check('Buchprüfung: Namensvariante Marko/Marco gefunden', bp.includes('«Marko»') && bp.includes('«Marco»'));
  check('Buchprüfung: drei Punkte gefunden', bp.includes('Drei Punkte'));
  check('Buchprüfung: Status «nicht fertig» erwähnt', bp.includes('noch nicht als «fertig» markiert'));
  check('Buchprüfung: Kontext mit markierter Stelle', (await page.locator('#bpL mark').count()) > 0);
  // Zeigen: Stelle in anderem Kapitel öffnen und markieren
  const li = page.locator('#bpL li', { hasText: 'Doppeltes Wort' }).first();
  await li.locator('[data-a=show]').click();
  await page.waitForTimeout(600);
  const shown = await page.evaluate(() => ({ title: document.querySelector('#chTitle').value, hl: CSS.highlights && CSS.highlights.get('ki') ? [...CSS.highlights.get('ki')][0].toString() : (getSelection() + '') }));
  check('Zeigen öffnet das Kapitel und markiert die Stelle', shown.title === 'Ankunft' && /^das das$/i.test(shown.hl), JSON.stringify(shown));
  // Typografie korrigieren über den Befund (mit Sicherheitsversion und Bestätigung)
  await page.locator('#bpL li', { hasText: 'Gerade Anführungszeichen' }).first().locator('[data-a=fix]').click();
  await page.waitForSelector('.dlg');
  check('Korrektur zeigt vorher, was geändert wird', (await page.textContent('.dlg')).includes('Anführungszeichen → «»'));
  await page.click('.dlg .btn.primary');
  await page.waitForFunction(() => document.querySelector('#editor').textContent.includes('«Du schaffst das»'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  const ed = await page.textContent('#editor');
  check('Typografie angewendet, Wörter unverändert', ed.includes('«Du schaffst das»') && ed.includes('Das das war ein Fehler'), ed.slice(0, 300));
  await page.click('#bpRun'); await page.waitForTimeout(800);
  await page.waitForSelector('#bpL');
  check('Nach Korrektur keine geraden Anführungszeichen mehr', !(await page.textContent('#tabBody')).includes('Gerade Anführungszeichen'));
  await page.screenshot({ path: SHOT + 'p5-buchpruefung.png' });

  /* ---------- Word und EPUB (ohne Umschlag) ---------- */
  await page.click('[data-tab=sicherheit]');
  await page.click('#xDocx');
  const docx = await saved(/\.docx$/, 1);
  const docxFile = path.join(tmp, 'buch.docx'); fs.writeFileSync(docxFile, Buffer.from(docx.b64, 'base64'));
  const dz = fflate.unzipSync(fs.readFileSync(docxFile));
  const dxml = Buffer.from(dz['word/document.xml']).toString();
  check('DOCX enthält Kapitel und korrigierten Text', dxml.includes('Ankunft') && dxml.includes('Die Gruppe') && dxml.includes('«Du schaffst das»'));
  if (has('python3')) {
    try { const out = execFileSync('python3', ['-c', 'import sys,docx; d=docx.Document(sys.argv[1]); print(len(d.paragraphs)); print("|".join(sorted(set(p.style.name for p in d.paragraphs))))', docxFile]).toString(); check('DOCX lässt sich mit python-docx öffnen', /Überschrift 1|Heading 1|berschrift1/i.test(out) || +out.split('\n')[0] > 10, out.slice(0, 200)); }
    catch (e) { check('DOCX lässt sich mit python-docx öffnen', false, String(e.stderr || e.message).slice(0, 200)); }
  }
  await page.click('#xEpub');
  const ep1 = await saved(/\.epub$/, 2);
  const e1 = fflate.unzipSync(Buffer.from(ep1.b64, 'base64'));
  check('EPUB ohne Umschlag: kein Umschlagbild', !Object.keys(e1).some(f => /umschlag/.test(f)));
  check('EPUB: Kapitel vorhanden', !!e1['OEBPS/kapitel-001.xhtml'] && !!e1['OEBPS/kapitel-002.xhtml']);

  /* ---------- Umschlag ---------- */
  await page.click('#xEpub'); // drei Downloads als Bezug für die Zählung unten
  await saved(/\.epub$/, 3);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+Shift+U');
  await page.waitForSelector('#cover:not(.hidden)');
  await page.waitForSelector('#coverStage svg text', { timeout: 20000 });
  const svgText = await page.textContent('#coverStage svg');
  check('Umschlag zeigt Titel und Autorin', svgText.includes('Der lange Weg') && svgText.includes('Andrea Muster'));
  check('Umschlagschriften geladen', await page.evaluate(() => document.fonts.check('12px "WWS-literata-r"') && document.fonts.check('12px "WWS-instrument-r"')));
  let rep = await page.textContent('#coverReport');
  check('Prüfung: Rückenbreite fehlt wird gemeldet', rep.includes('Rückenbreite fehlt'));
  check('Ehrlicher Druckhinweis (kein PDF/X, Druckerei)', rep.includes('kein PDF/X') && rep.includes('Druckerei'));
  // ISBN: falsche Prüfziffer, dann richtig
  await page.fill('[data-k=isbn]', '978-3-16-148410-9');
  check('ISBN-Fehler sofort sichtbar', (await page.textContent('#cvIsbn')).includes('Prüfziffer'));
  await page.fill('[data-k=isbn]', '978-3-16-148410-0');
  await page.fill('[data-k=klappentext]', 'Zwanzig Jahre lang war der Alkohol mein Begleiter. Dieses Buch erzählt, wie ich ihn verlassen habe.');
  await page.fill('[data-k=ruecken]', '14');
  await page.waitForTimeout(900);
  rep = await page.textContent('#coverReport');
  check('Strichcode erzeugt, Rücken gesetzt', rep.includes('EAN-13') && !rep.includes('Rückenbreite fehlt'), rep.slice(0, 300));
  check('Rückentitel gedreht', (await page.locator('#coverStage svg text[transform*="rotate(-90"]').count()) === 2);
  // Rückenschätzung aus dem Buchsatz
  await page.click('#cvSpine');
  await page.waitForSelector('.dlg', { timeout: 20000 });
  const sd = await page.textContent('.dlg');
  check('Rückenschätzung nennt Seiten und verweist auf die Druckerei', /ergibt \d+ Seiten/.test(sd) && sd.includes('Druckerei'), sd);
  await page.click('.dlg .btn:not(.primary)');
  // Bild hochladen
  await page.setInputFiles('#coverFile', path.join(__dirname, 'fixtures/cover.jpg'));
  await page.waitForSelector('#coverStage svg image', { timeout: 15000 });
  check('Bild übernommen, Vorlage wechselt auf «Bild»', (await page.inputValue('[data-k=vorlage]')) === 'bild');
  check('Vorschaubild im Panel', (await page.locator('.thumb img').count()) === 1);
  rep = await page.textContent('#coverReport');
  check('Bildauflösung wird geprüft', /etwa \d+ dpi/.test(rep), rep.slice(0, 400));
  await page.click('#cvPal [data-p="3"]'); await page.waitForTimeout(500);
  check('Farbpalette angewendet', (await page.inputValue('[data-k=f1]')) === '#8a3b2e');
  await page.screenshot({ path: SHOT + 'p5-umschlag.png' });
  await page.click('#coverView [data-v=ebook]'); await page.waitForTimeout(600);
  check('E-Book-Ansicht: nur Vorderseite', (await page.getAttribute('#coverStage svg', 'viewBox')) === '0 0 125.000 205.000');
  await page.screenshot({ path: SHOT + 'p5-ebook.png' });

  // Druck-PDF
  await page.click('#coverPdf');
  await page.waitForTimeout(800);
  if (await page.locator('.dlg').count()) { check('Offene Punkte werden vor dem PDF genannt', (await page.textContent('.dlg')).includes('dpi')); await page.click('.dlg .btn.primary'); }
  const pdf = await saved(/Umschlag .*\.pdf$/, 4);
  const pdfBytes = Buffer.from(pdf.b64, 'base64'); fs.writeFileSync(path.join(tmp, 'umschlag.pdf'), pdfBytes);
  const doc = await PDFLib.PDFDocument.load(pdfBytes), p0 = doc.getPage(0), MM = 72 / 25.4;
  check('Druck-PDF: Gesamtbreite 2×3 + 2×125 + 14 mm', Math.abs(p0.getWidth() / MM - 270) < 0.05 && Math.abs(p0.getHeight() / MM - 211) < 0.05, p0.getWidth() / MM);
  check('Druck-PDF: TrimBox ohne Beschnitt', Math.abs(p0.getTrimBox().width / MM - 264) < 0.05);
  if (has('pdftotext')) { const t = execFileSync('pdftotext', [path.join(tmp, 'umschlag.pdf'), '-']).toString(); check('Druck-PDF: Text lesbar', t.includes('Der lange Weg') && t.includes('ISBN 978-3-16-148410-0') && t.includes('Alkohol')); }
  check('Druck-PDF: Bild eingebettet', pdfBytes.toString('latin1').includes('/Subtype /Image'));
  // E-Book-Bild
  await page.click('#coverJpg');
  const jpg = await saved(/E-Book-Umschlag\.jpg$/, 5);
  const jb = Buffer.from(jpg.b64, 'base64');
  let w = 0, h = 0; for (let i = 2; i < jb.length;) { const m = jb[i + 1], len = jb.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) { h = jb.readUInt16BE(i + 5); w = jb.readUInt16BE(i + 7); break; } i += 2 + len; }
  check('E-Book-Bild: echtes JPEG, 1600 Pixel breit, Seitenverhältnis des Formats', jb[0] === 0xff && jb[1] === 0xd8 && w === 1600 && Math.abs(h - 2624) <= 1, w + '×' + h);
  fs.writeFileSync(SHOT + 'p5-ebook-cover.jpg', jb);
  // EPUB mit Umschlag
  await page.click('#coverBack');
  await page.click('[data-open=sicherheit]');
  await page.click('#xEpub');
  const ep2 = await saved(/\.epub$/, 6);
  const e2 = fflate.unzipSync(Buffer.from(ep2.b64, 'base64'));
  check('EPUB mit Umschlagbild', !!e2['OEBPS/bilder/umschlag.jpg'] && Buffer.from(e2['OEBPS/content.opf']).toString().includes('cover-image'));
  check('EPUB trägt nicht die ISBN der Druckausgabe', !Buffer.from(e2['OEBPS/impressum.xhtml']).toString().includes('978-3-16-148410-0'));
  const epf = path.join(tmp, 'buch.epub'); fs.writeFileSync(epf, Buffer.from(ep2.b64, 'base64'));
  if (has('xmllint')) {
    let okx = true;
    for (const [f, data] of Object.entries(e2)) if (/\.(xml|opf|xhtml)$/.test(f)) { const t = path.join(tmp, f.replace(/\//g, '_')); fs.writeFileSync(t, data); try { execFileSync('xmllint', ['--noout', t], { stdio: 'pipe' }); } catch (e) { okx = false; } }
    check('EPUB: alle XML-Dateien wohlgeformt (xmllint)', okx);
  }

  /* ---------- Bestand nach Neuladen, Projektdatei mit Bild ---------- */
  await page.reload(); await page.waitForSelector('.book');
  await page.click('.book >> nth=0'); await page.waitForSelector('#studio:not(.hidden)');
  await page.keyboard.press('Meta+Shift+U');
  await page.waitForSelector('#coverStage svg image', { timeout: 15000 });
  check('Nach Neuladen: Umschlag mit Bild, ISBN und Rücken erhalten', (await page.inputValue('[data-k=isbn]')) === '978-3-16-148410-0' && (await page.inputValue('[data-k=ruecken]')) === '14');
  await page.click('#coverBack');
  await page.click('[data-open=sicherheit]');
  await page.click('[data-x=wortwerk]');
  const pf = await saved(/\.wortwerk\.json$/, 1); // Zähler beginnt nach dem Neuladen neu
  const proj = JSON.parse(Buffer.from(pf.b64, 'base64').toString());
  check('Projektdatei enthält Umschlag und Bild', proj.meta.cover && proj.meta.cover.bild && proj.assets.length === 1 && proj.assets[0].data.startsWith('data:image/jpeg;base64,'));
  const pfile = path.join(tmp, 'projekt.wortwerk.json'); fs.writeFileSync(pfile, Buffer.from(pf.b64, 'base64'));
  await page.click('#toLib'); await page.waitForSelector('#library:not(.hidden)');
  await page.setInputFiles('#fileIn', pfile);
  await page.waitForFunction(() => document.querySelectorAll('.book').length === 2, null, { timeout: 15000 });
  const books = await page.locator('.book').count();
  check('Import legt zweites Buch an', books === 2);
  await page.locator('.book').filter({ hasText: 'Der lange Weg' }).first().click();
  await page.waitForSelector('#studio:not(.hidden)');
  await page.keyboard.press('Meta+Shift+U');
  await page.waitForSelector('#coverStage svg image', { timeout: 15000 });
  check('Importiertes Buch zeigt sein Umschlagbild', true);

  check('Keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' von ' + results.length + ' bestanden');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

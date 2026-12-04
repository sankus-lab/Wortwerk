/* Browser-Test für Buchsatz, Vorschau und PDF. Ausführen: node tests/satz.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const PDFLib = require('../vendor/pdf-lib.min.js');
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

const mock = `(() => {
  window.__saved = null;
  const downloads = { save: async ({ filename, data }) => {
    const buf = new Uint8Array(await (data instanceof Blob ? data.arrayBuffer() : new Blob([data]).arrayBuffer()));
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    window.__saved = { filename, b64: btoa(bin) };
    return { status: 'saved' };
  } };
  window.claude = { use: async n => n === 'downloads' ? downloads : null };
})();`;

const P = ['Im Sommer 1998 zog ich nach Zürich. Mein Bruder Marco half mir beim Umzug in die kleine Wohnung an der Langstrasse, wo ich die nächsten Jahre verbringen sollte.',
  '«Du schaffst das», sagte er, als er die letzte Kiste die Treppe hinauftrug. Ich nickte, aber ich glaubte ihm nicht. Schon damals trank ich zu viel, und ich wusste es.',
  'Die Selbsthilfegruppe kam erst viel später, nach der Entzugsklinik und den Nächten, an die ich mich kaum erinnere. Aber das ist eine andere Geschichte.'];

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
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.click('#newBook'); await page.fill('#nbT', 'Der lange Weg'); await page.fill('#nbA', 'Andrea Muster'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  // Text direkt einsetzen (schneller als Tippen) und speichern lassen
  await page.evaluate(P => { const ed = document.querySelector('#editor'); ed.innerHTML = Array.from({ length: 40 }, (_, i) => i === 20 ? '<hr class="scene">' : '<p>' + P[i % 3] + '</p>').join(''); ed.dispatchEvent(new InputEvent('input', { bubbles: true })); }, P);
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  await page.click('#addChapter'); await page.waitForTimeout(400);
  await page.click('#editor');
  await page.keyboard.type('Ein zweites Kapitel mit kurzem Text. Es hat ein Wort mit Emoji 🙂 darin.');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });

  await page.keyboard.press('Meta+Shift+B');
  await page.waitForSelector('#satz:not(.hidden)');
  await page.waitForFunction(() => /\d+ Seiten/.test(document.querySelector('#satzState').textContent), null, { timeout: 30000 });
  const n1 = await page.locator('figure.page').count();
  check('Satz erstellt, Seiten in der Vorschau', n1 >= 8, n1);
  await page.waitForSelector('figure.page svg text');
  check('Seiten werden mit Text gezeichnet', (await page.locator('figure.page svg text').count()) > 10);
  check('Schriftart der Vorschau geladen', await page.evaluate(() => document.fonts.check('12px "WWS-literata-r"')));
  const rep = await page.textContent('#satzReport');
  check('Satzprüfung meldet fehlendes Zeichen (Emoji)', rep.includes('fehlen in der Schrift') && rep.includes('U+1F642'), rep.slice(0, 300));
  check('Hinweis zur Druckerei ehrlich formuliert', rep.includes('prüft Wortwerk nicht'));
  await page.screenshot({ path: SHOT + 'satz.png' });

  // Format wechseln: Seitenzahl ändert sich, Ränder übernehmen Standard
  await page.selectOption('[data-k=format]', '148x210');
  await page.waitForTimeout(900);
  await page.waitForFunction(() => /\d+ Seiten/.test(document.querySelector('#satzState').textContent));
  const n2 = await page.locator('figure.page').count();
  check('Formatwechsel setzt neu', n2 !== n1 || (await page.inputValue('[data-k=innen]')) === '20', n1 + ' → ' + n2);
  await page.selectOption('[data-k=schrift]', 'garamond');
  await page.waitForTimeout(900);
  await page.waitForFunction(() => /\d+ Seiten/.test(document.querySelector('#satzState').textContent), null, { timeout: 20000 });
  check('Schriftwechsel auf EB Garamond', await page.evaluate(() => !!document.querySelector('figure.page svg text') && document.querySelector('figure.page svg text').getAttribute('font-family').includes('garamond')));
  await page.fill('[data-k=widmung]', 'Für alle, die wieder aufstehen.');
  await page.waitForTimeout(900);
  await page.check('#satzFrame');
  await page.waitForTimeout(400);
  await page.screenshot({ path: SHOT + 'satz2.png' });

  // PDF erzeugen und prüfen
  await page.click('#satzPdf');
  await page.waitForFunction(() => window.__saved, null, { timeout: 30000 });
  const saved = await page.evaluate(() => window.__saved);
  const bytes = Buffer.from(saved.b64, 'base64');
  check('PDF-Dateiname', /^Der lange Weg – Innenteil 148x210\.pdf$/.test(saved.filename), saved.filename);
  check('Echte PDF-Datei', bytes.slice(0, 5).toString() === '%PDF-');
  const doc = await PDFLib.PDFDocument.load(bytes);
  const shown = await page.locator('figure.page').count();
  check('PDF hat gleich viele Seiten wie die Vorschau', doc.getPageCount() === shown, doc.getPageCount() + ' / ' + shown);
  check('PDF im gewählten Format (148 × 210 mm)', Math.abs(doc.getPage(0).getWidth() - 148 * 72 / 25.4) < 0.05 && Math.abs(doc.getPage(0).getHeight() - 210 * 72 / 25.4) < 0.05);
  check('PDF-Metadaten: Titel und Autor', doc.getTitle() === 'Der lange Weg' && doc.getAuthor() === 'Andrea Muster');
  const raw = bytes.toString('latin1');
  check('Schriften eingebettet', /FontFile2/.test(raw) && /EBGaramond/.test(raw), '');
  fs.writeFileSync(SHOT + 'e2e.pdf', bytes);

  // Einstellungen bleiben nach Neuladen
  await page.click('#satzBack');
  await page.waitForSelector('#studio:not(.hidden)');
  await page.waitForTimeout(800);
  await page.reload(); await page.waitForSelector('.book'); await page.click('.book >> text=Der lange Weg'); await page.waitForSelector('#studio:not(.hidden)');
  await page.click('#satzBtn');
  await page.waitForFunction(() => /\d+ Seiten/.test(document.querySelector('#satzState').textContent), null, { timeout: 30000 });
  check('Satzeinstellungen gespeichert', (await page.inputValue('[data-k=format]')) === '148x210' && (await page.inputValue('[data-k=schrift]')) === 'garamond' && (await page.inputValue('[data-k=widmung]')).includes('aufstehen'));

  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  check('Kein seitliches Scrollen bei 390 px', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await page.screenshot({ path: SHOT + 'satz-phone.png' });

  check('Keine Skriptfehler', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' bestanden, ' + failed + ' fehlgeschlagen');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });

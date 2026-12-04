/* Browser-Test der Oberfläche (ohne Claude-Konto: Speicher = IndexedDB des Browsers).
   Ausführen: node tests/ui.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const results = [];
const check = (name, ok, info) => { results.push({ name, ok }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ' – ' + info : '')); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.goto(url);
  await page.waitForSelector('.book');
  check('Bibliothek mit Beispielbuch', (await page.locator('.book').count()) === 1);
  await page.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/lib.png' });

  // Neues Buch
  await page.click('#newBook');
  await page.fill('#nbT', 'Mein Leben');
  await page.fill('#nbA', 'Test Autor');
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  check('Neues Buch geöffnet', (await page.textContent('#bookTitle')) === 'Mein Leben');

  // Tippen, Absätze
  await page.click('#editor');
  await page.keyboard.type('Er sagte: "Das ist groß."');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Zweiter Absatz mit Äpfeln.');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  check('Automatisch gesichert', true);
  const html = await page.innerHTML('#editor');
  check('Absätze als <p>', (html.match(/<p>/g) || []).length === 2, html);

  // Neu laden: Inhalt bleibt
  await page.reload(); await page.waitForSelector('.book');
  await page.click('.book >> text=Mein Leben');
  await page.waitForSelector('#studio:not(.hidden)');
  check('Inhalt nach Neuladen vorhanden', (await page.textContent('#editor')).includes('Zweiter Absatz mit Äpfeln.'));

  // Absturz simulieren: tippen, Journal schreiben lassen, Seite hart schliessen vor Konto-Speicherung
  await page.click('#editor'); await page.keyboard.press('End');
  await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#editor')); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.keyboard.type(' Nachgetippt vor dem Absturz.');
  await page.waitForTimeout(600); // Journal (250 ms) ja, Kontospeicherung (1500 ms) nein
  const p2 = await ctx.newPage(); p2.on('pageerror', e => errors.push(e.message));
  await page.close({ runBeforeUnload: false });
  await p2.goto(url); await p2.waitForSelector('.book');
  await p2.click('.book >> text=Mein Leben');
  await p2.waitForSelector('.banner >> text=ungesicherte Änderungen', { timeout: 5000 }).catch(() => {});
  const hasBanner = await p2.locator('.banner >> text=ungesicherte Änderungen').count();
  const savedOnClose = !hasBanner && (await p2.textContent('#editor')).includes('Nachgetippt vor dem Absturz.');
  if (!hasBanner) console.log('     (Hinweis: Text wurde beim Schliessen noch gesichert: ' + savedOnClose + ')');
  check('Absturz: kein Textverlust (wiederhergestellt oder beim Schliessen gesichert)', hasBanner === 1 || savedOnClose);
  if (hasBanner) {
    await p2.click('.banner .btn.primary');
    await p2.waitForFunction(() => document.querySelector('#editor').textContent.includes('Nachgetippt vor dem Absturz.'), null, { timeout: 5000 }).catch(() => {});
    check('Ungesicherter Text wiederhergestellt', (await p2.textContent('#editor')).includes('Nachgetippt vor dem Absturz.'));
  }

  // Typografie
  await p2.keyboard.press('Meta+k'); await p2.waitForSelector('.palette');
  await p2.keyboard.type('Typografie'); await p2.keyboard.press('Enter');
  await p2.waitForSelector('.dlg >> text=Schweizer Typografie');
  await p2.click('.dlg .btn.primary');
  await p2.waitForTimeout(400);
  check('Schweizer Typografie angewendet', (await p2.textContent('#editor')).includes('Er sagte: «Das ist gross.»'), await p2.textContent('#editor'));

  // Suchen und Ersetzen mit Regex
  await p2.click('#findBtn');
  await p2.fill('#findQ', 'Ä(pfeln)');
  await p2.check('#fRe');
  await p2.fill('#findR', 'Birnen');
  check('Treffer gezählt', (await p2.textContent('#findCnt')) === '1 von 1');
  await p2.click('#repAll'); await p2.waitForTimeout(500);
  check('Alle ersetzt', (await p2.textContent('#editor')).includes('mit Birnen.'));
  await p2.click('#findClose');

  // Kapitel anlegen, Papierkorb, rückgängig
  await p2.click('#addChapter');
  await p2.waitForFunction(() => document.querySelectorAll('#chapters li').length === 2);
  check('Neues Kapitel', true);
  await p2.keyboard.press('Meta+k'); await p2.keyboard.type('Papierkorb'); await p2.keyboard.press('Enter');
  await p2.waitForFunction(() => document.querySelectorAll('#chapters li').length === 1);
  await p2.click('.toast button');
  await p2.waitForFunction(() => document.querySelectorAll('#chapters li').length === 2);
  check('Kapitel aus Papierkorb zurückgeholt', true);

  // Versionen
  await p2.click('#chapters li >> nth=0');
  await p2.waitForTimeout(300);
  await p2.click('[data-open=versionen]');
  await p2.waitForSelector('.vlist li');
  check('Versionen vorhanden', (await p2.locator('.vlist li').count()) >= 2);

  // Gedanke
  await p2.keyboard.press('Escape');
  await p2.click('#editor');
  await p2.keyboard.press('Meta+Shift+G');
  await p2.waitForSelector('.dlg textarea');
  await p2.keyboard.type('Idee: Kapitel über den Bahnhof');
  await p2.keyboard.press('Meta+Enter');
  await p2.waitForTimeout(300);
  await p2.click('[data-open=gedanken]');
  await p2.waitForSelector('.nlist li');
  check('Gedanke abgelegt', (await p2.textContent('.nlist')).includes('Bahnhof'));
  check('Gedanke landet nicht im Manuskript', !(await p2.textContent('#editor')).includes('Idee'));
  check('Gedanke vollständig', (await p2.textContent('.nlist')).includes('Idee: Kapitel über den Bahnhof'));

  // Fokusmodus, Dunkel, Bildschirmfotos
  await p2.click('[data-open=ansicht]');
  await p2.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/studio.png' });
  await p2.keyboard.press('Escape');
  await p2.click('#editor');
  await p2.keyboard.press('Meta+Shift+F');
  await p2.waitForTimeout(400);
  check('Fokusmodus', await p2.locator('#studio.focus').count() === 1);
  await p2.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/focus.png' });
  await p2.keyboard.press('Escape');
  await p2.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await p2.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/dark.png' });

  // Schmal (Telefon)
  await p2.setViewportSize({ width: 390, height: 800 });
  await p2.waitForTimeout(300);
  const overflow = await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check('Kein seitliches Scrollen bei 390 px', !overflow);
  await p2.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/phone.png' });

  check('Keine Skriptfehler', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' bestanden, ' + failed + ' fehlgeschlagen');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });

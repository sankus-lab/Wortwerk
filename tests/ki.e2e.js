/* Browser-Test der KI-Prüfung mit einer KI-Attrappe (feste Antworten). Ausführen: node tests/ki.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const results = [];
const check = (name, ok, info) => { results.push({ name, ok }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !info ? '' : ' – ' + info)); };

const RAW = 'ich schaute ihn an was willst du von mir fragte ich er sagte ich will nur dass du ehrlich bist';
const GOOD = 'Ich schaute ihn an.\n\n«Was willst du von mir?», fragte ich.\n\nEr sagte: «Ich will nur, dass du ehrlich bist.»';

/* Die Attrappe ersetzt window.claude: nur "sample" ist vorhanden. */
const mock = `(() => {
  const RAW = ${JSON.stringify(RAW)}, GOOD = ${JSON.stringify(GOOD)};
  window.__prompts = [];
  const sample = async (prompt, opts) => {
    window.__prompts.push(prompt);
    await new Promise(r => setTimeout(r, 120));
    if (window.__broken) return { text: 'Entschuldigung, das kann ich nicht.' };
    const blocks = [...prompt.matchAll(/\\[(b\\w+)\\]\\n([^\\n]*)/g)].map(m => ({ id: m[1], text: m[2] }));
    return { text: JSON.stringify({ bloecke: blocks.map(b => {
      const a = [];
      if (b.text.includes(RAW)) a.push({ alt: RAW, neu: GOOD, grund: 'Direkte Rede und Sprecherwechsel', art: 'dialog', sicher: true });
      if (b.text.includes('schwehrer')) a.push({ alt: 'schwehrer', neu: 'schwerer', grund: 'Rechtschreibung', art: 'rechtschreibung', sicher: true });
      if (b.text.includes('Tag.')) a.push({ alt: 'Tag.', neu: 'Tag meines Lebens.', grund: 'erfunden', art: 'grammatik', sicher: true });
      if (b.text.includes('gross')) a.push({ alt: 'erfundener Ausschnitt', neu: 'x', grund: 'x', sicher: true });
      return { id: b.id, aenderungen: a };
    }), hinweise: [] }) };
  };
  window.claude = { use: async n => n === 'sample' ? sample : null };
})();`;

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  await ctx.addInitScript(mock);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.click('#newBook'); await page.fill('#nbT', 'KI-Test'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  check('Prüfen-Knopf sichtbar', await page.isVisible('#kiBtn'));

  await page.click('#editor');
  await page.keyboard.type(RAW);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Das war ein schwehrer Tag.');
  await page.click('#editor p >> nth=0');

  // Modus 1: nur Vorschläge
  await page.click('#kiBtn');
  await page.waitForSelector('.dlg >> text=KI-Prüfung erlauben?');
  check('Einwilligung wird vor der ersten Übertragung gefragt', true);
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('.rc');
  check('Nur der Absatz wurde gesendet', (await page.evaluate(() => window.__prompts[0])).includes(RAW) && !(await page.evaluate(() => window.__prompts[0])).includes('schwehrer'));
  check('Modus «Nur Vorschläge»: nichts automatisch geändert', (await page.textContent('#editor')).includes(RAW));
  check('Vorschlag zeigt Original und Ersatz', (await page.locator('.rc del').count()) > 0 && (await page.locator('.rc ins').count()) > 0);
  check('Dialogumbau als «Nur Zeichen» erkannt', (await page.textContent('.rc .kl')).includes('Nur Zeichen'));

  await page.click('.rc [data-a=ok]');
  await page.waitForTimeout(200);
  const paras = await page.$$eval('#editor > p', ps => ps.map(p => p.textContent));
  check('Dialog korrekt formatiert (3 Absätze, «», Schweizer Norm)',
    paras[0] === 'Ich schaute ihn an.' && paras[1] === '«Was willst du von mir?», fragte ich.' && paras[2] === 'Er sagte: «Ich will nur, dass du ehrlich bist.»', JSON.stringify(paras));

  await page.click('.rc [data-a=undo]');
  await page.waitForTimeout(200);
  check('Rückgängig stellt den Rohtext wieder her', (await page.$$eval('#editor > p', ps => ps.map(p => p.textContent)))[0] === RAW);
  await page.click('.rc [data-a=ok]');
  await page.waitForTimeout(200);
  check('Erneut annehmen funktioniert', (await page.$$eval('#editor > p', ps => ps.length)) === 4);

  // Modus 2: eindeutige Fehler automatisch, Inhalt nie
  await page.click('#kiMode [data-m=korrigieren]');
  await page.click('#editor p >> nth=3');
  await page.click('#kiSel');
  await page.waitForFunction(() => document.querySelector('#editor').textContent.includes('schwerer'), null, { timeout: 5000 }).catch(() => {});
  const t = await page.textContent('#editor');
  check('Modus 2: Rechtschreibung automatisch korrigiert', t.includes('Das war ein schwerer Tag.'), t);
  check('Modus 2: erfundener Inhalt NICHT übernommen', !t.includes('meines Lebens'));
  const inhalt = page.locator('.rc.inhalt');
  check('Inhaltliche Änderung wartet markiert auf Entscheidung', (await inhalt.count()) === 1 && (await inhalt.textContent()).includes('Inhalt – bitte prüfen'));
  await inhalt.locator('[data-a=no]').click();
  check('Ablehnen entfernt den Vorschlag', (await page.locator('.rc.inhalt').count()) === 0);

  // Version vor KI-Änderungen
  await page.waitForTimeout(1800);
  await page.click('[data-open=versionen]');
  await page.waitForSelector('.vlist li');
  check('Version «Vor KI-Prüfung» angelegt', (await page.textContent('.vlist')).includes('vor-ki') || (await page.textContent('.vlist')).includes('Vor KI'));

  // Gespeichert nach Neuladen
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  await page.reload(); await page.waitForSelector('.book'); await page.click('.book >> text=KI-Test'); await page.waitForSelector('#studio:not(.hidden)');
  check('KI-Änderungen dauerhaft gespeichert', (await page.textContent('#editor')).includes('«Was willst du von mir?», fragte ich.'));

  // Kaputte KI-Antwort: keine Änderung, kein Absturz
  await page.evaluate(() => window.__broken = true);
  const before = await page.innerHTML('#editor');
  await page.click('#editor p >> nth=0');
  await page.keyboard.press('Meta+Shift+P');
  await page.waitForTimeout(800);
  check('Fehlerhafte KI-Antwort: Text unverändert', (await page.innerHTML('#editor')) === before);
  check('Fehlerhafte KI-Antwort: verständliche Meldung', (await page.locator('.toast').textContent().catch(() => '')).includes('nicht abgeschlossen'));

  await page.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/ki.png' });
  check('Keine Skriptfehler', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' bestanden, ' + failed + ' fehlgeschlagen');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });

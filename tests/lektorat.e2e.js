/* Browser-Test für Lektorat und Buchgedächtnis mit einer KI-Attrappe (feste Antworten). Ausführen: node tests/lektorat.e2e.js */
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

const P1 = 'Im Sommer 1998 zog ich nach Zürich. Mein Bruder Marco half mir beim Umzug.';
const P2 = 'Damals trank ich schon zu viel, und ich wuste es.';

const mock = `(() => {
  window.__prompts = [];
  const sample = async (prompt) => {
    window.__prompts.push(prompt);
    await new Promise(r => setTimeout(r, 100));
    if (prompt.startsWith('Du erstellst das Buchgedächtnis')) return { text: JSON.stringify({
      zusammenfassung: 'Der Erzähler zieht 1998 nach Zürich; sein Bruder hilft. Erste Hinweise auf ein Alkoholproblem.',
      eintraege: [
        { art: 'person', name: 'Marco', beschreibung: 'Bruder des Erzählers', beleg: 'Mein Bruder Marco' },
        { art: 'ort', name: 'Zürich', beschreibung: 'neuer Wohnort', beleg: 'zog ich nach Zürich' },
        { art: 'ereignis', name: 'Umzug nach Zürich', datum: 'Sommer 1998', beleg: 'Im Sommer 1998 zog ich nach Zürich.' },
        { art: 'person', name: 'Sandra', beschreibung: 'erfunden', beleg: 'Sandra lachte.' }
      ] }) };
    if (prompt.startsWith('Beschreibe die Schreibstimme')) return { text: 'Kurze, direkte Sätze in der Ich-Perspektive.' };
    const blocks = [...prompt.matchAll(/\\[(b\\w+)\\]\\n([^\\n]*)/g)].map(m => ({ id: m[1], text: m[2] }));
    if (prompt.startsWith('Du bist Korrektor')) return { text: JSON.stringify({ befunde: blocks.flatMap(b => b.text.includes('wuste')
      ? [{ id: b.id, alt: 'wuste', neu: 'wusste', grund: 'Rechtschreibung: «wusste» mit Doppel-s', kategorie: 'Rechtschreibung', schwere: 'fehler' },
         { id: b.id, alt: 'steht nicht im Text', neu: 'x', grund: 'erfunden', schwere: 'fehler' }] : []), fazit: 'Wenige Fehler.' }) };
    if (prompt.startsWith('Du bist Sensibilitätslektor')) return { text: JSON.stringify({ befunde: blocks.flatMap(b => b.text.includes('trank')
      ? [{ id: b.id, alt: 'trank ich schon zu viel', neu: '', grund: 'Ehrlich und nicht abwertend formuliert; so belassen.', kategorie: 'Sucht', schwere: 'hinweis' }] : []), fazit: 'Respektvolle Sprache.' }) };
    if (prompt.startsWith('Du bist Publikationslektor')) return { text: JSON.stringify({ befunde: [], fazit: 'Starker Einstieg.', texte: { klappentext: 'Ein Umzug nach Zürich.', beschreibung: 'Eine Geschichte.', titel: ['Neubeginn', 'Zürich 1998'] } }) };
    return { text: JSON.stringify({ befunde: [], fazit: '' }) };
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
  await page.click('#newBook'); await page.fill('#nbT', 'Lektorat-Test'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  await page.click('#editor');
  await page.keyboard.type(P1); await page.keyboard.press('Enter'); await page.keyboard.type(P2);
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });

  // Lektorat öffnen (Tastenkürzel)
  await page.keyboard.press('Meta+Shift+K');
  await page.waitForSelector('#lkRoles');
  check('Sieben Rollen wählbar', (await page.locator('#lkRoles button').count()) === 7);
  await page.click('#lkRoles [data-r=korrektor]');
  await page.click('#lkAll');
  await page.waitForSelector('.dlg >> text=KI-Prüfung erlauben?'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('.rc.fehler');
  const p0 = await page.evaluate(() => window.__prompts[0]);
  check('Korrektor-Prompt mit Regeln gegen Erfindungen', p0.includes('Erfinde niemals') && p0.includes(P2));
  check('Befund ohne wörtliche Stelle verworfen', (await page.locator('.rc').count()) === 1 && (await page.textContent('#tabBody')).includes('1 Befunde ohne'));
  check('Nichts automatisch geändert', (await page.textContent('#editor')).includes('wuste'));
  check('Fazit angezeigt', (await page.textContent('.fazit')).includes('Wenige Fehler'));
  await page.click('.rc [data-a=ok]'); await page.waitForTimeout(150);
  check('Annehmen ersetzt genau die Stelle', (await page.textContent('#editor')).includes('und ich wusste es.'));
  await page.click('.rc [data-a=undo]'); await page.waitForTimeout(150);
  check('Rückgängig', (await page.textContent('#editor')).includes('wuste es'));
  await page.click('.rc [data-a=ok]'); await page.waitForTimeout(150);

  // Sensibilität: Hinweis ohne Ersatz
  await page.click('#lkRoles [data-r=sensibilitaet]');
  await page.click('#lkAll');
  await page.waitForSelector('.rc.hinweis');
  check('Hinweis ohne Ersatz: nur «Zur Stelle» und «Erledigt»', (await page.locator('.rc.hinweis [data-a=show]').count()) === 1 && (await page.locator('.rc.hinweis [data-a=ok]').count()) === 0);
  await page.click('.rc.hinweis [data-a=erledigt]');
  check('Hinweis als erledigt markiert', (await page.textContent('#tabBody')).includes('Bearbeitet (1)'));

  // Publikation: Textvorschläge in Gedankenablage
  await page.click('#lkRoles [data-r=publikation]');
  await page.click('#lkAll');
  await page.waitForSelector('.texte');
  check('Klappentext und Titelideen', (await page.textContent('.texte')).includes('Zürich 1998'));
  await page.click('#lkKeep');

  // Persönliche Daten: Warnung vor dem Senden
  await page.click('#editor'); await page.keyboard.press('Meta+End'); await page.keyboard.press('Enter');
  await page.keyboard.type('Seine Nummer war 079 123 45 67.');
  await page.click('#lkSel');
  await page.waitForSelector('.dlg >> text=Persönliche Daten im Text');
  const n = await page.evaluate(() => window.__prompts.length);
  await page.click('.dlg .btn:not(.primary)');
  await page.waitForTimeout(200);
  check('Persönliche Daten: Abbrechen sendet nichts', (await page.evaluate(() => window.__prompts.length)) === n);
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(100);
  await page.evaluate(() => { const ps = document.querySelectorAll('#editor > p'); const l = ps[ps.length - 1]; if (l.textContent.includes('079')) l.remove(); });

  // Buchgedächtnis
  await page.keyboard.press('Meta+Shift+M');
  await page.waitForSelector('#gmThis');
  await page.click('#gmThis');
  await page.waitForSelector('.mlist');
  const body = await page.textContent('#tabBody');
  check('Personen, Orte, Ereignisse erkannt', body.includes('Marco') && body.includes('Zürich') && body.includes('Umzug nach Zürich'));
  check('Eintrag ohne Beleg (erfundene Person) verworfen', !body.includes('Sandra'));
  check('Neue Einträge als KI-Vermutung markiert', (await page.locator('.badge.vermutung').count()) === 3);
  await page.locator('.mlist li', { hasText: 'Marco' }).locator('[data-a=ok]').click();
  await page.waitForTimeout(200);
  check('Bestätigen', (await page.locator('.mlist li', { hasText: 'Marco' }).locator('.badge.bestaetigt').count()) === 1);

  // Bearbeiten durch den Autor
  await page.locator('.mlist li', { hasText: 'Marco' }).locator('[data-a=edit]').click();
  await page.fill('.mform [name=aliases]', 'mein Bruder');
  await page.fill('.mform [name=beschreibung]', 'Älterer Bruder, Schreiner');
  await page.click('.dlg .btn.primary'); await page.waitForTimeout(200);
  check('Autor kann Einträge bearbeiten', (await page.textContent('.mlist')).includes('Schreiner'));

  // Eigener Eintrag
  await page.click('#gmAdd');
  await page.fill('.mform [name=name]', 'Klinik Südhang');
  await page.selectOption('.mform [name=art]', 'ort');
  await page.click('.dlg .btn.primary'); await page.waitForTimeout(200);
  check('Eigener Eintrag mit Status «Vom Autor»', (await page.locator('.mlist li', { hasText: 'Klinik Südhang' }).locator('.badge.autor').count()) === 1);

  // Chronologie und Kapitelübersicht
  await page.click('#gmView [data-v=chronik]');
  check('Chronologie zeigt datiertes Ereignis', (await page.textContent('.chron')).includes('Sommer 1998'));
  await page.click('#gmView [data-v=kapitel]');
  check('Kapitelzusammenfassung gespeichert', (await page.textContent('.chsum')).includes('zieht 1998 nach Zürich'));

  // Kontext wird beim Lektorat mitgeschickt
  await page.keyboard.press('Meta+Shift+K'); await page.waitForSelector('#lkRoles');
  await page.click('#lkRoles [data-r=korrektor]');
  await page.click('#lkAll'); await page.waitForTimeout(600);
  const last = await page.evaluate(() => window.__prompts[window.__prompts.length - 1]);
  check('Lektorat bekommt passende Gedächtniseinträge', last.includes('BUCHGEDÄCHTNIS') && last.includes('Schreiner') && !last.includes('Klinik Südhang'));

  // Stimme
  await page.keyboard.press('Meta+Shift+M'); await page.waitForSelector('#gmView');
  await page.click('#gmView [data-v=stimme]');
  await page.click('#gmStilKi');
  await page.waitForSelector('.dlg >> text=Vorschlag für dein Stilprofil'); await page.click('.dlg .btn.primary');
  await page.waitForTimeout(300);
  check('Stilprofil übernommen', (await page.inputValue('#gmStil')).includes('Ich-Perspektive'));
  await page.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/stimme.png' });

  // Alles nach Neuladen vorhanden, auch im Export
  await page.waitForTimeout(1800);
  await page.reload(); await page.waitForSelector('.book'); await page.click('.book >> text=Lektorat-Test'); await page.waitForSelector('#studio:not(.hidden)');
  await page.keyboard.press('Meta+Shift+M'); await page.waitForSelector('#gmView');
  await page.click('#gmView [data-v=eintraege]');
  await page.waitForSelector('.mlist');
  check('Gedächtnis nach Neuladen vorhanden', (await page.textContent('.mlist')).includes('Schreiner'));
  await page.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/gedaechtnis.png' });
  await page.keyboard.press('Meta+Shift+K'); await page.waitForSelector('#lkRoles');
  await page.screenshot({ path: '/tmp/claude-0/s/067917776692/scratchpad/lektorat.png' });
  check('Gedanke mit Textvorschlägen abgelegt', await (async () => { await page.click('[data-tab=gedanken]'); await page.waitForSelector('.nlist'); return (await page.textContent('.nlist')).includes('Klappentext'); })());

  check('Keine Skriptfehler', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' bestanden, ' + failed + ' fehlgeschlagen');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });

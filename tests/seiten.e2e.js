/* Browser-Test Phase 7: Seitenansicht, Live-Prüfung, Änderungen und Kommentare im Text. Ausführen: node tests/seiten.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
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
const SHOT = process.env.SHOT || fs.mkdtempSync(path.join(os.tmpdir(), 'ww-p7-'));

const mock = `(() => {
  window.__saved = [];
  const downloads = { save: async ({ filename, data }) => {
    const buf = new Uint8Array(await (data instanceof Blob ? data.arrayBuffer() : new Blob([data]).arrayBuffer()));
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    window.__saved.push({ filename, b64: btoa(bin) });
    return { status: 'saved' };
  } };
  const sample = async prompt => {
    await new Promise(r => setTimeout(r, 80));
    const blocks = [...prompt.matchAll(/\\[(b\\w+)\\]\\n([^\\n]*)/g)].map(m => ({ id: m[1], text: m[2] }));
    return { text: JSON.stringify({ bloecke: blocks.map(b => ({ id: b.id, aenderungen: b.text.includes('sehr sehr müde') ? [{ alt: 'sehr sehr müde', neu: 'erschöpft', grund: 'Wiederholung, stärkeres Wort', art: 'stil', sicher: false }] : [] })), hinweise: [] }) };
  };
  window.claude = { use: async n => n === 'downloads' ? downloads : n === 'sample' ? sample : null };
})();`;

const P = 'Im Winter danach war ich oft allein in der Wohnung, und die Abende wurden lang. Ich las, kochte für mich und schrieb Briefe, die ich nie abschickte. Mein Bruder rief jeden Sonntag an und fragte, wie es mir gehe.';

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await ctx.addInitScript(mock);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.click('#newBook'); await page.fill('#nbT', 'Seitentest'); await page.fill('#nbA', 'Andrea Muster'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  const saved = () => page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  const setHtml = async html => { await page.evaluate(h => { const ed = document.querySelector('#editor'); ed.innerHTML = h; ed.dispatchEvent(new InputEvent('input', { bubbles: true })); }, html); await saved(); await page.waitForTimeout(400); };
  const pages = () => page.evaluate(() => +document.querySelector('#pageNav').dataset.pages);

  /* ---------- A. Seitenansicht ---------- */
  await page.fill('#chTitle', 'Der Winter'); await page.press('#chTitle', 'Enter');
  const body = '<h2>Allein</h2>' + Array.from({ length: 34 }, (_, i) => '<p>' + P + '</p>' + (i === 15 ? '<hr class="scene">' : '') + (i === 24 ? '<h3>Ein Brief</h3>' : '')).join('');
  await setHtml(body);
  check('Seitenansicht ist Standard', await page.evaluate(() => document.querySelector('#studio').classList.contains('pages')));
  const n1 = await pages();
  check('Mehrere Seiten berechnet', n1 >= 4, n1);
  check('Seitenzahl in der Navigation', /Seite 1 von \d+/.test(await page.textContent('#pgNum')));
  check('Seitenhintergründe gezeichnet', (await page.$$('.pg')).length === n1);
  const geom = await page.evaluate(() => {
    const sh = document.querySelector('#sheet'), st = getComputedStyle(sh), top = parseFloat(st.getPropertyValue('--ptop')), bot = parseFloat(st.getPropertyValue('--pbot'));
    const sr = sh.getBoundingClientRect(), pg = [...document.querySelectorAll('.pg')].map(p => ({ a: p.offsetTop + top, b: p.offsetTop + p.offsetHeight - bot }));
    const bad = []; let lines = 0;
    for (const el of document.querySelectorAll('#editor > *')) {
      if (el.tagName === 'HR') continue;
      const r = document.createRange(); r.selectNodeContents(el);
      let last = -99;
      for (const c of r.getClientRects()) {
        if (c.height < 3) continue; const y = c.top - sr.top, mid = y + c.height / 2;
        if (Math.abs(y - last) < 3) continue; last = y; lines++;
        if (!pg.some(p => mid > p.a && mid < p.b)) bad.push(Math.round(y));
      }
    }
    // Überschrift nie allein am Seitenende
    const sheetTop = sr.top, ohne = [];
    document.querySelectorAll('#editor h2, #editor h3').forEach(h => { const y = h.getBoundingClientRect().bottom - sheetTop; const p = pg.find(q => y > q.a && y < q.b); if (p && p.b - y < 2 * parseFloat(st.getPropertyValue('--plh'))) ohne.push(h.textContent); });
    return { bad, lines, ohne };
  });
  check('Keine Zeile im Seitenrand oder zwischen den Seiten', geom.bad.length === 0 && geom.lines > 100, JSON.stringify(geom.bad.slice(0, 5)) + ' / ' + geom.lines);
  check('Zwischentitel bleibt bei seinem Text (nicht allein am Seitenende)', geom.ohne.length === 0, geom.ohne.join(','));
  await page.screenshot({ path: path.join(SHOT, 'p7-seiten.png') });

  // Gespeichertes HTML enthält keine Seitenbänder
  await page.evaluate(() => { window.__saved = []; });
  await page.keyboard.press('Control+k'); await page.fill('.palette input', 'Projektdatei'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 8000 });
  let proj = JSON.parse(Buffer.from(await page.evaluate(() => window.__saved[0].b64), 'base64').toString('utf8'));
  const html0 = proj.chapters[0].html;
  check('Gesicherter Text ohne Seitenbänder (kein pb, kein style)', !/class="pb|style=|--pb/.test(html0) && html0.includes('<h3>Ein Brief</h3>'));

  // Tippen am Seitenende und Rückgängig
  const before = await page.evaluate(() => document.querySelector('#editor').innerText);
  const pbPara = await page.evaluate(() => { const el = document.querySelector('#editor .pb'); return [...document.querySelector('#editor').children].indexOf(el); });
  await page.evaluate(i => { const el = document.querySelector('#editor').children[i]; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); w.nextNode(); const t = w.currentNode; const r = document.createRange(); r.setStart(t, 10); r.collapse(true); document.querySelector('#editor').focus(); getSelection().removeAllRanges(); getSelection().addRange(r); }, pbPara);
  await page.keyboard.type(' WORTWERK-TEST', { delay: 5 });
  await page.waitForTimeout(500);
  const typed = await page.evaluate(() => document.querySelector('#editor').innerText.includes('WORTWERK-TEST'));
  let undos = 0;
  for (; undos < 30 && await page.evaluate(b => document.querySelector('#editor').innerText !== b, before); undos++) { await page.keyboard.press('Control+z'); await page.waitForTimeout(30); }
  console.log('     (Rückgängig-Schritte: ' + undos + ')');
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => document.querySelector('#editor').innerText);
  const dpos = [...before].findIndex((c, i) => c !== after[i]);
  check('Tippen im umbrochenen Absatz und Rückgängig stellen den Text wieder her', typed && after === before, JSON.stringify([before.length, after.length, before.slice(dpos - 20, dpos + 20), after.slice(dpos - 20, dpos + 20)]));
  check('Nach dem Tippen weiterhin sauber umbrochen', (await page.$$('#editor .pb')).length > 0);

  // Navigation
  await page.click('#pgNext'); await page.waitForTimeout(300);
  check('Nächste Seite springt auf Seite 2', /Seite 2 von/.test(await page.textContent('#pgNum')));
  const caretPage = await page.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); const pg = document.querySelectorAll('.pg')[1].getBoundingClientRect(); return r.top >= pg.top && r.top <= pg.bottom; });
  check('Cursor steht danach oben auf Seite 2', caretPage);
  await page.keyboard.press('Control+Alt+ArrowDown'); await page.waitForTimeout(300);
  check('⌥⌘↓ blättert weiter', /Seite 3 von/.test(await page.textContent('#pgNum')));
  await page.click('#pgNum'); await page.waitForSelector('.pglist');
  check('Seitenübersicht listet alle Seiten', (await page.$$('.pglist li')).length === n1);
  await page.click('.pglist [data-p="' + n1 + '"]'); await page.waitForTimeout(300);
  check('Klick in der Übersicht springt zur letzten Seite', (await page.textContent('#pgNum')).startsWith('Seite ' + n1 + ' von'));
  // Kapitelgrenze: weiter ins nächste Kapitel
  await page.click('#addChapter'); await page.waitForTimeout(400);
  await page.fill('#chTitle', 'Frühling'); await page.press('#chTitle', 'Enter');
  await setHtml('<p>Im Frühling ging ich zum ersten Mal in die Gruppe. Ich sagte nichts.</p>');
  await page.click('#pgPrev'); await page.waitForTimeout(600);
  const back = [await page.inputValue('#chTitle'), await page.textContent('#pgNum')];
  check('Zurück auf Seite 1 öffnet das vorherige Kapitel auf der letzten Seite', back[0] === 'Der Winter' && back[1].startsWith('Seite ' + n1 + ' von'), back.join(' / '));
  await page.click('#pgNext'); await page.waitForTimeout(600);
  check('Weiter auf der letzten Seite öffnet das nächste Kapitel', (await page.inputValue('#chTitle')) === 'Frühling' && /Seite 1 von 1/.test(await page.textContent('#pgNum')));
  check('Am Buchende ist «weiter» gesperrt', await page.isDisabled('#pgNext'));

  // Umschalten auf Endlosansicht
  await page.click('.chapters li:first-child'); await page.waitForTimeout(500);
  await page.click('#pagesBtn'); await page.waitForTimeout(300);
  check('Endlosansicht: keine Seiten, keine Bänder', !(await page.evaluate(() => document.querySelector('#studio').classList.contains('pages'))) && (await page.$$('#editor .pb, #editor .pbt, .pg')).length === 0 && await page.isHidden('#pageNav'));
  await page.click('#pagesBtn'); await page.waitForTimeout(300);
  check('Wieder Seitenansicht', (await pages()) === n1);
  check('Seitenformat folgt dem Buchsatz', await page.evaluate(() => { const w = parseFloat(getComputedStyle(document.querySelector('#sheet')).getPropertyValue('--pw')), h = document.querySelector('.pg').offsetHeight; return Math.abs(h / w - 205 / 125) < 0.02; }));

  /* ---------- B. Live-Prüfung ---------- */
  await setHtml('<p>Ich wusste dass es schwer wird. Der Abend war lang , und niemand sprach.</p><p>Das war war schlimm. Dann kam er nach Hause</p><p>Er sagte "Hallo" und ging... Es war spät.</p><p>Letzter Absatz.</p>');
  await page.evaluate(() => { const ed = document.querySelector('#editor'); const r = document.createRange(); r.selectNodeContents(ed.lastChild); r.collapse(false); ed.focus(); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await page.waitForTimeout(700);
  const hl = await page.evaluate(() => ({ lf: [...(CSS.highlights.get('lf') || [])].map(r => r.toString()), lh: [...(CSS.highlights.get('lh') || [])].map(r => r.toString()) }));
  check('Rot: Leerzeichen vor Komma, doppeltes Wort, fehlender Schlusspunkt', hl.lf.includes(' ,') && hl.lf.includes('war war') && hl.lf.includes('Hause'), JSON.stringify(hl.lf));
  check('Blau: Komma vor «dass», gerade Anführungszeichen, drei Punkte', hl.lh.includes('wusste dass') && hl.lh.includes('"') && hl.lh.includes('...'), JSON.stringify(hl.lh));
  const clickOn = async (name, text) => {
    const pt = await page.evaluate(([n, t]) => { const r = [...CSS.highlights.get(n)].find(x => x.toString() === t); const c = r.getClientRects()[0]; return { x: c.left + c.width / 2, y: c.top + c.height / 2 }; }, [name, text]);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForSelector('#inpop:not(.hidden)');
  };
  await clickOn('lh', 'wusste dass');
  check('Klick auf die Markierung zeigt Erklärung und Korrektur', /Nebensatz/.test(await page.textContent('#inpop')) && /Komma vor «dass» setzen/.test(await page.textContent('#inpop')));
  await page.click('#inpop [data-a="fix"]'); await page.waitForTimeout(500);
  check('Korrektur setzt das Komma', (await page.textContent('#editor p')).startsWith('Ich wusste, dass es schwer wird.'));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
  check('Rückgängig nimmt die Korrektur zurück', (await page.textContent('#editor p')).startsWith('Ich wusste dass es'));
  await page.waitForTimeout(400);
  await clickOn('lf', ' ,');
  await page.click('#inpop [data-a="fix"]'); await page.waitForTimeout(500);
  check('Leerzeichen vor Komma entfernt', (await page.textContent('#editor p')).includes('war lang, und niemand'));
  await page.waitForTimeout(300);
  await clickOn('lf', 'war war');
  await page.click('#inpop [data-a="ign"]'); await page.waitForTimeout(400);
  check('Ignorieren entfernt die Markierung', !(await page.evaluate(() => [...CSS.highlights.get('lf')].some(r => r.toString() === 'war war'))));
  check('Ignorieren speichert keinen Manuskripttext in den Einstellungen', await page.evaluate(() => { const p = localStorage.getItem('wortwerk-prefs'); return p.includes('liveIgnore') && !p.includes('war war'); }));
  // Absatz, in dem geschrieben wird: kein Schlusspunkt-Fehler
  await page.evaluate(() => { const ed = document.querySelector('#editor'); const p = document.createElement('p'); p.textContent = 'Ich schreibe gerade an diesem Satz'; ed.append(p); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); ed.focus(); getSelection().removeAllRanges(); getSelection().addRange(r); ed.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await page.waitForTimeout(800);
  check('Kein Fehler im gerade geschriebenen Absatz', !(await page.evaluate(() => [...CSS.highlights.get('lf')].some(r => r.toString() === 'Satz'))));
  await page.evaluate(() => { const ed = document.querySelector('#editor'); const r = document.createRange(); r.selectNodeContents(ed.firstChild); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await page.waitForTimeout(800);
  check('Nach dem Verlassen des Absatzes: fehlender Punkt markiert', await page.evaluate(() => [...CSS.highlights.get('lf')].some(r => r.toString() === 'Satz')));
  await page.screenshot({ path: path.join(SHOT, 'p7-live.png') });

  /* ---------- C. Kommentare ---------- */
  await setHtml('<p>Mein Vater trank jeden Abend zwei Flaschen Wein. Wir Kinder taten so, als merkten wir nichts.</p><p>Die Mutter schwieg. Ich war sehr sehr müde von allem.</p>');
  await page.evaluate(() => { const p = document.querySelector('#editor p'); const t = p.firstChild; const r = document.createRange(); const i = t.data.indexOf('zwei Flaschen'); r.setStart(t, i); r.setEnd(t, i + 13); document.querySelector('#editor').focus(); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await page.keyboard.press('Control+Alt+a');
  await page.waitForSelector('#komText');
  await page.fill('#komText', 'Waren es wirklich zwei? Mit Marco klären.');
  await page.click('.dlg .btn.primary');
  await page.waitForSelector('.komcol .kom');
  check('Kommentar erscheint am Rand mit Text', (await page.textContent('.komcol .kom')).includes('Mit Marco klären'));
  check('Kommentierte Stelle ist gelb markiert', await page.evaluate(() => [...CSS.highlights.get('kom')].map(r => r.toString()).join() === 'zwei Flaschen'));
  check('Kommentar steht auf Höhe der Stelle', await page.evaluate(() => { const r = [...CSS.highlights.get('kom')][0].getBoundingClientRect(), c = document.querySelector('.komcol .kom').getBoundingClientRect(); return Math.abs(r.top - c.top) < 6; }));
  check('Kommentar verändert den Text nicht', !(await page.evaluate(() => document.querySelector('#editor').innerHTML.includes('Marco'))));
  await page.screenshot({ path: path.join(SHOT, 'p7-kommentar.png') });
  // Text davor verändern: Kommentar bleibt verankert
  await page.evaluate(() => { const p = document.querySelector('#editor p'); p.firstChild.data = 'Damals: ' + p.firstChild.data; document.querySelector('#editor').dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await saved(); await page.waitForTimeout(500);
  check('Kommentar bleibt nach Textänderung an der Stelle', await page.evaluate(() => [...CSS.highlights.get('kom')].map(r => r.toString()).join() === 'zwei Flaschen'));

  /* ---------- C. KI-Vorschläge direkt im Text ---------- */
  await page.evaluate(() => { const ps = document.querySelectorAll('#editor p'); const r = document.createRange(); r.selectNodeContents(ps[1]); r.collapse(true); document.querySelector('#editor').focus(); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await page.click('#kiBtn');
  if (await page.$('.dlg')) await page.click('.dlg .btn.primary');
  await page.waitForFunction(() => CSS.highlights.get('kio') && CSS.highlights.get('kio').size === 1, null, { timeout: 8000 });
  check('Offener KI-Vorschlag rot im Text markiert', await page.evaluate(() => [...CSS.highlights.get('kio')][0].toString() === 'sehr sehr müde'));
  await clickOn('kio', 'sehr sehr müde');
  check('Klick zeigt Vorschlag mit Annehmen/Ablehnen', /erschöpft/.test(await page.textContent('#inpop')) && !!(await page.$('#inpop [data-a="ok"]')));
  await page.click('#inpop [data-a="ok"]'); await page.waitForTimeout(500);
  check('Angenommen: Text geändert und rot als Änderung markiert', (await page.textContent('#editor')).includes('Ich war erschöpft von allem') && await page.evaluate(() => [...CSS.highlights.get('kid')].map(r => r.toString()).join() === 'erschöpft'));
  await clickOn('kid', 'erschöpft');
  check('Klick auf die Änderung zeigt alt → neu', /sehr sehr müde/.test(await page.textContent('#inpop')));
  await page.click('#inpop [data-a="undo"]'); await page.waitForTimeout(500);
  check('Rückgängig direkt im Text', (await page.textContent('#editor')).includes('Ich war sehr sehr müde von allem'));
  await page.waitForFunction(() => CSS.highlights.get('kio').size === 1);
  await clickOn('kio', 'sehr sehr müde');
  await page.click('#inpop [data-a="kom"]'); await page.waitForTimeout(600);
  check('Vorschlag als Kommentar an den Rand', (await page.$$('.komcol .kom')).length === 2 && (await page.textContent('.komcol')).includes('Vorschlag: «erschöpft»'));
  await page.screenshot({ path: path.join(SHOT, 'p7-ki.png') });

  // Persistenz nach Neuladen
  await saved();
  await page.reload(); await page.waitForSelector('.book'); await page.click('.book'); await page.waitForSelector('#studio:not(.hidden)');
  await page.click('.chapters li:first-child'); await page.waitForTimeout(800);
  check('Kommentare überstehen das Neuladen', (await page.$$('.komcol .kom')).length === 2);

  // Projektdatei und Word-Export
  await page.evaluate(() => { window.__saved = []; });
  await page.keyboard.press('Control+k'); await page.fill('.palette input', 'Projektdatei'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 8000 });
  proj = JSON.parse(Buffer.from(await page.evaluate(() => window.__saved[0].b64), 'base64').toString('utf8'));
  check('Projektdatei enthält die Kommentare', proj.chapters[0].kommentare && proj.chapters[0].kommentare.length === 2 && proj.chapters[0].kommentare[0].quote === 'zwei Flaschen');
  await page.evaluate(() => { window.__saved = []; });
  await page.keyboard.press('Control+k'); await page.fill('.palette input', 'Word'); await page.keyboard.press('Enter');
  await page.waitForSelector('.dlg'); check('Word-Export fragt nach den Kommentaren', /Kommentare mitnehmen/.test(await page.textContent('.dlg')));
  await page.click('.dlg .btn.primary');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 8000 });
  const docx = Buffer.from(await page.evaluate(() => window.__saved[0].b64), 'base64');
  const z = fflate.unzipSync(new Uint8Array(docx));
  const doc = Buffer.from(z['word/document.xml']).toString(), com = z['word/comments.xml'] ? Buffer.from(z['word/comments.xml']).toString() : '';
  check('DOCX enthält Word-Kommentare an der richtigen Stelle', /<w:commentRangeStart w:id="0"\/><w:r><w:t xml:space="preserve">zwei Flaschen<\/w:t><\/w:r><w:commentRangeEnd w:id="0"\/>/.test(doc) && com.includes('Mit Marco klären'));
  const docxPath = path.join(SHOT, 'p7-kommentare.docx'); fs.writeFileSync(docxPath, docx);
  try {
    const out = execFileSync('python3', ['-c', 'import docx,sys; d=docx.Document(sys.argv[1]); c=list(d.comments); print(len(c)); print(" / ".join(x.text for x in c))', docxPath]).toString();
    check('python-docx liest die Kommentare', out.startsWith('2') && out.includes('Mit Marco'), out);
  } catch (e) { check('python-docx liest die Kommentare', false, e.message); }
  // Kommentar erledigen und Rückgängig
  if (await page.evaluate(() => document.querySelector('#komCol').classList.contains('pins'))) { await page.click('.komcol .kom .pin'); await page.click('#inpop [data-a="del"]'); }
  else await page.click('.komcol .kom [data-a="del"]');
  await page.waitForTimeout(400);
  check('Kommentar erledigt', (await page.$$('.komcol .kom')).length === 1);
  await page.click('.toast button'); await page.waitForTimeout(500);
  check('Rückgängig bringt ihn zurück', (await page.$$('.komcol .kom')).length === 2);

  /* ---------- Leistung: 70'000 Wörter ---------- */
  await page.click('#addChapter'); await page.waitForTimeout(400);
  const big = Array.from({ length: 1700 }, (_, i) => '<p>' + P + ' Absatz ' + i + '.</p>').join('');
  const t0 = Date.now();
  await page.evaluate(h => { const ed = document.querySelector('#editor'); ed.innerHTML = h; ed.dispatchEvent(new InputEvent('input', { bubbles: true })); }, big);
  await page.waitForFunction(() => +document.querySelector('#pageNav').dataset.pages > 100, null, { timeout: 20000 });
  const ms = await page.evaluate(() => +document.querySelector('#pageNav').dataset.ms);
  const np = await pages();
  check('Langes Kapitel (≈70\'000 Wörter): Umbruch in unter 1 s (' + ms + ' ms, ' + np + ' Seiten)', ms < 1000);
  const tKey = await page.evaluate(async () => { const ed = document.querySelector('#editor'); const r = document.createRange(); r.selectNodeContents(ed.children[800]); r.collapse(false); ed.focus(); getSelection().removeAllRanges(); getSelection().addRange(r); const t = performance.now(); document.execCommand('insertText', false, 'x'); return performance.now() - t; });
  check('Tippen bleibt flüssig (' + Math.round(tKey) + ' ms pro Zeichen)', tKey < 50);

  check('Keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const fails = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - fails) + '/' + results.length + ' bestanden');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

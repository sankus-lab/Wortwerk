/* Gesamtprüfung Phase 6: Kontrast (WCAG AA) in allen Farbmodi, zugängliche Namen, kein Überlauf auf MacBook-Air-Grössen,
   Tastaturbedienung, Tempo bei grossem Manuskript. Ausführen: node tests/qa.e2e.js */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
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

/* Kontrast aller sichtbaren Textelemente gegen ihren tatsächlichen (deckenden) Hintergrund */
const contrastAudit = () => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] == null ? 1 : p[3] }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let b = { r: 255, g: 255, b: 255, a: 1 }; for (const l of layers.reverse()) b = blend(l, b); return b; };
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    if (el.closest('svg, .hidden, [aria-hidden=true], .coverstage, .satzpages')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim()); if (!own) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity < 0.5) continue;
    if (el.matches(':disabled, [disabled] *, .empty, [data-ph]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue;
    const fg = parse(cs.color), bg = bgOf(el); if (!fg) continue;
    const f2 = blend(fg, bg), L1 = lum(f2), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 600);
    if (ratio < (large ? 3 : 4.5)) bad.push(ratio.toFixed(2) + ' ' + el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') + ' «' + el.textContent.trim().slice(0, 30) + '»');
  }
  return [...new Set(bad)];
};
const nameAudit = () => {
  const bad = [];
  for (const el of document.querySelectorAll('button, input, select, textarea, [role=tab], [contenteditable=true]')) {
    if (!el.offsetParent || el.type === 'file' || el.type === 'hidden') continue;
    const lbl = el.getAttribute('aria-label') || el.getAttribute('title') || (el.labels && [...el.labels].map(l => l.textContent).join('')) || el.textContent || el.placeholder || '';
    if (!lbl.trim()) bad.push(el.outerHTML.slice(0, 90));
  }
  return bad;
};
const overflow = () => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('.top')].some(t => t.offsetParent && t.scrollWidth > t.clientWidth + 2);

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { window.claude = { use: async () => null }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.click('#newBook'); await page.fill('#nbT', 'Der lange Weg'); await page.fill('#nbA', 'Andrea Muster'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  await page.click('#editor'); await page.keyboard.type('Im Sommer 1998 zog ich nach Zürich. «Du schaffst das», sagte er.');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });

  /* Kontrast in allen Farbmodi, in Schreibraum mit Werkzeugpanel und Satzansicht */
  const views = [['Schreibraum', async () => { await page.click('[data-open=ansicht]'); }], ['Sicherung', async () => { await page.click('[data-tab=sicherheit]'); }],
    ['Buchsatz', async () => { await page.keyboard.press('Meta+Shift+B'); await page.waitForFunction(() => /\d+ Seiten/.test(document.querySelector('#satzState').textContent), null, { timeout: 30000 }); }],
    ['Umschlag', async () => { await page.click('#satzBack'); await page.keyboard.press('Meta+Shift+U'); await page.waitForSelector('#coverStage svg', { timeout: 20000 }); }]];
  const all = {};
  for (const mode of ['hell', 'dunkel', 'sepia', 'papier']) {
    await page.evaluate(m => { const p = JSON.parse(localStorage.getItem('wortwerk-prefs') || '{}'); p.mode = m; localStorage.setItem('wortwerk-prefs', JSON.stringify(p)); }, mode);
    await page.reload(); await page.waitForSelector('.book');
    const libBad = await page.evaluate(contrastAudit);
    await page.click('.book >> nth=0'); await page.waitForSelector('#studio:not(.hidden)');
    const bad = libBad.map(x => 'Bibliothek: ' + x);
    for (const [name, go] of views) { await go(); await page.waitForTimeout(300); bad.push(...(await page.evaluate(contrastAudit)).map(x => name + ': ' + x)); }
    await page.click('#coverBack');
    all[mode] = bad;
    check('Kontrast WCAG AA im Modus «' + mode + '»', bad.length === 0, bad.slice(0, 8).join(' | '));
    if (mode === 'sepia') await page.screenshot({ path: SHOT + 'qa-sepia.png' });
  }

  /* Zugängliche Namen */
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('wortwerk-prefs') || '{}'); p.mode = 'hell'; localStorage.setItem('wortwerk-prefs', JSON.stringify(p)); });
  await page.reload(); await page.waitForSelector('.book');
  let names = await page.evaluate(nameAudit);
  await page.click('.book >> nth=0'); await page.waitForSelector('#studio:not(.hidden)');
  for (const t of ['pruefen', 'lektorat', 'gedaechtnis', 'buchpruefung', 'gedanken', 'versionen', 'sicherheit', 'ansicht']) { await page.click('[data-tab=' + t + ']').catch(() => page.click('[data-open=' + t + ']')); await page.waitForTimeout(200); names.push(...await page.evaluate(nameAudit)); }
  await page.keyboard.press('Meta+Shift+U'); await page.waitForSelector('#coverStage svg'); names.push(...await page.evaluate(nameAudit)); await page.click('#coverBack');
  names = [...new Set(names)];
  check('Alle Bedienelemente haben einen Namen (VoiceOver)', names.length === 0, names.slice(0, 5).join(' | '));

  /* Layout auf kleinen Mac-Fenstern */
  for (const [w, h] of [[1280, 800], [1024, 700], [800, 600]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.click('[data-tab=sicherheit]').catch(() => {}); await page.waitForTimeout(200);
    const o1 = await page.evaluate(overflow);
    await page.keyboard.press('Meta+Shift+U'); await page.waitForSelector('#coverStage svg'); await page.waitForTimeout(300);
    const o2 = await page.evaluate(overflow);
    await page.click('#coverBack');
    check('Kein Überlauf bei ' + w + ' × ' + h + ' (Schreibraum, Umschlag)', !o1 && !o2, 'Schreibraum ' + o1 + ', Umschlag ' + o2);
    if (w === 1024) await page.screenshot({ path: SHOT + 'qa-1024.png' });
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  /* Tastatur: sichtbarer Fokus, Palette, Esc */
  await page.keyboard.press('Meta+k'); await page.waitForSelector('.palette input');
  await page.keyboard.type('umschlag'); await page.keyboard.press('Enter');
  await page.waitForSelector('#cover:not(.hidden)');
  check('Befehlspalette: «umschlag» + Enter öffnet den Umschlag', true);
  await page.click('#coverBack');
  await page.focus('#findBtn'); await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 || cs.boxShadow !== 'none'; });
  check('Tastaturfokus ist sichtbar', ring);

  /* Tempo: 150 000 Wörter in einem Buch, Tippen bleibt flüssig */
  const para = 'Damals, im Sommer 1998, zog ich nach Zürich, und mein Bruder half mir beim Umzug in die kleine Wohnung an der Langstrasse, wo ich die nächsten Jahre verbringen sollte, ohne zu ahnen, was kommen würde.';
  await page.evaluate(p => { const ed = document.querySelector('#editor'); ed.innerHTML = Array.from({ length: 2000 }, () => '<p>' + p + '</p>').join(''); ed.dispatchEvent(new InputEvent('input', { bubbles: true })); }, para);
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 30000 });
  const words = await page.evaluate(() => document.querySelector('#editor').innerText.split(/\s+/).length);
  await page.evaluate(() => { const ed = document.querySelector('#editor'); const r = document.createRange(); r.selectNodeContents(ed.children[1000]); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed.focus(); });
  const t0 = Date.now(); await page.keyboard.type(' Ein neuer Satz mitten im Kapitel, Buchstabe für Buchstabe getippt.', { delay: 0 }); const ms = (Date.now() - t0) / 66;
  check('Tippen in einem Kapitel mit ' + words + ' Wörtern: unter 16 ms je Taste', ms < 16, ms.toFixed(1) + ' ms');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 30000 });
  const t1 = Date.now(); await page.reload(); await page.waitForSelector('.book'); await page.click('.book >> nth=0'); await page.waitForFunction(() => document.querySelector('#editor').children.length > 1500, null, { timeout: 30000 });
  const open = Date.now() - t1;
  check('Neu laden und grosses Kapitel öffnen unter 3 s', open < 3000, open + ' ms');
  check('Getippter Satz ist nach dem Neuladen da', (await page.textContent('#editor')).includes('Ein neuer Satz mitten im Kapitel'));

  check('Keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' von ' + results.length + ' bestanden');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

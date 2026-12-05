/* Browser-Test Phase 6: Mac-App (Menü, Symbol, Fenster, Sicherung auf dem Mac, globales Kürzel), Tastenkürzel, lokale Schriften.
   Die Desktop-Schnittstelle wird nachgebildet; geprüft wird, was Wortwerk damit tut. Ausführen: node tests/mac.e2e.js */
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

const mock = `(() => {
  const log = window.__mac = { menu: null, icon: null, options: null, files: {}, trashed: [], shortcuts: {}, perm: JSON.parse(localStorage.getItem('__macperm') || 'null') || { 'full-access': 'prompt', shortcuts: 'prompt' }, asked: [], shown: 0 };
  const err = (c) => Object.assign(new Error(c + ': simuliert'), {});
  const fsx = {
    exists: async p => p in log.files || Object.keys(log.files).some(k => k.startsWith(p + '/')),
    mkdir: async () => {}, writeFile: async (p, d) => { if (log.perm['full-access'] !== 'granted') throw err('EPERM'); log.files[p] = String(d); },
    rename: async (a, b) => { log.files[b] = log.files[a]; delete log.files[a]; },
    readdir: async dir => Object.keys(log.files).filter(k => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map(k => ({ name: k.slice(dir.length + 1), isFile: true, isDirectory: false, isSymbolicLink: false }))
  };
  const desktop = {
    install: { state: async () => 'installed' },
    permissions: { state: async n => log.perm[n], request: async names => { names.forEach(n => { log.asked.push(n); log.perm[n] = 'granted'; }); localStorage.setItem('__macperm', JSON.stringify(log.perm)); return Object.assign({}, log.perm); }, manage: async () => {} },
    window: { setOptions: async o => { log.options = o; return { applied: 'now', reloading: false, options: o }; }, show: async () => { log.shown++; } },
    Menu: { setApplicationMenu: async t => { log.menu = t; } },
    app: { dock: { setIcon: async u => { log.icon = u; return { written: true }; } } },
    fs: fsx,
    shell: { trashItem: async p => { log.trashed.push(p); delete log.files[p]; }, openPath: async () => {} },
    globalShortcut: { register: async (a, cb) => { if (log.perm.shortcuts !== 'granted') { log.asked.push('shortcuts'); log.perm.shortcuts = 'granted'; localStorage.setItem('__macperm', JSON.stringify(log.perm)); } log.shortcuts[a] = cb; return true; }, unregister: async a => { delete log.shortcuts[a]; } }
  };
  window.claude = { use: async n => n === 'desktop' ? desktop : null };
})();`;

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // MacBook Air, Standardauflösung
  const external = [];
  ctx.on('request', q => { if (!q.url().startsWith(url) && !q.url().startsWith('data:')) external.push(q.url()); });
  await ctx.addInitScript(mock);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('.book');
  await page.waitForFunction(() => window.__mac.menu && window.__mac.icon, null, { timeout: 8000 });

  /* Fenster, Symbol, Menü */
  const mac = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('macapp'), opt: window.__mac.options, icon: window.__mac.icon.slice(0, 22), iconLen: window.__mac.icon.length,
    menu: window.__mac.menu.map(m => m.label || m.role), buch: window.__mac.menu.find(m => m.label === 'Buch').submenu.filter(i => i.label).map(i => i.label + '|' + (i.accelerator || '')) }));
  check('Fenster ohne Titelleiste, Mindestgrösse, feste Optionen', mac.cls && mac.opt.titleBarStyle === 'hiddenInset' && mac.opt.minWidth === 760, JSON.stringify(mac.opt));
  check('Eigenes App-Symbol als PNG unter 256 KB', mac.icon === 'data:image/png;base64,' && mac.iconLen < 256 * 1024 * 1.37, mac.iconLen);
  check('Menüleiste: Ablage, Bearbeiten, Darstellung, Buch, Fenster, Hilfe', mac.menu.join(',') === 'Ablage,editMenu,Darstellung,Buch,windowMenu,Hilfe', mac.menu.join(','));
  check('Menü «Buch» mit Kürzeln', mac.buch.includes('Umschlag gestalten|CmdOrCtrl+Shift+U') && mac.buch.includes('Buchsatz und PDF|CmdOrCtrl+Shift+B'), mac.buch.join(' / '));
  const icon = await page.evaluate(() => window.__mac.icon);
  fs.writeFileSync(SHOT + 'app-icon.png', Buffer.from(icon.split(',')[1], 'base64'));
  // Ampel-Knöpfe überdecken nichts: erster Knopf der Leiste beginnt rechts davon
  check('Keine Anfrage an fremde Server (Schriften lokal)', external.length === 0, external.join(' '));
  check('Bedienschrift Instrument Sans lokal geladen', await page.evaluate(() => document.fonts.check('15px "Instrument Sans"') && [...document.fonts].some(f => f.family.includes('Instrument Sans') && f.status === 'loaded')));

  /* Buch anlegen, Menü bedienen */
  await page.click('#newBook'); await page.fill('#nbT', 'Mein Weg'); await page.fill('#nbA', 'Andrea Muster'); await page.click('.dlg .btn.primary');
  await page.waitForSelector('#studio:not(.hidden)');
  await page.click('#editor'); await page.keyboard.type('Der erste Satz meines Buches.');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  const firstBtnX = await page.evaluate(() => document.querySelector('#studio .top button').getBoundingClientRect().left);
  check('Platz für die Fensterknöpfe links', firstBtnX >= 80, firstBtnX);
  const n0 = await page.locator('#chapters li').count();
  await page.evaluate(() => window.__mac.menu.find(m => m.label === 'Ablage').submenu.find(i => i.label === 'Neues Kapitel').click({}));
  await page.waitForTimeout(500);
  check('Menübefehl «Neues Kapitel» wirkt', (await page.locator('#chapters li').count()) === n0 + 1);
  // Kürzel gedrückt UND Menü ausgelöst: nur einmal ausführen
  const n1 = await page.locator('#chapters li').count();
  await page.keyboard.press('Meta+Shift+N');
  await page.evaluate(() => window.__mac.menu.find(m => m.label === 'Ablage').submenu.find(i => i.label === 'Neues Kapitel').click({}));
  await page.waitForTimeout(600);
  check('Kürzel und Menü lösen nicht doppelt aus', (await page.locator('#chapters li').count()) === n1 + 1, await page.locator('#chapters li').count());
  await page.evaluate(() => window.__mac.menu.find(m => m.label === 'Darstellung').submenu.find(i => i.label === 'Dunkel').click({}));
  check('Menü «Darstellung → Dunkel»', (await page.getAttribute('html', 'data-mode')) === 'dunkel');
  await page.screenshot({ path: SHOT + 'mac-dunkel.png' });
  await page.evaluate(() => window.__mac.menu.find(m => m.label === 'Darstellung').submenu.find(i => i.label === 'Hell').click({}));

  /* Tastenkürzel-Übersicht */
  await page.keyboard.press('Meta+/');
  await page.waitForSelector('.dlg .keys');
  const keys = await page.textContent('.dlg .keys');
  check('Tastenkürzel-Übersicht (⌘/)', keys.includes('Umschlag gestalten') && (keys.includes('⌘⇧U') || keys.includes('Strg+Umschalt+U')) && keys.includes('Gedanke festhalten'));
  await page.screenshot({ path: SHOT + 'mac-kuerzel.png' });
  await page.keyboard.press('Escape');

  /* Sicherung auf dem Mac: erst nach Zustimmung */
  check('Ohne Einschalten keine Datei und keine Rückfrage', await page.evaluate(() => Object.keys(window.__mac.files).length === 0 && window.__mac.asked.length === 0));
  await page.click('[data-open=sicherheit]');
  await page.waitForSelector('#mbOn');
  check('Sicherungsbereich erklärt Ort und Umfang', (await page.textContent('#tabBody')).includes('Wortwerk-Sicherungen'));
  await page.check('#mbOn');
  await page.waitForFunction(() => Object.keys(window.__mac.files).length === 1, null, { timeout: 8000 });
  const f = await page.evaluate(() => { const k = Object.keys(window.__mac.files)[0]; return { k, v: window.__mac.files[k], asked: window.__mac.asked }; });
  check('Zugriff wurde erst beim Einschalten erfragt', f.asked.join() === 'full-access', f.asked.join());
  check('Sicherung in «Dokumente/Wortwerk-Sicherungen», Name mit Datum', /^~\/Documents\/Wortwerk-Sicherungen\/Mein Weg \d{4}-\d{2}-\d{2}\.wortwerk\.json$/.test(f.k), f.k);
  const proj = JSON.parse(f.v);
  check('Gesicherte Datei ist eine vollständige Projektdatei mit dem Text', proj.meta.title === 'Mein Weg' && JSON.stringify(proj.chapters).includes('Der erste Satz meines Buches'));
  check('Keine halbfertige Datei liegen geblieben', await page.evaluate(() => !Object.keys(window.__mac.files).some(k => k.endsWith('.tmp'))));
  // Aufräumen: 32 alte Tagesdateien + heute → 30 bleiben; fremde Dateien bleiben unberührt
  await page.evaluate(() => {
    const dir = '~/Documents/Wortwerk-Sicherungen';
    for (let i = 1; i <= 32; i++) window.__mac.files[dir + '/Mein Weg 2025-01-' + String(i).padStart(2, '0') + '.wortwerk.json'] = '{}';
    window.__mac.files[dir + '/Mein Weg Notizen.txt'] = 'fremd'; window.__mac.files[dir + '/Anderes Buch 2025-01-01.wortwerk.json'] = '{}';
  });
  await page.click('#mbNow');
  await page.waitForFunction(() => window.__mac.trashed.length > 0, null, { timeout: 8000 });
  const after = await page.evaluate(() => ({ n: Object.keys(window.__mac.files).filter(k => /Mein Weg \d{4}/.test(k)).length, trashed: window.__mac.trashed, other: Object.keys(window.__mac.files).filter(k => !/Mein Weg \d{4}/.test(k)) }));
  check('Die neusten 30 Tagesdateien bleiben, ältere in den Papierkorb', after.n === 30 && after.trashed.length === 3 && after.trashed.every(t => /2025-01-0[123]/.test(t)), JSON.stringify(after.trashed));
  check('Fremde Dateien und andere Bücher bleiben unberührt', after.other.length === 2);
  // Beim Schliessen des Buches wird gesichert
  await page.click('#editor'); await page.keyboard.type(' Noch ein Satz.');
  await page.waitForFunction(() => document.querySelector('#saveStatus').textContent.includes('Gesichert'), null, { timeout: 8000 });
  await page.click('#toLib'); await page.waitForSelector('#library:not(.hidden)');
  const today = await page.evaluate(() => Object.entries(window.__mac.files).find(([k]) => k.includes(new Date().toISOString().slice(0, 4)) && /Mein Weg \d{4}-\d\d-\d\d/.test(k) && !k.includes('2025-01'))[1]);
  check('Beim Schliessen des Buches gesichert (neuster Stand)', today.includes('Noch ein Satz'));

  /* Globales Kürzel für Gedanken */
  await page.click('.book >> nth=0'); await page.waitForSelector('#studio:not(.hidden)');
  await page.click('[data-open=sicherheit]'); await page.waitForSelector('#gtOn');
  await page.check('#gtOn');
  await page.waitForFunction(() => Object.keys(window.__mac.shortcuts).length === 1);
  await page.click('#toLib'); await page.waitForSelector('#library:not(.hidden)');
  await page.evaluate(() => Object.values(window.__mac.shortcuts)[0]());
  await page.waitForSelector('.dlg textarea', { timeout: 8000 });
  check('Globales Kürzel öffnet das letzte Buch und die Gedankenablage', (await page.textContent('.dlg h3')) === 'Gedanke festhalten' && await page.evaluate(() => window.__mac.shown === 1));
  await page.fill('.dlg textarea', 'Idee aus dem Hintergrund'); await page.click('.dlg .btn.primary');
  await page.waitForTimeout(400);
  // Neustart: Kürzel wird ohne neue Rückfrage wieder eingerichtet
  await page.reload(); await page.waitForSelector('.book');
  await page.waitForFunction(() => window.__mac.menu, null, { timeout: 8000 });
  await page.waitForTimeout(500);
  check('Nach Neustart: Kürzel wieder aktiv', await page.evaluate(() => Object.keys(window.__mac.shortcuts).length === 1));

  check('Keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' von ' + results.length + ' bestanden');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

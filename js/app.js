/* Wortwerk – Oberfläche. */
{
  'use strict';
  const C = window.WWCore, S = window.WWStore;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = C.escapeHtml;
  const layer = $('#layer');

  /* ---------- Einstellungen (nur Bequemlichkeit, kein Manuskript) ---------- */
  const PREF_KEY = 'wortwerk-prefs';
  const prefs = Object.assign({ mode: 'auto', fs: 19, lh: 1.7, measure: 38, dim: false, typewriter: false, sessionGoal: 0,
    side: true, cmds: true, fillers: true, repeats: true, keepRaw: false, voice: '', rate: 1, last: {}, kiMode: 'vorschlaege', dictKiMode: 'formatieren', dictAuto: true, kiConsent: false, lekRolle: 'korrektor', lekInt: 'behutsam', satzZoom: 300, satzRahmen: false }, (() => {
    try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; }
  })());
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { } };

  function applyView() {
    const root = document.documentElement;
    let mode = prefs.mode;
    if (mode === 'auto') {
      const t = root.getAttribute('data-theme');
      const dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
      mode = dark ? 'dunkel' : 'hell';
    }
    if (mode === 'hell') root.removeAttribute('data-mode'); else root.setAttribute('data-mode', mode);
    root.style.setProperty('--fs', prefs.fs + 'px');
    root.style.setProperty('--lh', prefs.lh);
    root.style.setProperty('--measure', prefs.measure + 'em');
    $('#studio').classList.toggle('dim', !!prefs.dim && st.focus);
    if (typeof schedulePaginate === 'function' && st.cid) schedulePaginate(60);
  }
  new MutationObserver(applyView).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyView);

  /* ---------- Zustand ---------- */
  const st = {
    store: null, backendKind: '', dl: null, dict: null, tts: null, desktop: null,
    pid: null, meta: null, chapters: new Map(), cid: null,
    dirty: false, saving: false, saveAgain: false, saveTimer: 0, journalTimer: 0, firstDirty: 0, lastAuto: Date.now(), changedSinceAuto: false,
    focus: false, sessionStart: 0, sessionBase: 0, savedRange: null, find: { hits: [], i: -1 }, reading: null, showTrash: false
  };

  /* ---------- Kleine Bausteine: Meldung, Dialog ---------- */
  let toastTimer = 0;
  function toast(msg, action, fn, ms) {
    layer.querySelector('.toast')?.remove();
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status');
    const span = document.createElement('span'); span.textContent = msg; t.append(span);
    if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = () => { t.remove(); fn(); }; t.append(b); }
    layer.append(t);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), ms || (action ? 8000 : 3500));
  }

  /* dialog({title, text, html, input, okText, cancelText, danger, wide}) -> Promise<value|false> */
  function dialog(o) {
    return new Promise(res => {
      const v = document.createElement('div'); v.className = 'veil';
      const d = document.createElement('div'); d.className = 'dlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
      const h = document.createElement('h3'); h.textContent = o.title; d.append(h);
      if (o.text) { const p = document.createElement('p'); p.textContent = o.text; d.append(p); }
      if (o.node) d.append(o.node);
      let inp = null;
      if (o.input !== undefined) {
        inp = document.createElement(o.multiline ? 'textarea' : 'input');
        inp.className = o.multiline ? 'area' : ''; if (!o.multiline) Object.assign(inp.style, { width: '100%', fontSize: '16px', padding: '9px 10px', border: '1px solid var(--line)', borderRadius: '7px', background: 'var(--paper)' });
        inp.value = o.input; inp.placeholder = o.placeholder || ''; d.append(inp);
      }
      const row = document.createElement('div'); row.className = 'row';
      const close = val => { v.remove(); document.removeEventListener('keydown', key, true); res(val); };
      if (o.cancelText !== null) { const c = document.createElement('button'); c.className = 'btn'; c.textContent = o.cancelText || 'Abbrechen'; c.onclick = () => close(false); row.append(c); }
      const ok = document.createElement('button'); ok.className = 'btn ' + (o.danger ? 'danger' : 'primary'); ok.textContent = o.okText || 'OK';
      ok.onclick = () => {
        if (o.require && (!inp || inp.value.trim() !== o.require)) { inp && inp.focus(); return; }
        close(inp ? inp.value : true);
      };
      row.append(ok); d.append(row); v.append(d); layer.append(v);
      v.addEventListener('mousedown', e => { if (e.target === v) close(false); });
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        if (e.key === 'Enter' && (!o.multiline || e.metaKey || e.ctrlKey) && document.activeElement !== row.firstChild) { e.preventDefault(); ok.click(); }
      };
      document.addEventListener('keydown', key, true);
      (inp || ok).focus();
    });
  }

  function relTime(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return 'gerade eben';
    if (s < 3600) return 'vor ' + Math.round(s / 60) + ' Min.';
    if (s < 86400) return 'vor ' + Math.round(s / 3600) + ' Std.';
    const d = new Date(ts);
    return d.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  const clock = ts => new Date(ts).toLocaleString('de-CH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmt = n => n.toLocaleString('de-CH');

  /* ---------- Speicher verbinden ---------- */
  async function connect() {
    let backend = null, note = '', warn = false;
    try {
      if (window.claude && window.claude.use) {
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        const id = user ? await user.id() : null;
        if (db && id) { backend = S.DbBackend(db, id); note = 'Gespeichert in deinem Claude-Konto, privat (nur du hast Zugriff). Jeder Tastendruck wird zusätzlich auf diesem Gerät zwischengespeichert.'; }
      }
    } catch (e) { /* weiter mit lokalem Speicher */ }
    if (!backend) {
      try { backend = await S.IdbBackend(); note = 'Achtung: Dein Konto-Speicher ist nicht erreichbar. Wortwerk speichert vorläufig nur in diesem Browser. Exportiere dein Projekt regelmässig (Sicherung und Export).'; warn = true; }
      catch (e) { backend = S.MemoryBackend(); note = 'Achtung: Es ist kein dauerhafter Speicher verfügbar. Änderungen gehen beim Schliessen verloren. Bitte sofort exportieren.'; warn = true; }
    }
    const journal = await S.IdbJournal();
    st.store = new S.Store(backend, journal);
    st.backendKind = backend.kind;
    st.storageNote = note; st.storageWarn = warn;
    const n = $('#storageNote'); n.classList.toggle('warn', warn); n.lastChild.textContent = note;
  }

  async function lateCapabilities() {
    if (!window.claude || !window.claude.use) return;
    window.claude.use('downloads').then(d => st.dl = d).catch(() => {});
    window.claude.use('dictation').then(d => { st.dict = d; if (d) wireDictation(d); }).catch(() => {});
    window.claude.use('tts').then(t => st.tts = t).catch(() => {});
    window.claude.use('sample').then(s => { st.sample = s; $('#kiBtn').classList.toggle('hidden', !s); }).catch(() => {});
    window.claude.use('desktop').then(async d => {
      st.desktop = d;
      if (d && d.window && d.Menu) setupMacApp(d).catch(() => {});
      if (!d || !d.install) return;
      const s = await d.install.state().catch(() => 'unavailable');
      const b = $('#installApp');
      if (s === 'available') { b.classList.remove('hidden'); b.onclick = async () => { try { const r = await d.install.request(); if (r === 'installed') { b.classList.add('hidden'); toast('Wortwerk ist jetzt als App installiert.'); } } catch (e) { toast('Installation wurde nicht gestartet.'); } }; }
    }).catch(() => {});
  }

  /* ---------- Bibliothek ---------- */
  async function showLibrary() {
    if (st.pid) { await flush(); if (prefs.backup && prefs.backup.on) await macBackup(true).catch(() => {}); }
    stopReading(); stopDictation();
    st.pid = null; st.cid = null;
    $('#studio').classList.add('hidden'); $('#library').classList.remove('hidden');
    document.title = 'Wortwerk';
    await renderLibrary();
  }

  async function renderLibrary() {
    const ul = $('#books');
    let list;
    try { list = await st.store.listProjects(); } catch (e) { ul.innerHTML = '<li class="empty">Die Bibliothek konnte nicht geladen werden. Bitte später erneut öffnen.</li>'; return; }
    if (!list.length && !localStorage.getItem('wortwerk-seeded')) { await seedSample(); try { localStorage.setItem('wortwerk-seeded', '1'); } catch (e) { } list = await st.store.listProjects(); }
    const shown = list.filter(p => st.showTrash ? p.trashed : !p.trashed);
    $('#showTrash').textContent = st.showTrash ? 'Zurück zu den Büchern' : 'Papierkorb anzeigen' + (list.some(p => p.trashed) ? ' (' + list.filter(p => p.trashed).length + ')' : '');
    if (!shown.length) { ul.innerHTML = '<li class="empty">' + (st.showTrash ? 'Der Papierkorb ist leer.' : 'Noch kein Buch. Beginne mit «Neues Buch».') + '</li>'; return; }
    ul.innerHTML = shown.map(p => `<li class="book" data-id="${esc(p.id)}" tabindex="0">
      <span class="spine" aria-hidden="true"></span>
      <div><h2>${esc(p.title)}</h2><div class="sub">${esc([p.subtitle, p.author].filter(Boolean).join(' · ') || 'Ohne Untertitel')}${p.sample ? ' <span class="tag">Beispiel</span>' : ''}</div></div>
      <div class="stat">${p.trashed ? '<button class="btn" data-restore>Wiederherstellen</button> <button class="btn danger" data-purge>Endgültig löschen</button>'
        : fmt(p.words || 0) + ' Wörter<br>' + esc(relTime(p.updated))}</div></li>`).join('');
  }

  $('#books').addEventListener('click', async e => {
    const li = e.target.closest('.book'); if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest('[data-restore]')) { await st.store.restoreProject(id); return renderLibrary(); }
    if (e.target.closest('[data-purge]')) {
      const p = await st.store.getProject(id);
      const ok = await dialog({ title: 'Buch endgültig löschen?', text: '«' + p.title + '» wird mit allen Kapiteln und Versionen unwiderruflich gelöscht. Tippe zur Bestätigung «löschen».', input: '', placeholder: 'löschen', require: 'löschen', okText: 'Endgültig löschen', danger: true });
      if (ok !== false) { await st.store.purgeProject(id); toast('Buch gelöscht.'); renderLibrary(); }
      return;
    }
    if (!st.showTrash) openProject(id);
  });
  $('#books').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('book') && !st.showTrash) openProject(e.target.dataset.id); });
  $('#books').addEventListener('contextmenu', e => {
    const li = e.target.closest('.book'); if (!li || st.showTrash) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [
      ['Öffnen', () => openProject(li.dataset.id)],
      ['Titel und Autor bearbeiten', () => editBookMeta(li.dataset.id)],
      ['Als Projektdatei exportieren', async () => exportAs('wortwerk', li.dataset.id)],
      ['In den Papierkorb', async () => { await st.store.trashProject(li.dataset.id); renderLibrary(); toast('Buch im Papierkorb.', 'Rückgängig', async () => { await st.store.restoreProject(li.dataset.id); renderLibrary(); }); }]
    ]);
  });
  $('#showTrash').onclick = () => { st.showTrash = !st.showTrash; renderLibrary(); };

  $('#newBook').onclick = async () => {
    const node = document.createElement('div');
    node.innerHTML = '<label class="field">Titel<input id="nbT" value=""></label><label class="field">Untertitel (optional)<input id="nbS"></label><label class="field">Autor<input id="nbA" value="' + esc(prefs.author || '') + '"></label>';
    const ok = await dialog({ title: 'Neues Buch', node, okText: 'Anlegen' });
    if (ok === false) return;
    const title = node.querySelector('#nbT').value.trim() || 'Unbenanntes Buch';
    prefs.author = node.querySelector('#nbA').value.trim(); savePrefs();
    const m = await st.store.createProject({ title, subtitle: node.querySelector('#nbS').value.trim(), author: prefs.author });
    openProject(m.id);
  };

  async function editBookMeta(pid) {
    const p = await st.store.getProject(pid);
    const node = document.createElement('div');
    node.innerHTML = `<label class="field">Titel<input id="ebT" value="${esc(p.title)}"></label><label class="field">Untertitel<input id="ebS" value="${esc(p.subtitle || '')}"></label><label class="field">Autor<input id="ebA" value="${esc(p.author || '')}"></label>`;
    if (await dialog({ title: 'Buchangaben', node, okText: 'Speichern' }) === false) return;
    const m = await st.store.updateProject(pid, { title: node.querySelector('#ebT').value.trim() || p.title, subtitle: node.querySelector('#ebS').value.trim(), author: node.querySelector('#ebA').value.trim() });
    if (st.pid === pid) { st.meta = m; $('#bookTitle').textContent = m.title; } else renderLibrary();
  }

  async function seedSample() {
    const ch1 = C.textToHtml([
      'Dieses Beispielbuch zeigt dir, wie Wortwerk arbeitet. Du kannst es jederzeit in den Papierkorb legen.',
      '## Speichern',
      'Du musst nie speichern. Jeder Tastendruck wird sofort auf diesem Gerät zwischengespeichert und kurz danach in deinem Konto gesichert. Oben rechts steht «Gesichert», sobald alles angekommen ist. Zusätzlich legt Wortwerk alle zehn Minuten eine Version an und jeden Tag eine Tagessicherung.',
      '## Schnell und ohne Suchen',
      'Mit ⌘K öffnest du alle Befehle. Mit ⌘⇧G hältst du einen spontanen Gedanken fest, ohne deinen Text zu verlassen. Mit ⌘⇧F wechselst du in den Fokusmodus, mit Esc wieder hinaus.',
      '## Diktieren und Vorlesen',
      'Das Mikrofon oben startet das Diktat. Solange es läuft, siehst du unten eine grüne Leiste mit rotem Punkt. Sag «neuer Absatz», um einen Absatz zu beginnen. Der Lautsprecher liest dir dein Kapitel vor.'
    ].join('\n\n'));
    const ch2 = C.textToHtml([
      'Probiere hier die Schweizer Typografie aus: Öffne ⌘K und wähle «Schweizer Typografie anwenden».',
      'Er sah mich an und sagte: "Weißt du noch, wie groß der Garten damals war?" Ich wusste es nicht mehr ... nur dass der Weg  zum Haus lang war - länger als heute.',
      '* * *',
      'Danach wird aus den geraden Anführungszeichen «…», aus ß wird ss, und doppelte Leerzeichen verschwinden. Vorher legt Wortwerk eine Version an, damit du alles zurückholen kannst.'
    ].join('\n\n'));
    const m = await st.store.createProject({ title: 'Erste Schritte mit Wortwerk', subtitle: 'Ein Beispielbuch', author: 'Wortwerk',
      chapters: [{ title: 'Willkommen', html: ch1, status: 'fertig' }, { title: 'Probeseite', html: ch2 }] });
    await st.store.updateProject(m.id, { sample: true, words: C.countWords(C.htmlToText(ch1 + ch2)) });
  }

  /* ---------- Projekt öffnen ---------- */
  async function openProject(pid) {
    let meta;
    try { meta = await st.store.getProject(pid); } catch (e) { toast('Das Buch konnte nicht geöffnet werden.'); return; }
    if (!meta) return;
    st.pid = pid; st.meta = meta; prefs.lastBook = pid; savePrefs();
    const list = await st.store.listChapters(pid);
    st.chapters = new Map(list.map(c => [c.id, c]));
    $('#library').classList.add('hidden'); $('#studio').classList.remove('hidden');
    $('#studio').classList.toggle('noside', !prefs.side);
    $('#bookTitle').textContent = meta.title;
    document.title = meta.title + ' – Wortwerk';
    $$('.banner').forEach(b => b.remove());
    if (st.storageWarn) banner(st.storageNote, true);
    renderChapters();
    const want = prefs.last[pid];
    const first = meta.order.includes(want) ? want : meta.order[0];
    if (first) await openChapter(first); else { st.cid = null; showEmptyBook(); }
    checkRecovery();
    setTimeout(() => backgroundChecks(pid), 4000);
  }

  function showEmptyBook() {
    $('#chTitle').value = ''; editor.innerHTML = ''; editor.contentEditable = 'false';
    $('#chapterCrumb').textContent = 'Keine Kapitel';
  }

  function banner(text, warn, actions) {
    const b = document.createElement('div'); b.className = 'banner' + (warn ? ' warn' : '');
    const s = document.createElement('span'); s.textContent = text; b.append(s);
    (actions || []).forEach(([label, fn, primary]) => { const x = document.createElement('button'); x.className = 'btn' + (primary ? ' primary' : ''); x.textContent = label; x.onclick = () => fn(b); b.append(x); });
    const close = document.createElement('button'); close.className = 'link'; close.textContent = 'Ausblenden'; close.onclick = () => b.remove(); b.append(close);
    $('#banners').append(b);
    return b;
  }

  async function checkRecovery() {
    const pend = await st.store.pendingRecovery(st.pid).catch(() => []);
    if (!pend.length) return;
    const names = pend.map(p => '«' + p.header.title + '» (' + clock(p.entry.ts) + ')').join(', ');
    banner('Wortwerk hat ungesicherte Änderungen aus der letzten Sitzung gefunden: ' + names + '.', true, [
      ['Wiederherstellen', async b => {
        const done = await st.store.recover(st.pid);
        b.remove(); await reloadChapterList();
        if (st.cid && done.some(d => d.cid === st.cid)) await openChapter(st.cid, true);
        toast(done.length + (done.length === 1 ? ' Kapitel' : ' Kapitel') + ' wiederhergestellt. Der vorherige Stand liegt in den Versionen.');
      }, true],
      ['Verwerfen', async b => {
        for (const p of pend) { await st.store._version(p.header, p.entry.html, 'journal', 'Verworfener ungesicherter Stand'); await st.store.j.del(p.entry.cid); }
        b.remove(); toast('Verworfen. Der Text liegt trotzdem in den Versionen, falls du ihn doch brauchst.');
      }]
    ]);
  }

  async function backgroundChecks(pid) {
    if (st.pid !== pid) return;
    try {
      const n = await st.store.dailyBackup(pid);
      if (n) st.lastDailyInfo = 'Tagessicherung für ' + n + ' Kapitel angelegt.';
      const r = await st.store.checkIntegrity(pid);
      st.integrity = r;
      if (!r.ok && st.pid === pid) banner('Die Integritätsprüfung hat ' + r.problems.length + ' Auffälligkeit(en) gefunden.', true, [['Details', () => openAside('sicherheit'), true]]);
    } catch (e) { /* nächster Versuch beim nächsten Öffnen */ }
  }

  async function reloadChapterList() {
    st.meta = await st.store.getProject(st.pid);
    const list = await st.store.listChapters(st.pid);
    st.chapters = new Map(list.map(c => [c.id, c]));
    renderChapters();
  }

  /* ---------- Kapitelliste ---------- */
  const chList = $('#chapters');
  function renderChapters() {
    const order = st.meta.order;
    chList.innerHTML = order.map((id, i) => {
      const c = st.chapters.get(id); if (!c) return '';
      return `<li draggable="true" data-id="${esc(id)}" class="${id === st.cid ? 'on' : ''}" tabindex="0" title="Doppelklick: umbenennen">
        <span class="n">${i + 1}</span><span class="st ${esc(c.status || 'entwurf')}" aria-hidden="true"></span><span class="t">${esc(c.title)}</span><span class="w">${c.words ? fmt(c.words) : ''}</span></li>`;
    }).join('');
    updateTotals();
  }
  function updateTotals() {
    const total = st.meta.order.reduce((a, id) => a + ((st.chapters.get(id) || {}).words || 0), 0);
    $('#totalWords').textContent = fmt(total) + ' Wörter in ' + st.meta.order.length + ' Kapiteln';
    st.totalWords = total;
  }
  chList.addEventListener('click', e => { const li = e.target.closest('li'); if (li && li.dataset.id !== st.cid) openChapter(li.dataset.id); if (innerWidth <= 700) $('#studio').classList.remove('mobside'); });
  chList.addEventListener('keydown', e => { const li = e.target.closest('li'); if (li && e.key === 'Enter') openChapter(li.dataset.id); });
  chList.addEventListener('dblclick', e => { const li = e.target.closest('li'); if (li) renameChapter(li.dataset.id); });
  chList.addEventListener('contextmenu', e => {
    const li = e.target.closest('li'); if (!li) return; e.preventDefault();
    const id = li.dataset.id, i = st.meta.order.indexOf(id);
    menu(e.clientX, e.clientY, [
      ['Umbenennen', () => renameChapter(id)],
      ['Neues Kapitel danach', () => addChapter(i + 1)],
      ['Nach oben', () => moveChapter(id, -1), i === 0],
      ['Nach unten', () => moveChapter(id, 1), i === st.meta.order.length - 1],
      ['Version jetzt sichern', async () => { await flush(); await st.store.snapshot(id, 'manuell', 'Von Hand gesichert'); toast('Version gesichert.'); }],
      ['In den Papierkorb', () => trashChapter(id)]
    ]);
  });
  let dragId = null;
  chList.addEventListener('dragstart', e => { const li = e.target.closest('li'); dragId = li.dataset.id; li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
  chList.addEventListener('dragend', () => { dragId = null; $$('.chapters li').forEach(l => l.classList.remove('drag', 'over')); });
  chList.addEventListener('dragover', e => { e.preventDefault(); $$('.chapters li').forEach(l => l.classList.remove('over')); e.target.closest('li')?.classList.add('over'); });
  chList.addEventListener('drop', async e => {
    e.preventDefault(); const li = e.target.closest('li'); if (!li || !dragId || li.dataset.id === dragId) return;
    const order = st.meta.order.filter(x => x !== dragId);
    order.splice(order.indexOf(li.dataset.id), 0, dragId);
    st.meta = await st.store.reorder(st.pid, order); renderChapters();
  });

  async function moveChapter(id, d) {
    const o = st.meta.order.slice(), i = o.indexOf(id), j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    st.meta = await st.store.reorder(st.pid, o); renderChapters();
  }
  async function addChapter(index) {
    await flush();
    const h = await st.store.createChapter(st.pid, 'Kapitel ' + (st.meta.order.length + 1), index);
    st.chapters.set(h.id, h);
    st.meta = await st.store.getProject(st.pid);
    renderChapters(); await openChapter(h.id);
    $('#chTitle').focus(); $('#chTitle').select();
  }
  $('#addChapter').onclick = () => addChapter();
  async function renameChapter(id) {
    const c = st.chapters.get(id);
    const v = await dialog({ title: 'Kapitel umbenennen', input: c.title, okText: 'Umbenennen' });
    if (v === false || !v.trim()) return;
    const h = await st.store.updateChapter(id, { title: v.trim() }); st.chapters.set(id, h);
    if (id === st.cid) { $('#chTitle').value = h.title; $('#chapterCrumb').textContent = h.title; }
    renderChapters();
  }
  async function trashChapter(id) {
    if (id === st.cid) await flush();
    const c = st.chapters.get(id);
    st.meta = await st.store.trashChapter(st.pid, id);
    c.trashed = Date.now();
    if (id === st.cid) { const next = st.meta.order[0]; if (next) await openChapter(next); else { st.cid = null; showEmptyBook(); } }
    renderChapters();
    toast('«' + c.title + '» liegt im Papierkorb.', 'Rückgängig', async () => { st.meta = await st.store.restoreChapter(st.pid, id); c.trashed = null; renderChapters(); openChapter(id); });
  }

  /* ---------- Editor ---------- */
  const editor = $('#editor');
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { }

  const ALLOWED = { P: 'p', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', BLOCKQUOTE: 'blockquote', DIV: 'p', LI: 'p', EM: 'em', I: 'em', STRONG: 'strong', B: 'strong', BR: 'br', HR: 'hr' };
  const BLOCK = new Set(['p', 'h2', 'h3', 'blockquote']);
  function sanitize(html) {
    const doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
    const out = document.createElement('div');
    const walk = (src, dst) => {
      for (const n of [...src.childNodes]) {
        if (n.nodeType === 3) { dst.append(n.textContent); continue; }
        if (n.nodeType !== 1) continue;
        if (/^(SCRIPT|STYLE|META|TITLE|HEAD|TEMPLATE|IFRAME|OBJECT)$/.test(n.tagName)) continue;
        const tag = ALLOWED[n.tagName];
        if (!tag) { walk(n, dst); continue; }
        const el = document.createElement(tag);
        if (tag === 'hr') { el.className = 'scene'; dst.append(el); continue; }
        if (tag === 'br') { dst.append(el); continue; }
        if (BLOCK.has(tag) && dst !== out && BLOCK.has(dst.tagName.toLowerCase())) { walk(n, dst); continue; }
        walk(n, el); dst.append(el);
      }
    };
    walk(doc.body, out);
    // lose Textteile auf oberster Ebene in Absätze packen
    let p = null;
    for (const n of [...out.childNodes]) {
      const isBlock = n.nodeType === 1 && (BLOCK.has(n.tagName.toLowerCase()) || n.tagName === 'HR');
      if (isBlock) { p = null; continue; }
      if (n.nodeType === 3 && !n.textContent.trim() && !p) { n.remove(); continue; }
      if (!p) { p = document.createElement('p'); n.before(p); }
      p.append(n);
    }
    return out.innerHTML;
  }

  function serialize() {
    const clone = editor.cloneNode(true);
    clone.querySelectorAll('[style]').forEach(n => n.removeAttribute('style'));
    clone.querySelectorAll('.cur,.pb,.pbt').forEach(n => { n.classList.remove('cur', 'pb', 'pbt'); if (!n.className) n.removeAttribute('class'); });
    return clone.innerHTML.replace(/<p><\/p>/g, '');
  }

  async function openChapter(cid, force) {
    if (cid === st.cid && !force) return;
    await flush();
    stopReading(); closeFind(true);
    if (hasHL) CSS.highlights.delete('ki');
    let r;
    try { r = await st.store.loadChapter(cid); } catch (e) { toast('Das Kapitel konnte nicht geladen werden. Bitte erneut versuchen.'); return; }
    st.cid = cid;
    st.chapters.set(cid, Object.assign({}, r.header, { content: undefined }));
    editor.contentEditable = 'true';
    editor.innerHTML = r.html || '';
    $('#chTitle').value = r.header.title;
    $('#chStatus').value = r.header.status || 'entwurf';
    $('#chapterCrumb').textContent = r.header.title;
    setWords(r.header.words || 0);
    prefs.last[st.pid] = cid; savePrefs();
    st.dirty = false; st.changedSinceAuto = false;
    renderChapters();
    if (!r.ok) banner('Dieses Kapitel ist beschädigt (' + (r.reason || 'unbekannt') + '). Stelle es in «Versionen» aus einer früheren Sicherung wieder her.', true, [['Versionen', () => openAside('versionen'), true]]);
    if (st.asideTab) renderAside();
    $('#desk').scrollTop = 0;
    // Caret an das Ende des Textes
    if (!st.focusTitle) placeCaretEnd();
    afterOpen();
  }

  function placeCaretEnd() {
    try {
      const sel = getSelection(), rg = document.createRange();
      rg.selectNodeContents(editor); rg.collapse(false); sel.removeAllRanges(); sel.addRange(rg);
    } catch (e) { }
  }

  function setWords(n) { $('#chWords').textContent = fmt(n) + ' Wörter'; }

  let wordTimer = 0;
  editor.addEventListener('input', () => {
    if (editor.firstChild && editor.firstChild.nodeType === 3) { try { document.execCommand('formatBlock', false, 'p'); } catch (e) { } }
    markDirty();
    clearTimeout(wordTimer);
    wordTimer = setTimeout(() => {
      const n = C.countWords(editor.innerText);
      setWords(n);
      const c = st.chapters.get(st.cid); if (c) { c.words = n; updateTotals(); const w = chList.querySelector('li.on .w'); if (w) w.textContent = fmt(n); }
      updateSession();
    }, 600);
    if (prefs.typewriter && st.focus) typewriter();
  });

  editor.addEventListener('paste', e => {
    const cd = e.clipboardData; if (!cd) return;
    e.preventDefault();
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    if (html) document.execCommand('insertHTML', false, sanitize(html));
    else if (/\n\s*\n/.test(text)) document.execCommand('insertHTML', false, C.textToHtml(text));
    else document.execCommand('insertText', false, text);
  });
  editor.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) e.preventDefault(); });

  $('#chTitle').addEventListener('input', () => { $('#chapterCrumb').textContent = $('#chTitle').value; markDirty(); });
  $('#chTitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(); } });
  $('#chStatus').addEventListener('change', async () => {
    const h = await st.store.updateChapter(st.cid, { status: $('#chStatus').value }); st.chapters.set(st.cid, h); renderChapters();
  });

  document.addEventListener('selectionchange', () => {
    const sel = getSelection();
    if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return;
    st.savedRange = sel.getRangeAt(0).cloneRange();
    if (prefs.dim && st.focus) markCurrentBlock();
  });
  function currentBlock() {
    const sel = getSelection(); if (!sel.rangeCount) return null;
    let n = sel.anchorNode;
    while (n && n.parentNode !== editor) n = n.parentNode;
    return n && n.nodeType === 1 ? n : null;
  }
  function markCurrentBlock() {
    const b = currentBlock();
    editor.querySelectorAll('.cur').forEach(x => x !== b && x.classList.remove('cur'));
    if (b && !b.classList.contains('cur')) b.classList.add('cur');
  }
  function typewriter() {
    const sel = getSelection(); if (!sel.rangeCount) return;
    const r = sel.getRangeAt(0).getClientRects()[0] || currentBlock()?.getBoundingClientRect();
    if (!r) return;
    const desk = $('#desk'), target = desk.clientHeight * .45;
    desk.scrollTop += (r.top - desk.getBoundingClientRect().top) - target;
  }

  function fmtBlock(tag) {
    editor.focus();
    const b = currentBlock();
    const isSame = b && b.tagName.toLowerCase() === tag;
    document.execCommand('formatBlock', false, isSame ? 'p' : tag);
    markDirty();
  }
  const commands = {
    bold: () => { document.execCommand('bold'); markDirty(); },
    italic: () => { document.execCommand('italic'); markDirty(); },
    h2: () => fmtBlock('h2'), h3: () => fmtBlock('h3'), quote: () => fmtBlock('blockquote'),
    scene: () => { editor.focus(); document.execCommand('insertHTML', false, '<hr class="scene"><p><br></p>'); markDirty(); }
  };
  $$('[data-cmd]').forEach(b => b.addEventListener('mousedown', e => { e.preventDefault(); commands[b.dataset.cmd](); }));

  /* ---------- Speichern ---------- */
  function markDirty() {
    if (!st.cid) return;
    st.dirty = true; st.changedSinceAuto = true;
    if (!st.firstDirty) st.firstDirty = Date.now();
    setStatus('busy', 'Wird gesichert …');
    clearTimeout(st.journalTimer);
    st.journalTimer = setTimeout(journal, 250);
    clearTimeout(st.saveTimer);
    const wait = Date.now() - st.firstDirty > 8000 ? 0 : 1500;
    st.saveTimer = setTimeout(save, wait);
  }
  function journal() {
    if (!st.cid) return Promise.resolve();
    const c = st.chapters.get(st.cid);
    return st.store.journalWrite(st.cid, st.pid, serialize(), c ? c.rev : 0).catch(() => {});
  }
  function setStatus(kind, text) {
    const s = $('#saveStatus'); s.className = 'status ' + (kind || ''); s.lastChild.textContent = text;
  }
  let retryTimer = 0;
  async function save() {
    clearTimeout(st.saveTimer);
    if (!st.dirty || !st.cid) return;
    if (st.saving) { st.saveAgain = true; return; }
    st.saving = true; st.dirty = false; st.firstDirty = 0;
    const cid = st.cid, html = serialize(), title = $('#chTitle').value.trim() || 'Ohne Titel';
    const c = st.chapters.get(cid);
    try {
      const r = await st.store.saveChapter(cid, html, c && c.title !== title ? { title } : undefined);
      st.chapters.set(cid, Object.assign({}, r.header, { content: undefined }));
      await st.store.journalClear(cid, C.hash(html)).catch(() => {});
      if (c && c.title !== title) renderChapters();
      if (r.conflict) toast('Dieses Kapitel wurde gleichzeitig in einem anderen Fenster geändert. Der andere Stand liegt in den Versionen.', 'Ansehen', () => openAside('versionen'), 12000);
      setStatus('', 'Gesichert');
      macBackup(false);
      if (st.changedSinceAuto && Date.now() - st.lastAuto > 10 * 60000) {
        st.lastAuto = Date.now(); st.changedSinceAuto = false;
        st.store.snapshot(cid, 'auto', 'Automatische Version').catch(() => {});
      }
      scheduleMetaWords();
    } catch (e) {
      st.dirty = true;
      setStatus('err', 'Auf diesem Gerät gesichert, Konto nicht erreichbar');
      clearTimeout(retryTimer); retryTimer = setTimeout(save, 8000);
    } finally {
      st.saving = false;
      if (st.saveAgain) { st.saveAgain = false; if (st.dirty) save(); }
    }
  }
  async function flush() {
    clearTimeout(st.journalTimer); clearTimeout(st.saveTimer);
    if (!st.cid || !st.dirty) { while (st.saving) await new Promise(r => setTimeout(r, 60)); return; }
    await journal();
    while (st.saving) await new Promise(r => setTimeout(r, 60));
    await save();
  }
  let metaTimer = 0;
  function scheduleMetaWords() {
    clearTimeout(metaTimer);
    metaTimer = setTimeout(() => { if (st.pid) st.store.updateProject(st.pid, { words: st.totalWords || 0 }).then(m => st.meta = m).catch(() => {}); }, 20000);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { journal(); save(); } });
  addEventListener('pagehide', () => { journal(); save(); });
  addEventListener('beforeunload', e => { if (st.dirty || st.saving) { journal(); e.preventDefault(); e.returnValue = ''; } });

  /* ---------- Suchen und Ersetzen ---------- */
  const hasHL = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
  function buildIndex() {
    const map = []; let text = '', lastBlock = null;
    const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      let b = n; while (b.parentNode !== editor) b = b.parentNode;
      if (lastBlock && b !== lastBlock) text += '\n';
      lastBlock = b;
      map.push({ node: n, start: text.length });
      text += n.data;
    }
    return { text, map };
  }
  function rangeFor(idx, s, e) {
    const pos = off => { for (let i = idx.map.length - 1; i >= 0; i--) if (idx.map[i].start <= off) return { node: idx.map[i].node, o: Math.min(off - idx.map[i].start, idx.map[i].node.data.length) }; return null; };
    const a = pos(s), b = pos(e); if (!a || !b) return null;
    const r = document.createRange(); r.setStart(a.node, a.o); r.setEnd(b.node, b.o); return r;
  }
  const findOpts = () => ({ regex: $('#fRe').checked, caseSensitive: $('#fCase').checked, wholeWord: $('#fWord').checked });
  function runFind(keep) {
    const q = $('#findQ').value;
    const idx = buildIndex();
    const res = C.findMatches(idx.text, q, findOpts());
    st.find = { idx, hits: res.matches, i: keep ? Math.min(st.find.i, res.matches.length - 1) : (res.matches.length ? 0 : -1) };
    const cnt = $('#findCnt');
    cnt.classList.toggle('err', !!res.error);
    cnt.textContent = res.error ? res.error : q ? (res.matches.length ? (st.find.i + 1) + ' von ' + res.matches.length : 'Keine Treffer') : '';
    paintFind();
  }
  function paintFind() {
    if (!hasHL) return;
    const { idx, hits, i } = st.find;
    const all = new Highlight(), cur = new Highlight();
    hits.slice(0, 3000).forEach((h, k) => { const r = rangeFor(idx, h.start, h.end); if (r) (k === i ? cur : all).add(r); });
    CSS.highlights.set('find', all); CSS.highlights.set('findcur', cur);
    if (i >= 0) { const r = rangeFor(idx, hits[i].start, hits[i].end); const rc = r && r.getBoundingClientRect(); if (rc) { const d = $('#desk'); const top = rc.top - d.getBoundingClientRect().top; if (top < 60 || top > d.clientHeight - 60) d.scrollTop += top - d.clientHeight / 3; } }
  }
  function stepFind(d) {
    const n = st.find.hits.length; if (!n) return;
    st.find.i = (st.find.i + d + n) % n;
    $('#findCnt').textContent = (st.find.i + 1) + ' von ' + n; paintFind();
  }
  function openFind() {
    $('#findbar').classList.remove('hidden');
    const sel = getSelection().toString(); if (sel && sel.length < 80 && !sel.includes('\n')) $('#findQ').value = sel;
    $('#findQ').focus(); $('#findQ').select(); runFind();
  }
  function closeFind(silent) {
    $('#findbar').classList.add('hidden');
    if (hasHL) { CSS.highlights.delete('find'); CSS.highlights.delete('findcur'); }
    if (!silent) editor.focus();
  }
  function replaceAt(h, idx, rep) {
    const r = rangeFor(idx, h.start, h.end); if (!r) return;
    r.deleteContents(); r.insertNode(document.createTextNode(C.expandReplacement(rep, h.groups, findOpts().regex)));
  }
  async function replaceOne() {
    const h = st.find.hits[st.find.i]; if (!h) return;
    replaceAt(h, st.find.idx, $('#findR').value);
    editor.normalize(); markDirty(); runFind(true);
  }
  async function replaceAll() {
    const hits = st.find.hits; if (!hits.length) return;
    const n = hits.length;
    await flush();
    await st.store.snapshot(st.cid, 'vor-ersetzen', 'Vor «Alle ersetzen»: ' + $('#findQ').value.slice(0, 40)).catch(() => {});
    for (let k = hits.length - 1; k >= 0; k--) replaceAt(hits[k], st.find.idx, $('#findR').value);
    editor.normalize(); markDirty(); runFind();
    toast(n + ' Stellen ersetzt. Der vorherige Stand liegt in den Versionen.', 'Rückgängig', () => restoreLatest('vor-ersetzen'));
  }
  async function restoreLatest(kind) {
    await flush();
    const v = (await st.store.listVersions(st.cid)).find(x => x.kind === kind);
    if (!v) return;
    await st.store.restoreVersion(st.cid, v.id); await openChapter(st.cid, true); toast('Zurückgeholt.');
  }
  $('#findQ').addEventListener('input', () => runFind());
  ['fCase', 'fWord', 'fRe'].forEach(id => $('#' + id).addEventListener('change', () => runFind()));
  $('#findQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); });
  $('#findR').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } if (e.key === 'Escape') closeFind(); });
  $('#findNext').onclick = () => stepFind(1); $('#findPrev').onclick = () => stepFind(-1);
  $('#repOne').onclick = replaceOne; $('#repAll').onclick = replaceAll;
  $('#findClose').onclick = () => closeFind(); $('#findBtn').onclick = openFind;

  /* ---------- Schweizer Typografie ---------- */
  async function applyTypography() {
    if (!st.cid) return;
    const preview = C.swissTypography(editor.innerText);
    if (!preview.changes.length) { toast('Alles in Ordnung: Keine typografischen Korrekturen nötig.'); return; }
    const node = document.createElement('div');
    node.innerHTML = '<p>Folgende Zeichen werden angepasst. Wörter und Inhalt bleiben unverändert. Vorher wird eine Version gesichert.</p><ul>' +
      preview.changes.map(c => '<li>' + esc(c.label) + ': ' + c.n + '</li>').join('') + '</ul>';
    if (await dialog({ title: 'Schweizer Typografie', node, okText: 'Anwenden' }) === false) return;
    await flush();
    await st.store.snapshot(st.cid, 'vor-typografie', 'Vor Schweizer Typografie').catch(() => {});
    const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let n, prevBlock = null, ctx = '';
    while ((n = w.nextNode())) {
      let b = n; while (b.parentNode !== editor) b = b.parentNode;
      if (b !== prevBlock) { ctx = ''; prevBlock = b; }
      const pre = ctx && !/\s/.test(ctx) ? ctx : (ctx ? ' ' : '');
      const full = C.swissTypography(pre + n.data).text, preT = C.swissTypography(pre).text;
      const out = pre && full.startsWith(preT) ? full.slice(preT.length) : C.swissTypography(n.data).text;
      if (out !== n.data) n.data = out;
      if (n.data) ctx = n.data.slice(-1);
    }
    markDirty();
    toast('Typografie angewendet.', 'Rückgängig', () => restoreLatest('vor-typografie'));
  }

  /* ---------- Diktat ---------- */
  const FILLERS = /(^|\s)(äh+m?|ähm+|ehm+|öhm+|hm+|mhm)(?=[\s,.!?]|$)[,]?/gi;
  const CMDS = [[/\bneuer absatz\b/gi, '\u0001'], [/\bneue zeile\b/gi, '\u0002'], [/\s*\bkomma\b/gi, ','], [/\s*\bpunkt\b/gi, '.'], [/\s*\bfragezeichen\b/gi, '?'],
    [/\s*\bausrufezeichen\b/gi, '!'], [/\s*\bdoppelpunkt\b/gi, ':'], [/\banführungszeichen (auf|unten|öffnen)\s*/gi, '«'], [/\s*\banführungszeichen (zu|oben|schliessen|schließen)\b/gi, '»']];
  function cleanDictation(t) {
    let s = ' ' + t + ' ';
    if (prefs.fillers) s = s.replace(FILLERS, '$1');
    if (prefs.repeats) s = s.replace(/\b([\p{L}]+)(\s+\1\b)+/giu, '$1');
    if (prefs.cmds) CMDS.forEach(([re, r]) => { s = s.replace(re, r); });
    s = C.swissTypography(s, { quotes: false }).text;
    return s.replace(/\s+([,.!?:])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
  }
  function caretContext() {
    const sel = getSelection(); if (!sel.rangeCount) return '';
    const r = sel.getRangeAt(0).cloneRange(); const b = currentBlock(); if (!b) return '';
    r.setStart(b, 0); return r.toString();
  }
  function insertDictated(raw) {
    if (!st.cid) return;
    editor.focus();
    if (st.savedRange) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(st.savedRange); }
    const parts = cleanDictation(raw).split(/(\u0001|\u0002)/);
    for (const p of parts) {
      if (p === '\u0001') { document.execCommand('insertParagraph'); continue; }
      if (p === '\u0002') { document.execCommand('insertLineBreak'); continue; }
      let t = p.trim(); if (!t) continue;
      const before = caretContext();
      const startSentence = !before.trim() || /[.!?»…:]\s*$/.test(before);
      if (startSentence) t = t.charAt(0).toLocaleUpperCase('de-CH') + t.slice(1);
      const space = before && !/[\s«‹(]$/.test(before) && !/^[,.!?:»]/.test(t) ? ' ' : '';
      document.execCommand('insertText', false, space + t);
    }
    if (prefs.keepRaw) st.rawDictation = (st.rawDictation || '') + raw + ' ';
    const b = currentBlock(); if (b) (st.dictBlocks = st.dictBlocks || new Set()).add(b);
    if (prefs.dictAuto && st.sample) [...editor.children].forEach(x => { if (getSelection().containsNode(x, true)) st.dictBlocks.add(x); });
    markDirty();
  }
  let micEl = null;
  function wireDictation(d) {
    d.onPartial(({ text }) => { if (micEl) micEl.querySelector('.txt').textContent = text || 'Ich höre zu …'; });
    d.onFinal(({ text }) => { if (text) insertDictated(text); if (micEl) micEl.querySelector('.txt').textContent = 'Ich höre zu …'; });
    d.onState(({ state, reason }) => {
      if (state === 'listening') showMic(); else hideMic(reason);
    });
  }
  function showMic() {
    $('#dictBtn').classList.add('rec'); $('#dictBtn').setAttribute('aria-pressed', 'true');
    if (micEl) return;
    micEl = document.createElement('div'); micEl.className = 'mic'; micEl.setAttribute('role', 'status');
    micEl.innerHTML = '<span class="live" aria-hidden="true"></span><span class="sr">Mikrofon aktiv.</span><span class="txt">Ich höre zu …</span><button type="button">Stopp</button>';
    micEl.querySelector('button').onclick = () => stopDictation();
    layer.append(micEl);
  }
  async function hideMic(reason) {
    $('#dictBtn').classList.remove('rec'); $('#dictBtn').setAttribute('aria-pressed', 'false');
    micEl?.remove(); micEl = null;
    if (prefs.keepRaw && st.rawDictation && st.pid) { await st.store.addNote(st.pid, 'Diktat-Rohtext (' + clock(Date.now()) + '):\n' + st.rawDictation.trim()).catch(() => {}); st.rawDictation = ''; }
    if (reason === 'hidden') toast('Diktat beendet, weil das Fenster nicht mehr sichtbar war.');
    const touched = st.dictBlocks ? [...st.dictBlocks].filter(x => x.isConnected && x.parentNode === editor) : [];
    st.dictBlocks = null;
    if (prefs.dictAuto && st.sample && touched.length && prefs.kiConsent) runCheck(touched, { dictated: true });
    else if (prefs.dictAuto && st.sample && touched.length) toast('Soll Wortwerk diktierten Text künftig automatisch aufbereiten?', 'Ja, einrichten', () => runCheck(touched, { dictated: true }), 12000);
  }
  function toggleDictation() {
    if (!st.dict) { toast('Diktieren ist hier nicht verfügbar. Es funktioniert in der Claude-Desktop-App und in Chrome.'); return; }
    if (micEl) { stopDictation(); return; }
    if (!st.cid) return;
    st.dict.start().catch(e => {
      if (e && e.code === 'not_granted') toast('Das Mikrofon wurde nicht freigegeben. Du kannst weiter tippen.');
      else if (e && e.code !== 'dismissed') toast('Das Diktat konnte nicht starten.');
    });
  }
  function stopDictation() { if (st.dict && micEl) st.dict.stop().catch(() => {}); }
  $('#dictBtn').addEventListener('mousedown', e => e.preventDefault());
  $('#dictBtn').onclick = toggleDictation;

  /* ---------- Vorlesen ---------- */
  const synth = window.speechSynthesis;
  const germanVoices = () => synth ? synth.getVoices().filter(v => /^de/i.test(v.lang)).sort((a, b) => (b.lang === 'de-CH') - (a.lang === 'de-CH') || (b.localService - a.localService)) : [];
  if (synth) synth.onvoiceschanged = () => { if (st.asideTab === 'ansicht') renderAside(); };
  let readEl = null;
  function readBlocks(fromCurrent) {
    const blocks = [...editor.children].filter(b => b.textContent.trim());
    const cur = currentBlock();
    const i = fromCurrent && cur ? Math.max(0, blocks.indexOf(cur)) : 0;
    return blocks.slice(i);
  }
  function highlightRead(b) {
    if (!hasHL) return;
    if (!b) { CSS.highlights.delete('reading'); return; }
    const r = document.createRange(); r.selectNodeContents(b); CSS.highlights.set('reading', new Highlight(r));
    const top = b.getBoundingClientRect().top - $('#desk').getBoundingClientRect().top;
    if (top < 40 || top > $('#desk').clientHeight - 120) $('#desk').scrollTop += top - 120;
  }
  function readerBar(text) {
    if (!readEl) {
      readEl = document.createElement('div'); readEl.className = 'mic';
      readEl.innerHTML = '<span class="txt"></span><button type="button" data-p>Pause</button><button type="button" data-s>Stopp</button>';
      readEl.querySelector('[data-s]').onclick = stopReading;
      readEl.querySelector('[data-p]').onclick = e => {
        const r = st.reading; if (!r) return;
        if (r.paused) { r.paused = false; r.resume(); e.target.textContent = 'Pause'; } else { r.paused = true; r.pause(); e.target.textContent = 'Weiter'; }
      };
      layer.append(readEl);
    }
    readEl.querySelector('.txt').textContent = text;
  }
  function startReading(fromCurrent) {
    stopReading();
    const blocks = readBlocks(fromCurrent);
    if (!blocks.length) { toast('Hier gibt es noch nichts vorzulesen.'); return; }
    const voices = germanVoices();
    if (synth && voices.length) {
      const voice = voices.find(v => v.name === prefs.voice) || voices[0];
      let i = 0;
      const r = st.reading = { blocks, pause: () => synth.pause(), resume: () => synth.resume(), stop: () => synth.cancel() };
      const next = () => {
        if (st.reading !== r) return;
        if (i >= blocks.length) { stopReading(); return; }
        const b = blocks[i++]; highlightRead(b);
        readerBar('Vorlesen · Absatz ' + i + ' von ' + blocks.length + ' · ' + voice.name);
        const u = new SpeechSynthesisUtterance(b.innerText);
        u.voice = voice; u.lang = voice.lang; u.rate = prefs.rate;
        u.onend = () => setTimeout(next, 250); u.onerror = ev => { if (ev.error !== 'interrupted' && ev.error !== 'canceled') next(); };
        synth.speak(u);
      };
      next();
      return;
    }
    if (st.tts) {
      const lines = blocks.map((b, k) => ({ text: b.innerText.slice(0, 1990), id: String(k), rate: prefs.rate }));
      const r = st.reading = { blocks, pause: () => st.tts.pause(), resume: () => st.tts.resume(), stop: () => st.tts.stop() };
      st.tts.onLine(({ id }) => { if (st.reading === r) { highlightRead(blocks[+id]); readerBar('Vorlesen · Absatz ' + (+id + 1) + ' von ' + blocks.length); } });
      readerBar('Vorlesen …');
      st.tts.speak(lines).then(() => { if (st.reading === r) stopReading(); }).catch(() => { if (st.reading === r) stopReading(); });
      return;
    }
    toast('Vorlesen ist hier nicht verfügbar: Es wurde keine deutsche Stimme gefunden.');
  }
  function stopReading() {
    const r = st.reading; st.reading = null;
    if (r) { try { r.stop(); } catch (e) { } }
    highlightRead(null); readEl?.remove(); readEl = null;
  }
  $('#readBtn').onclick = () => st.reading ? stopReading() : startReading(true);

  /* ---------- Fokus, Sitzung ---------- */
  function setFocus(on) {
    st.focus = on;
    const s = $('#studio');
    s.classList.toggle('focus', on);
    $('#hotzone').classList.toggle('hidden', !on);
    $('#focusBtn').setAttribute('aria-pressed', on);
    if (on) {
      try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) { }
      if (!st.sessionStart) { st.sessionStart = Date.now(); st.sessionBase = st.totalWords || 0; }
      editor.focus();
    } else {
      s.classList.remove('peek');
      editor.querySelectorAll('.cur').forEach(n => { n.classList.remove('cur'); if (!n.className) n.removeAttribute('class'); });
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    applyView(); updateSession();
  }
  $('#focusBtn').onclick = () => setFocus(!st.focus);
  $('#hotzone').addEventListener('mouseenter', () => $('#studio').classList.add('peek'));
  $('#top').addEventListener('mouseleave', () => $('#studio').classList.remove('peek'));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && st.focus) { /* Vollbild verlassen: Fokus bleibt */ } });
  function updateSession() {
    const goal = +prefs.sessionGoal || 0, show = st.focus && goal > 0;
    $('#progress').classList.toggle('hidden', !show); $('#session').classList.toggle('hidden', !show);
    if (!show) return;
    const done = Math.max(0, (st.totalWords || 0) - st.sessionBase);
    $('#progress').style.width = Math.min(100, done / goal * 100) + '%';
    $('#session').textContent = fmt(done) + ' von ' + fmt(goal) + ' Wörtern';
  }

  /* ---------- Gedankenablage ---------- */
  async function quickThought() {
    if (!st.pid) return;
    const range = st.savedRange;
    const v = await dialog({ title: 'Gedanke festhalten', input: '', multiline: true, placeholder: 'Was dir gerade einfällt … (⌘Enter speichert)', okText: 'Ablegen' });
    if (v && v.trim()) { await st.store.addNote(st.pid, v.trim()); toast('Gedanke abgelegt.'); if (st.asideTab === 'gedanken') renderAside(); }
    if (range) { editor.focus(); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); }
  }

  /* ---------- KI-Prüfung mit Änderungsverfolgung ---------- */
  const KI = window.WWKi;
  const rv = { items: [], hints: [], blocks: new Map(), busy: false, abort: null, snapshotDone: false, progress: '', cid: null };

  const blockText = el => { let s = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) s += n.data; return s; };
  function textRange(el, s, e) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, pos = 0, a = null, b = null;
    while ((n = w.nextNode())) {
      const len = n.data.length;
      if (!a && s <= pos + len) a = [n, s - pos];
      if (!b && e <= pos + len) { b = [n, e - pos]; break; }
      pos += len;
    }
    if (!a || !b) return null;
    const r = document.createRange(); r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); return r;
  }
  /* Ausschnitt im (eventuell schon geteilten) Block finden, möglichst nah an der ursprünglichen Stelle. */
  function findInBlock(blk, needle, near) {
    let best = null;
    blk.els.filter(el => el.isConnected).forEach((el, k) => {
      const t = blockText(el); let i = t.indexOf(needle);
      while (i >= 0) { const d = Math.abs(i - near) + k * 1e6; if (!best || d < best.d) best = { el, i, d }; i = t.indexOf(needle, i + 1); }
    });
    return best;
  }
  /* Absatzumbrüche (\n\n) im eingefügten Text in echte Absätze verwandeln, Formatierung bleibt erhalten. */
  function splitParagraphs(el) {
    const made = [el];
    let cur = el;
    for (let guard = 0; guard < 50; guard++) {
      const t = blockText(cur), at = t.indexOf('\n\n');
      if (at < 0) break;
      const cut = textRange(cur, at, at + 2); if (!cut) break;
      cut.deleteContents();
      const tail = document.createRange(); tail.setStart(cut.startContainer, cut.startOffset); tail.setEndAfter(cur.lastChild);
      const frag = tail.extractContents();
      const next = document.createElement(cur.tagName === 'BLOCKQUOTE' ? 'blockquote' : 'p');
      next.append(frag);
      // leere Inline-Hüllen am Rand entfernen
      [cur, next].forEach(x => x.querySelectorAll('em:empty,strong:empty').forEach(y => y.remove()));
      cur.after(next); made.push(next); cur = next;
    }
    return made;
  }
  function applyItem(it) {
    const blk = it.blk, hit = findInBlock(blk, it.alt, it.start);
    if (!hit) { it.status = 'veraltet'; return false; }
    const before = blk.els.filter(e => e.isConnected).map(cleanOuter);
    const r = textRange(hit.el, hit.i, hit.i + it.alt.length); if (!r) { it.status = 'veraltet'; return false; }
    r.deleteContents(); r.insertNode(document.createTextNode(it.neu));
    hit.el.normalize();
    const made = it.neu.includes('\n\n') ? splitParagraphs(hit.el) : [hit.el];
    if (made.length > 1) blk.els.splice(blk.els.indexOf(hit.el) + 1, 0, ...made.slice(1));
    it.status = 'übernommen';
    it.undo = { before, after: blk.els.filter(e => e.isConnected).map(cleanOuter) };
    return true;
  }
  function revertItem(it) {
    const blk = it.blk;
    if (!it.neu.includes('\n\n')) {
      const hit = findInBlock(blk, it.neu, it.start); if (!hit) return false;
      const r = textRange(hit.el, hit.i, hit.i + it.neu.length); if (!r) return false;
      r.deleteContents(); r.insertNode(document.createTextNode(it.alt)); hit.el.normalize();
      it.status = 'offen'; it.undo = null; it.auto = false; return true;
    }
    const live = blk.els.filter(e => e.isConnected);
    if (!it.undo || live.map(cleanOuter).join('') !== it.undo.after.join('')) return false;
    const tmp = document.createElement('div'); tmp.innerHTML = it.undo.before.join('');
    const fresh = [...tmp.children];
    live[0].before(...fresh); live.forEach(e => e.remove());
    blk.els = fresh;
    it.status = 'offen'; it.undo = null;
    return true;
  }
  async function ensureSnapshot() {
    if (rv.snapshotDone || !st.cid) return;
    await flush();
    await st.store.snapshot(st.cid, 'vor-ki', 'Vor KI-Prüfung').catch(() => {});
    rv.snapshotDone = true;
  }

  async function kiConsent() {
    if (prefs.kiConsent) return true;
    const node = document.createElement('div');
    node.innerHTML = '<p>Für die Prüfung wird <b>nur der ausgewählte Text</b> (die betroffenen Absätze, nicht das ganze Buch) an Claude von Anthropic geschickt und dort verarbeitet. Wortwerk speichert ihn nirgends zusätzlich und schreibt ihn in keine Protokolle.</p><p>Die KI macht nur Vorschläge. Inhaltliche Änderungen übernimmt Wortwerk nie ohne dein ausdrückliches Ja. Du kannst die Erlaubnis jederzeit unter «Ansicht» zurückziehen.</p>';
    const ok = await dialog({ title: 'KI-Prüfung erlauben?', node, okText: 'Erlauben', cancelText: 'Nicht jetzt' });
    if (ok) { prefs.kiConsent = true; savePrefs(); }
    return !!ok;
  }

  function selectedBlocks() {
    const sel = getSelection();
    const all = [...editor.children].filter(b => b.tagName !== 'HR');
    if (sel.rangeCount && !sel.isCollapsed && editor.contains(sel.anchorNode)) {
      const r = sel.getRangeAt(0);
      const hit = all.filter(b => r.intersectsNode(b));
      if (hit.length) return hit;
    }
    const cur = currentBlock();
    return cur && cur.tagName !== 'HR' ? [cur] : [];
  }

  /* scope: 'auswahl' | 'kapitel' | Array von Blöcken (Diktat) */
  async function runCheck(scope, opts) {
    const o = Object.assign({ dictated: false }, opts || {});
    if (!st.cid) return;
    if (!st.sample) { toast('Die KI-Prüfung ist hier nicht verfügbar. Sie funktioniert in der Claude-App, wenn du angemeldet bist.'); return; }
    if (rv.busy) { toast('Eine Prüfung läuft bereits.'); return; }
    let els = Array.isArray(scope) ? scope.filter(e => e.isConnected) : scope === 'kapitel' ? [...editor.children].filter(b => b.tagName !== 'HR') : selectedBlocks();
    els = els.filter(e => blockText(e).trim());
    if (!els.length) { toast('Setze den Cursor in einen Absatz oder markiere Text.'); return; }
    if (!(await kiConsent())) return;
    if (rv.cid !== st.cid) { rv.items = []; rv.hints = []; rv.snapshotDone = false; rv.cid = st.cid; }
    const mode = o.dictated ? prefs.dictKiMode : prefs.kiMode;
    const blocks = els.map(el => { const id = 'b' + Math.random().toString(36).slice(2, 7); const blk = { id, els: [el] }; rv.blocks.set(id, blk); return { id, text: blockText(el), blk }; });
    const batches = KI.batchBlocks(blocks, 6000);
    rv.busy = true; rv.abort = new AbortController();
    openAside('pruefen');
    let added = 0, auto = 0, failed = null, dropped = 0;
    try {
      for (let bi = 0; bi < batches.length; bi++) {
        rv.progress = 'Prüfe ' + (batches.length > 1 ? 'Teil ' + (bi + 1) + ' von ' + batches.length : els.length === 1 ? 'den Absatz' : els.length + ' Absätze') + ' …';
        renderAside();
        const res = await Promise.race([
          st.sample(KI.buildPrompt(batches[bi], { mode, dictated: o.dictated }), { signal: rv.abort.signal, modelTier: 'default' }),
          new Promise((_, rej) => setTimeout(() => { rv.abort && rv.abort.abort(); rej(Object.assign(new Error('Zeitüberschreitung'), { code: 'timeout' })); }, 120000))
        ]);
        if (res.truncated) throw Object.assign(new Error('Antwort unvollständig'), { code: 'truncated' });
        const ans = KI.parseAnswer(res.text);
        for (const b of ans.bloecke) {
          const src = batches[bi].find(x => x.id === b.id); if (!src) continue;
          if (blockText(src.blk.els[0]) !== src.text) continue; // inzwischen weitergeschrieben: Vorschläge verwerfen
          const loc = KI.locateChanges(src.text, b.aenderungen);
          dropped += loc.dropped.length;
          for (const c of loc.ok) { rv.items.push(Object.assign(c, { blk: src.blk, status: 'offen', key: Math.random().toString(36).slice(2) })); added++; }
        }
        ans.hinweise.forEach(h => { const src = batches[bi].find(x => x.id === h.id); if (src) rv.hints.push({ blk: src.blk, stelle: String(h.stelle || '').slice(0, 200), text: String(h.text || '').slice(0, 300) }); });
      }
      // automatische Übernahme nach Modus, rückwärts je Block, damit Positionen stimmen
      const todo = rv.items.filter(it => it.status === 'offen' && KI.autoApply(mode, it));
      if (todo.length) { await ensureSnapshot(); todo.sort((a, b) => b.start - a.start).forEach(it => { if (applyItem(it)) { it.auto = true; auto++; } }); markDirty(); }
    } catch (e) {
      failed = e;
    } finally {
      rv.busy = false; rv.abort = null; rv.progress = '';
    }
    if (failed) {
      if (failed.name === 'AbortError' || failed.code === 'aborted') toast('Prüfung abgebrochen.');
      else if (failed.code === 'not_granted') { st.sample = null; toast('Die KI wurde in Claude nicht freigegeben. Wortwerk funktioniert ohne sie weiter.'); }
      else if (failed.code === 'rate_limited') toast('Gerade zu viele Anfragen. Bitte in einer Minute noch einmal.');
      else if (failed.code === 'timeout') toast('Die KI hat nicht rechtzeitig geantwortet. Dein Text ist unverändert; versuche es mit einem kürzeren Abschnitt.');
      else if (failed.code === 'truncated') toast('Die Antwort der KI war unvollständig. Prüfe bitte einen kürzeren Abschnitt.');
      else toast('Die Prüfung konnte nicht abgeschlossen werden' + (added ? '; bisherige Vorschläge bleiben stehen.' : '.'));
    } else {
      const open = added - auto;
      toast(added ? (auto ? auto + ' eindeutige Korrekturen übernommen. ' : '') + (open ? open + ' Vorschläge warten auf dich.' : '') : 'Keine Korrekturen nötig.');
    }
    renderAside();
  }

  function itemRange(it) {
    const hit = findInBlock(it.blk, it.status === 'übernommen' ? it.neu.split('\n\n')[0] : it.alt, it.start);
    return hit ? textRange(hit.el, hit.i, hit.i + (it.status === 'übernommen' ? it.neu.split('\n\n')[0] : it.alt).length) : null;
  }
  function showItem(it) {
    const r = itemRange(it); if (!r) { toast('Diese Stelle wurde inzwischen verändert.'); return; }
    if (hasHL) CSS.highlights.set('ki', new Highlight(r));
    const top = r.getBoundingClientRect().top - $('#desk').getBoundingClientRect().top;
    $('#desk').scrollTop += top - $('#desk').clientHeight / 3;
  }
  $('#kiBtn').addEventListener('mousedown', e => e.preventDefault()); // Auswahl im Text behalten
  $('#kiBtn').onclick = () => runCheck('auswahl');
  const KLASSE = { zeichen: 'Nur Zeichen', schreibung: 'Schreibung', inhalt: 'Inhalt – bitte prüfen' };

  function renderReview(body) {
    if (rv.cid !== st.cid && !rv.busy) { rv.items = []; rv.hints = []; rv.snapshotDone = false; rv.cid = st.cid; }
    const open = rv.items.filter(i => i.status === 'offen'), done = rv.items.filter(i => i.status === 'übernommen');
    const safe = open.filter(i => i.klasse !== 'inhalt' && i.sicher);
    const diffHtml = it => KI.diffWords(it.alt, it.neu).map(d => d.t === 'gleich' ? esc(d.s) : '<' + (d.t === 'weg' ? 'del' : 'ins') + '>' + esc(d.s).replace(/\n\n/g, '¶<br>') + '</' + (d.t === 'weg' ? 'del' : 'ins') + '>').join('');
    const card = it => `<li class="rc ${it.klasse} ${it.status === 'übernommen' ? 'done' : ''} ${it.status === 'veraltet' ? 'stale' : ''}" data-k="${it.key}">
        <div class="rd">${diffHtml(it)}</div>
        <div class="rg">${esc(it.grund || '')}</div>
        <div class="rm"><span class="kl">${esc(KLASSE[it.klasse])}${it.sicher ? '' : ' · unsicher'}${it.auto ? ' · automatisch' : ''}</span>
        ${it.status === 'offen' ? '<button class="btn primary" data-a="ok">Annehmen</button><button class="btn" data-a="no">Ablehnen</button>' : it.status === 'übernommen' ? '<button class="btn" data-a="undo">Rückgängig</button>' : '<span class="kl">Stelle verändert</span>'}</div></li>`;
    body.innerHTML = `<p class="hint">Die KI schlägt vor, du entscheidest. Inhaltliche Änderungen werden nie automatisch übernommen. Vor der ersten Übernahme sichert Wortwerk eine Version.</p>
      <div class="field"><span>Betriebsmodus beim Prüfen</span><div class="seg seg3" id="kiMode">${Object.entries(KI.MODI).map(([k, l]) => `<button data-m="${k}" aria-pressed="${prefs.kiMode === k}">${esc(l)}</button>`).join('')}</div></div>
      <div class="row"><button class="btn primary" id="kiSel" ${rv.busy ? 'disabled' : ''}>Absatz oder Auswahl prüfen</button><button class="btn" id="kiAll" ${rv.busy ? 'disabled' : ''}>Ganzes Kapitel</button></div>
      ${rv.busy ? `<p class="check">${esc(rv.progress)} <button class="link" id="kiStop">Abbrechen</button></p>` : ''}
      ${rv.hints.length ? '<h4>Unklare Stellen</h4><ul class="vlist">' + rv.hints.map((h, i) => `<li data-h="${i}"><span>«${esc(h.stelle)}»<br><span class="k">${esc(h.text)}</span></span><span class="acts"><button class="link" data-a="hint">Zur Stelle</button></span></li>`).join('') + '</ul>' : ''}
      ${open.length ? `<h4>Offen (${open.length})</h4><div class="row">${safe.length ? `<button class="btn" id="kiSafe">Alle eindeutigen annehmen (${safe.length})</button>` : ''}<button class="btn" id="kiRej">Alle offenen ablehnen</button></div><ul class="rlist">${open.map(card).join('')}</ul>` : (rv.busy || rv.items.length ? '' : '<p class="hint">Noch keine Vorschläge. Setze den Cursor in einen Absatz und wähle «Absatz oder Auswahl prüfen», oder diktiere: Nach dem Diktat bereitet Wortwerk den Text automatisch auf.</p>')}
      ${done.length ? `<h4>Übernommen (${done.length})</h4><ul class="rlist">${done.map(card).join('')}</ul>` : ''}`;
    $('#kiMode').onclick = e => { const m = e.target.dataset.m; if (m) { prefs.kiMode = m; savePrefs(); renderAside(); } };
    $('#kiSel').onclick = () => runCheck('auswahl');
    $('#kiAll').onclick = () => runCheck('kapitel');
    if ($('#kiStop')) $('#kiStop').onclick = () => rv.abort && rv.abort.abort();
    if ($('#kiSafe')) $('#kiSafe').onclick = async () => { await ensureSnapshot(); safe.sort((a, b) => b.start - a.start).forEach(applyItem); markDirty(); renderAside(); };
    if ($('#kiRej')) $('#kiRej').onclick = () => { rv.items = rv.items.filter(i => i.status !== 'offen'); renderAside(); };
    body.querySelectorAll('[data-h]').forEach(li => li.querySelector('button').onclick = () => {
      const h = rv.hints[+li.dataset.h], hit = findInBlock(h.blk, h.stelle, 0);
      if (hit) showItem({ blk: h.blk, alt: h.stelle, start: hit.i, status: 'offen', neu: '' }); else toast('Diese Stelle wurde inzwischen verändert.');
    });
    body.querySelectorAll('.rlist').forEach(ul => ul.onclick = async e => {
      const li = e.target.closest('[data-k]'); if (!li) return;
      const it = rv.items.find(i => i.key === li.dataset.k); if (!it) return;
      const a = e.target.dataset.a;
      if (a === 'ok') { await ensureSnapshot(); if (!applyItem(it)) toast('Diese Stelle wurde inzwischen verändert; der Vorschlag passt nicht mehr.'); markDirty(); renderAside(); }
      else if (a === 'no') { rv.items = rv.items.filter(i => i !== it); renderAside(); }
      else if (a === 'undo') { if (!revertItem(it)) toast('Nicht mehr direkt möglich, weil du dort weitergeschrieben hast. Der Stand vor der Prüfung liegt in den Versionen.'); else markDirty(); renderAside(); }
      else if (it.status !== 'veraltet') showItem(it);
    });
    markInline();
  }

  /* ---------- Gemeinsamer KI-Aufruf (Zeitlimit, unvollständige Antwort) ---------- */
  async function kiCall(prompt, signal, ms) {
    let timer;
    try {
      const res = await Promise.race([
        st.sample(prompt, { signal, modelTier: 'default' }),
        new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('Zeitüberschreitung'), { code: 'timeout' })), ms || 120000); })
      ]);
      if (res.truncated) throw Object.assign(new Error('Antwort unvollständig'), { code: 'truncated' });
      return res.text;
    } finally { clearTimeout(timer); }
  }
  function kiError(e, added) {
    if (e.name === 'AbortError' || e.code === 'aborted') return 'Abgebrochen.';
    if (e.code === 'not_granted') { st.sample = null; return 'Die KI wurde in Claude nicht freigegeben. Wortwerk funktioniert ohne sie weiter.'; }
    if (e.code === 'rate_limited') return 'Gerade zu viele Anfragen. Bitte in einer Minute noch einmal.';
    if (e.code === 'timeout') return 'Die KI hat nicht rechtzeitig geantwortet. Dein Text ist unverändert; versuche es mit einem kürzeren Abschnitt.';
    if (e.code === 'truncated') return 'Die Antwort der KI war unvollständig. Bitte einen kürzeren Abschnitt wählen.';
    return 'Die Auswertung konnte nicht abgeschlossen werden' + (added ? '; bisherige Ergebnisse bleiben stehen.' : '. Dein Text ist unverändert.');
  }
  /* Vor dem Senden: persönliche Daten Dritter im Text? Der Autor entscheidet. */
  async function privacyCheck(text) {
    const f = LEK.findPersonalData(text);
    if (!f.length) return true;
    const arten = [...new Set(f.map(x => x.art))];
    const node = document.createElement('div');
    node.innerHTML = '<p>Der gewählte Text enthält vermutlich: <b>' + esc(arten.join(', ')) + '</b>.</p><ul class="plist">' + f.slice(0, 5).map(x => '<li>' + esc(x.text) + '</li>').join('') + '</ul><p>Diese Angaben würden mit an Claude geschickt. Im Buch selbst solltest du sie vor der Veröffentlichung ohnehin prüfen.</p>';
    return (await dialog({ title: 'Persönliche Daten im Text', node, okText: 'Trotzdem senden', cancelText: 'Abbrechen' })) !== false;
  }

  /* ---------- Lektorat: sieben Rollen ---------- */
  const LEK = window.WWLek;
  const lk = { items: [], fazit: [], texte: null, busy: false, abort: null, progress: '', cid: null, rolle: null, dropped: 0 };
  const SCHWERE = { fehler: 'Fehler', empfehlung: 'Empfehlung', hinweis: 'Hinweis' };

  async function memoryContext(text) {
    const mem = await st.store.listMemory(st.pid).catch(() => []);
    const sums = st.meta.order.filter(id => id !== st.cid).map(id => st.chapters.get(id)).filter(c => c && c.summary).map(c => ({ title: c.title, summary: c.summary }));
    return LEK.selectContext(mem, text, sums, 8000);
  }

  async function runLektorat(roleId, scope) {
    if (!st.cid) return;
    if (!st.sample) { toast('Das Lektorat ist hier nicht verfügbar. Es funktioniert in der Claude-App, wenn du angemeldet bist.'); return; }
    if (lk.busy || rv.busy) { toast('Eine Prüfung läuft bereits.'); return; }
    let els = scope === 'kapitel' ? [...editor.children].filter(b => b.tagName !== 'HR') : selectedBlocks();
    els = els.filter(e => blockText(e).trim());
    if (!els.length) { toast('Setze den Cursor in einen Absatz, markiere Text oder wähle «Ganzes Kapitel».'); return; }
    if (!(await kiConsent())) return;
    const all = els.map(blockText).join('\n\n');
    if (!(await privacyCheck(all))) return;
    const role = LEK.rolle(roleId);
    lk.items = []; lk.fazit = []; lk.texte = null; lk.dropped = 0; lk.cid = st.cid; lk.rolle = role.id;
    const blocks = els.map(el => { const id = 'b' + Math.random().toString(36).slice(2, 7); const blk = { id, els: [el] }; return { id, text: blockText(el), blk }; });
    const batches = KI.batchBlocks(blocks, 9000);
    const ctx = await memoryContext(all);
    const stil = st.meta.stil && st.meta.stil.text || '';
    lk.busy = true; lk.abort = new AbortController();
    openAside('lektorat');
    let failed = null;
    try {
      for (let bi = 0; bi < batches.length; bi++) {
        lk.progress = role.name + ' liest ' + (batches.length > 1 ? 'Teil ' + (bi + 1) + ' von ' + batches.length : els.length === 1 ? 'den Absatz' : els.length + ' Absätze') + ' …';
        renderAside();
        const text = await kiCall(LEK.buildRolePrompt(role.id, { blocks: batches[bi], intensitaet: prefs.lekInt, stil, gedaechtnis: ctx.gedaechtnis, uebersicht: ctx.uebersicht }), lk.abort.signal, 180000);
        const ans = LEK.parseRoleAnswer(text, batches[bi]);
        lk.dropped += ans.dropped.length;
        for (const f of ans.befunde) {
          const src = batches[bi].find(x => x.id === f.id);
          if (blockText(src.blk.els[0]) !== src.text) continue; // inzwischen weitergeschrieben
          lk.items.push(Object.assign(f, { blk: src.blk, status: 'offen', key: Math.random().toString(36).slice(2), klasse: f.neu ? KI.classifyChange(f.alt, f.neu) : null, rolle: role.id }));
        }
        if (ans.fazit) lk.fazit.push(ans.fazit);
        if (ans.texte) lk.texte = ans.texte;
      }
    } catch (e) { failed = e; } finally { lk.busy = false; lk.abort = null; lk.progress = ''; }
    if (failed) toast(kiError(failed, lk.items.length));
    else toast(lk.items.length ? lk.items.length + ' Befunde. Nichts wurde verändert; du entscheidest.' : 'Keine konkreten Befunde.');
    renderAside();
  }

  function renderLektorat(body) {
    if (lk.cid !== st.cid && !lk.busy) { lk.items = []; lk.fazit = []; lk.texte = null; lk.cid = st.cid; }
    const sel = prefs.lekRolle;
    const open = lk.items.filter(i => i.status === 'offen'), done = lk.items.filter(i => i.status !== 'offen');
    const diffHtml = it => KI.diffWords(it.alt, it.neu).map(d => d.t === 'gleich' ? esc(d.s) : '<' + (d.t === 'weg' ? 'del' : 'ins') + '>' + esc(d.s).replace(/\n\n/g, '¶<br>') + '</' + (d.t === 'weg' ? 'del' : 'ins') + '>').join('');
    const card = it => `<li class="rc ${it.schwere} ${it.status === 'übernommen' ? 'done' : ''} ${it.status === 'veraltet' ? 'stale' : ''}" data-k="${it.key}">
        <div class="rd">${it.neu ? diffHtml(it) : '<q>' + esc(it.alt) + '</q>'}</div>
        <div class="rg">${esc(it.grund)}</div>
        <div class="rm"><span class="kl">${esc(SCHWERE[it.schwere])}${it.kategorie ? ' · ' + esc(it.kategorie) : ''}${it.klasse === 'inhalt' ? ' · Inhalt' : ''}</span>
        ${it.status === 'offen' ? (it.neu ? '<button class="btn primary" data-a="ok">Annehmen</button><button class="btn" data-a="no">Ablehnen</button>' : '<button class="btn" data-a="show">Zur Stelle</button><button class="btn" data-a="kom">Als Kommentar</button><button class="btn" data-a="erledigt">Erledigt</button>')
          : it.status === 'übernommen' ? '<button class="btn" data-a="undo">Rückgängig</button>' : it.status === 'erledigt' ? '<span class="kl">erledigt</span>' : '<span class="kl">Stelle verändert</span>'}</div></li>`;
    const t = lk.texte;
    body.innerHTML = `<p class="hint">Wähle eine Lektoratsrolle. Jede Rolle nennt konkrete Stellen. Nichts wird automatisch geändert. Mitgeschickt werden nur der gewählte Text, die dazu passenden Einträge aus dem Buchgedächtnis und Kurzfassungen der anderen Kapitel.</p>
      <div class="roles" id="lkRoles">${LEK.ROLLEN.map(r => `<button data-r="${r.id}" aria-pressed="${sel === r.id}"><b>${esc(r.name)}</b><span>${esc(r.kurz)}</span></button>`).join('')}</div>
      <label class="field"><span>Bearbeitungsintensität</span><select id="lkInt">${Object.keys(LEK.INTENSITAET).map(k => `<option value="${k}" ${prefs.lekInt === k ? 'selected' : ''}>${esc({ technisch: 'Nur technische Korrektur', behutsam: 'Behutsame Verbesserung', professionell: 'Professionelles Lektorat', literarisch: 'Literarische Überarbeitung' }[k])}</option>`).join('')}</select></label>
      <div class="row"><button class="btn primary" id="lkSel" ${lk.busy ? 'disabled' : ''}>Absatz oder Auswahl</button><button class="btn" id="lkAll" ${lk.busy ? 'disabled' : ''}>Ganzes Kapitel</button></div>
      ${lk.busy ? `<p class="check">${esc(lk.progress)} <button class="link" id="lkStop">Abbrechen</button></p>` : ''}
      ${lk.fazit.length ? '<h4>Einschätzung · ' + esc(LEK.rolle(lk.rolle).name) + '</h4><div class="fazit">' + lk.fazit.map(f => '<p>' + esc(f) + '</p>').join('') + '</div>' : ''}
      ${t ? `<h4>Textvorschläge</h4><div class="texte">${t.klappentext ? '<h5>Klappentext (Entwurf)</h5><p>' + esc(t.klappentext) + '</p>' : ''}${t.beschreibung ? '<h5>Buchbeschreibung</h5><p>' + esc(t.beschreibung) + '</p>' : ''}${t.titel.length ? '<h5>Titelideen</h5><ul>' + t.titel.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : ''}<div class="row"><button class="btn" id="lkKeep">In die Gedankenablage</button></div></div>` : ''}
      ${open.length ? `<h4>Offen (${open.length})</h4><ul class="rlist">${open.map(card).join('')}</ul>` : ''}
      ${done.length ? `<h4>Bearbeitet (${done.length})</h4><ul class="rlist">${done.map(card).join('')}</ul>` : ''}
      ${!lk.busy && !lk.items.length && !lk.fazit.length ? '<p class="hint">Tipp: Beginne mit dem Korrektor, dann Sprache, zuletzt Struktur und Testleser. Der Sensibilitätslektor lohnt sich bei Kapiteln über Familie, Sucht und Dritte.</p>' : ''}
      ${lk.dropped ? '<p class="hint">' + lk.dropped + ' Befunde ohne wörtlich auffindbare Stelle wurden verworfen.</p>' : ''}`;
    $('#lkRoles').onclick = e => { const b = e.target.closest('[data-r]'); if (b) { prefs.lekRolle = b.dataset.r; savePrefs(); renderAside(); } };
    $('#lkInt').onchange = e => { prefs.lekInt = e.target.value; savePrefs(); };
    $('#lkSel').addEventListener('mousedown', e => e.preventDefault());
    $('#lkSel').onclick = () => runLektorat(prefs.lekRolle, 'auswahl');
    $('#lkAll').onclick = () => runLektorat(prefs.lekRolle, 'kapitel');
    if ($('#lkStop')) $('#lkStop').onclick = () => lk.abort && lk.abort.abort();
    if ($('#lkKeep')) $('#lkKeep').onclick = async () => {
      await st.store.addNote(st.pid, ['Textvorschläge (KI-Entwurf, ' + LEK.rolle(lk.rolle).name + ')', t.klappentext && 'Klappentext: ' + t.klappentext, t.beschreibung && 'Beschreibung: ' + t.beschreibung, t.titel.length && 'Titelideen: ' + t.titel.join(' · ')].filter(Boolean).join('\n\n'));
      toast('In der Gedankenablage abgelegt.');
    };
    body.querySelectorAll('.rlist').forEach(ul => ul.onclick = async e => {
      const li = e.target.closest('[data-k]'); if (!li) return;
      const it = lk.items.find(i => i.key === li.dataset.k); if (!it) return;
      const a = e.target.dataset.a;
      if (a === 'ok') { await ensureSnapshot(); if (!applyItem(it)) toast('Diese Stelle wurde inzwischen verändert; der Vorschlag passt nicht mehr.'); markDirty(); renderAside(); }
      else if (a === 'no') { lk.items = lk.items.filter(i => i !== it); renderAside(); }
      else if (a === 'erledigt') { it.status = 'erledigt'; renderAside(); }
      else if (a === 'kom') commentFromItem(it);
      else if (a === 'undo') { if (!revertItem(it)) toast('Nicht mehr direkt möglich, weil du dort weitergeschrieben hast. Der Stand davor liegt in den Versionen.'); else markDirty(); renderAside(); }
      else if (it.status !== 'veraltet') showItem(it);
    });
    markInline();
  }

  /* ---------- Buchgedächtnis ---------- */
  const gm = { busy: false, abort: null, progress: '', filter: 'alle', status: 'alle', q: '', view: 'eintraege', open: null };

  async function analyseChapters(ids) {
    if (!st.sample) { toast('Die Analyse ist hier nicht verfügbar. Sie funktioniert in der Claude-App, wenn du angemeldet bist.'); return; }
    if (gm.busy) return;
    if (!(await kiConsent())) return;
    await flush();
    gm.busy = true; gm.abort = new AbortController();
    let neu = 0, akt = 0, verw = 0, done = 0, failed = null;
    try {
      for (let i = 0; i < ids.length; i++) {
        const cid = ids[i];
        const r = await st.store.loadChapter(cid);
        const text = C.htmlToText(r.html || '').trim();
        if (!text) continue;
        if (ids.length > 1 && r.header.summaryHash === r.header.hash) continue; // unverändert seit letzter Analyse
        gm.progress = 'Analysiere «' + r.header.title + '»' + (ids.length > 1 ? ' (' + (i + 1) + ' von ' + ids.length + ')' : '') + ' …';
        renderAside();
        const mem = await st.store.listMemory(st.pid);
        const known = mem.filter(e => e.art === 'person' || e.art === 'ort').map(e => e.name).slice(0, 150);
        const parts = C.splitChunks(text, 24000), sums = [];
        let extracted = [];
        for (const part of parts) {
          const d = LEK.extractJson(await kiCall(LEK.buildMemoryPrompt(r.header.title, part, known), gm.abort.signal, 180000));
          if (d.zusammenfassung) sums.push(String(d.zusammenfassung).replace(/ß/g, 'ss').slice(0, 1500));
          if (Array.isArray(d.eintraege)) extracted = extracted.concat(d.eintraege);
        }
        const res = LEK.mergeMemory(mem, extracted, { cid, text });
        for (const e of res.neu.concat(res.aktualisiert)) await st.store.saveMemory(st.pid, e);
        neu += res.neu.length; akt += res.aktualisiert.length; verw += res.verworfen.length;
        const h = await st.store.updateChapter(cid, { summary: sums.join(' '), summaryHash: r.header.hash, summaryTs: Date.now() });
        st.chapters.set(cid, h); done++;
      }
    } catch (e) { failed = e; } finally { gm.busy = false; gm.abort = null; gm.progress = ''; }
    if (failed) toast(kiError(failed, done));
    else toast(done ? neu + ' neue Einträge, ' + akt + ' ergänzt' + (verw ? ', ' + verw + ' ohne Beleg verworfen' : '') + '. Neue Einträge sind als KI-Vermutung markiert.' : 'Alle Kapitel sind bereits analysiert.');
    renderAside();
  }

  async function editMemory(e) {
    const isNew = !e;
    e = e || { art: 'person', name: '', beschreibung: '', datum: '', aliases: [], status: 'autor', quelle: 'autor', kapitel: [], belege: [] };
    const node = document.createElement('div'); node.className = 'mform';
    node.innerHTML = `<label class="field"><span>Art</span><select name="art">${Object.entries(LEK.ARTEN).map(([k, l]) => `<option value="${k}" ${e.art === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="field"><span>Name oder Titel</span><input name="name" value="${esc(e.name)}"></label>
      <label class="field"><span>Andere Bezeichnungen (mit Komma getrennt, z. B. «mein Bruder»)</span><input name="aliases" value="${esc((e.aliases || []).join(', '))}"></label>
      <label class="field"><span>Zeitangabe (z. B. «Sommer 1998», «mit 17»)</span><input name="datum" value="${esc(e.datum || '')}"></label>
      <label class="field"><span>Beschreibung</span><textarea class="area" name="beschreibung">${esc(e.beschreibung || '')}</textarea></label>
      <label class="field"><span>Status</span><select name="status">${Object.entries(LEK.STATUS).map(([k, l]) => `<option value="${k}" ${e.status === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      ${(e.belege || []).length ? '<h5>Belegstellen im Text</h5><ul class="plist">' + e.belege.map(b => '<li>«' + esc(b.text) + '» <span class="k">' + esc((st.chapters.get(b.cid) || {}).title || '') + '</span></li>').join('') + '</ul>' : ''}`;
    const ok = await dialog({ title: isNew ? 'Eintrag hinzufügen' : 'Eintrag bearbeiten', node, okText: 'Speichern' });
    if (ok === false) return;
    const f = n => node.querySelector('[name=' + n + ']').value.trim();
    if (!f('name')) { toast('Ein Name ist nötig.'); return; }
    const changed = f('beschreibung') !== (e.beschreibung || '') || f('name') !== e.name || f('datum') !== (e.datum || '');
    let status = f('status');
    if (changed && status === 'vermutung') status = 'bestaetigt'; // vom Autor überarbeitet
    await st.store.saveMemory(st.pid, Object.assign({}, e, { art: f('art'), name: f('name').replace(/ß/g, 'ss'), aliases: f('aliases').split(',').map(s => s.trim()).filter(Boolean),
      datum: f('datum'), jahr: LEK.sortYear(f('datum'), st.meta.geburtsjahr), beschreibung: f('beschreibung'), status, quelle: isNew ? 'autor' : e.quelle }));
    renderAside();
  }

  async function renderGedaechtnis(body, stillHere) {
    const mem = await st.store.listMemory(st.pid).catch(() => []);
    if (!stillHere()) return;
    const tabs = [['eintraege', 'Einträge'], ['chronik', 'Chronik'], ['kapitel', 'Kapitel'], ['stimme', 'Stimme']];
    const head = `<p class="hint">Was Wortwerk über dein Buch weiss. Alles ist sichtbar, prüfbar und änderbar. <b>KI-Vermutungen</b> sind erst bestätigt, wenn du sie bestätigst. Nur passende Einträge werden bei Prüfungen mitgeschickt.</p>
      <div class="row"><button class="btn primary" id="gmThis" ${gm.busy || !st.cid ? 'disabled' : ''}>Dieses Kapitel analysieren</button><button class="btn" id="gmAll" ${gm.busy ? 'disabled' : ''}>Alle geänderten Kapitel</button></div>
      ${gm.busy ? `<p class="check">${esc(gm.progress || 'Vorbereitung …')} <button class="link" id="gmStop">Abbrechen</button></p>` : ''}
      <div class="seg seg4" id="gmView">${tabs.map(([k, l]) => `<button data-v="${k}" aria-pressed="${gm.view === k}">${l}</button>`).join('')}</div>`;
    let main = '';
    const badge = e => `<span class="badge ${e.status}">${esc(LEK.STATUS[e.status] || e.status)}</span>`;
    if (gm.view === 'eintraege') {
      const q = LEK.norm(gm.q);
      const list = mem.filter(e => (gm.filter === 'alle' || e.art === gm.filter) && (gm.status === 'alle' || e.status === gm.status) && (!q || LEK.norm([e.name, ...(e.aliases || []), e.beschreibung].join(' ')).includes(q)));
      const groups = Object.keys(LEK.ARTEN).map(a => [a, list.filter(e => e.art === a).sort((x, y) => x.name.localeCompare(y.name, 'de'))]).filter(g => g[1].length);
      const counts = Object.keys(LEK.STATUS).map(s => [s, mem.filter(e => e.status === s).length]);
      main = `<div class="gfilter"><input id="gmQ" placeholder="Suchen …" value="${esc(gm.q)}"><select id="gmArt"><option value="alle">Alle Arten</option>${Object.entries(LEK.ARTEN).map(([k, l]) => `<option value="${k}" ${gm.filter === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <select id="gmSt"><option value="alle">Jeder Status</option>${counts.map(([k, n]) => `<option value="${k}" ${gm.status === k ? 'selected' : ''}>${esc(LEK.STATUS[k])} (${n})</option>`).join('')}</select></div>
        <div class="row"><button class="btn" id="gmAdd">Eintrag hinzufügen</button>${counts[2][1] ? `<button class="btn" id="gmConfAll" title="Alle sichtbaren KI-Vermutungen als bestätigt markieren">Sichtbare bestätigen</button>` : ''}</div>
        ${groups.length ? groups.map(([a, es]) => `<h4>${esc(LEK.ARTEN[a])} (${es.length})</h4><ul class="mlist">${es.map(e => `<li data-id="${esc(e.id)}" class="${gm.open === e.id ? 'open' : ''}">
          <div class="mh"><b>${esc(e.name)}</b>${e.datum ? ' <span class="k">' + esc(e.datum) + '</span>' : ''} ${badge(e)}</div>
          ${e.beschreibung ? '<div class="mb">' + esc(e.beschreibung) + '</div>' : ''}
          ${gm.open === e.id && (e.belege || []).length ? '<ul class="plist">' + e.belege.map(b => '<li>«' + esc(b.text) + '» <button class="link" data-a="go" data-cid="' + esc(b.cid) + '" data-t="' + esc(b.text) + '">' + esc((st.chapters.get(b.cid) || {}).title || 'Kapitel') + '</button></li>').join('') + '</ul>' : ''}
          <div class="acts"><span class="k">${(e.kapitel || []).length ? (e.kapitel || []).length + ' Kap.' : ''}</span>${(e.belege || []).length ? `<button class="link" data-a="belege">${gm.open === e.id ? 'Belege zu' : 'Belege'}</button>` : ''}${e.status === 'vermutung' || e.status === 'ungeklaert' ? '<button class="link" data-a="ok">Bestätigen</button>' : ''}<button class="link" data-a="edit">Bearbeiten</button><button class="link" data-a="del">Löschen</button></div></li>`).join('')}</ul>`).join('')
          : '<p class="hint">' + (mem.length ? 'Keine Einträge für diesen Filter.' : 'Noch leer. Lass ein Kapitel analysieren oder füge selbst Personen, Orte und Ereignisse hinzu.') + '</p>'}`;
    }
    if (gm.view === 'chronik') {
      const ev = mem.filter(e => e.art === 'ereignis').map(e => Object.assign({}, e, { y: e.jahr != null ? e.jahr : LEK.sortYear(e.datum, st.meta.geburtsjahr) }));
      const dated = ev.filter(e => e.y != null).sort((a, b) => a.y - b.y), undated = ev.filter(e => e.y == null);
      main = `<label class="field"><span>Geburtsjahr (für Angaben wie «mit 17»; bleibt nur hier gespeichert)</span><input type="number" id="gmBirth" min="1900" max="2030" value="${esc(st.meta.geburtsjahr || '')}"></label>
        ${dated.length ? '<ol class="chron">' + dated.map(e => `<li><span class="y">${esc(e.datum)}</span><span><b>${esc(e.name)}</b> ${badge(e)}${e.beschreibung ? '<br>' + esc(e.beschreibung) : ''}</span></li>`).join('') + '</ol>' : '<p class="hint">Noch keine datierten Ereignisse.</p>'}
        ${undated.length ? '<h4>Ohne Zeitangabe</h4><ul class="vlist">' + undated.map(e => '<li><span>' + esc(e.name) + '</span>' + badge(e) + '</li>').join('') + '</ul>' : ''}`;
    }
    if (gm.view === 'kapitel') {
      main = '<ol class="chsum">' + st.meta.order.map(id => { const c = st.chapters.get(id) || {}; const stale = c.summary && c.summaryHash !== c.hash;
        return `<li><b>${esc(c.title || '')}</b>${c.summary ? (stale ? ' <span class="badge ungeklaert">seit Analyse verändert</span>' : '') + '<p>' + esc(c.summary) + '</p>' : '<p class="k">Noch nicht analysiert.</p>'}</li>`; }).join('') + '</ol>';
    }
    if (gm.view === 'stimme') {
      const s = st.meta.stil || {};
      const text = st.cid ? C.htmlToText(editor.innerHTML) : '';
      const m = s.metrics || (text.trim() ? LEK.styleMetrics(text) : null);
      main = `<p class="hint">Das Stilprofil hilft der KI, deine Stimme zu bewahren statt sie zu glätten. Du kannst es jederzeit selbst umschreiben.</p>
        ${m ? `<h5>${s.metrics ? 'Messwerte des ganzen Manuskripts' : 'Messwerte dieses Kapitels'}</h5><dl class="metrics"><dt>Ø Satzlänge</dt><dd>${m.satzlaenge} Wörter</dd><dt>Sätze</dt><dd>${m.saetze}, davon ${m.kurzeSaetze} kurz (≤ 6 Wörter) und ${m.langeSaetze} lang (≥ 30)</dd><dt>Dialoganteil</dt><dd>${m.dialoganteil} %</dd><dt>Ich-Formen</dt><dd>${m.ichAnteil} % der Wörter</dd><dt>Häufige Wörter</dt><dd>${esc((m.haeufig || []).slice(0, 8).join(', '))}</dd></dl>` : ''}
        <label class="field"><span>Stilprofil${s.ts ? ' · zuletzt ' + esc(relTime(s.ts)) : ''}</span><textarea class="area" id="gmStil" placeholder="Z. B.: Kurze, direkte Sätze. Ich-Perspektive im Präteritum. Nüchterner Ton, Humor in Nebensätzen …">${esc(s.text || '')}</textarea></label>
        <div class="row"><button class="btn primary" id="gmStilSave">Speichern</button><button class="btn" id="gmStilKi" ${gm.busy ? 'disabled' : ''}>Aus dem Manuskript ableiten (KI)</button></div>`;
    }
    body.innerHTML = head + main;
    $('#gmView').onclick = e => { const v = e.target.closest('[data-v]'); if (v) { gm.view = v.dataset.v; renderAside(); } };
    $('#gmThis').onclick = () => analyseChapters([st.cid]);
    $('#gmAll').onclick = () => analyseChapters(st.meta.order.slice());
    if ($('#gmStop')) $('#gmStop').onclick = () => gm.abort && gm.abort.abort();
    if (gm.view === 'eintraege') {
      let qt = 0;
      $('#gmQ').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { gm.q = e.target.value; renderAside().then(() => { const i = $('#gmQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 250); };
      $('#gmArt').onchange = e => { gm.filter = e.target.value; renderAside(); };
      $('#gmSt').onchange = e => { gm.status = e.target.value; renderAside(); };
      $('#gmAdd').onclick = () => editMemory(null);
      if ($('#gmConfAll')) $('#gmConfAll').onclick = async () => {
        const vis = [...body.querySelectorAll('.mlist li')].map(li => mem.find(x => x.id === li.dataset.id)).filter(e => e && e.status === 'vermutung');
        if (!vis.length) return;
        if (await dialog({ title: vis.length + ' Vermutungen bestätigen?', text: 'Bestätige nur, was du selbst geprüft hast. Bestätigte Einträge gelten bei künftigen Prüfungen als Fakten.', okText: 'Bestätigen' }) === false) return;
        for (const e of vis) await st.store.saveMemory(st.pid, Object.assign({}, e, { status: 'bestaetigt' }));
        renderAside();
      };
      body.querySelectorAll('.mlist').forEach(ul => ul.onclick = async ev => {
        const a = ev.target.dataset.a; if (!a) return;
        const e = mem.find(x => x.id === ev.target.closest('li[data-id]').dataset.id); if (!e) return;
        if (a === 'edit') editMemory(e);
        if (a === 'ok') { await st.store.saveMemory(st.pid, Object.assign({}, e, { status: 'bestaetigt' })); renderAside(); }
        if (a === 'belege') { gm.open = gm.open === e.id ? null : e.id; renderAside(); }
        if (a === 'go') { const cid = ev.target.dataset.cid, t = ev.target.dataset.t; if (cid !== st.cid) await openChapter(cid); const els = [...editor.children]; const blk = { els }; const hit = findInBlock(blk, t, 0); if (hit) showItem({ blk, alt: t, start: hit.i, status: 'offen', neu: '' }); else toast('Die Stelle steht so nicht mehr im Kapitel.'); }
        if (a === 'del') { await st.store.deleteMemory(e.id); renderAside(); toast('Eintrag gelöscht.', 'Rückgängig', async () => { await st.store.saveMemory(st.pid, e); renderAside(); }); }
      });
    }
    if (gm.view === 'chronik') $('#gmBirth').onchange = async e => { const y = +e.target.value || null; st.meta = await st.store.updateProject(st.pid, { geburtsjahr: y }); renderAside(); };
    if (gm.view === 'stimme') {
      $('#gmStilSave').onclick = async () => { st.meta = await st.store.updateProject(st.pid, { stil: Object.assign({}, st.meta.stil, { text: $('#gmStil').value.trim(), ts: Date.now() }) }); toast('Stilprofil gespeichert.'); };
      $('#gmStilKi').onclick = async () => {
        if (!st.sample) { toast('Die KI ist hier nicht verfügbar.'); return; }
        if (!(await kiConsent())) return;
        await flush();
        const samples = [], all = [];
        for (const id of st.meta.order) { const r = await st.store.loadChapter(id); const t = C.htmlToText(r.html || '').trim(); if (t) { all.push(t); if (samples.length < 4) samples.push(t.slice(0, 2500)); } }
        if (!samples.length) { toast('Noch kein Text vorhanden.'); return; }
        const metrics = LEK.styleMetrics(all.join('\n\n'));
        gm.busy = true; gm.progress = 'Stimme wird beschrieben …'; gm.abort = new AbortController(); renderAside();
        try {
          const txt = (await kiCall(LEK.buildStylePrompt(samples, metrics), gm.abort.signal)).replace(/ß/g, 'ss').trim();
          gm.busy = false;
          if (await dialog({ title: 'Vorschlag für dein Stilprofil', text: txt, okText: 'Übernehmen', cancelText: 'Verwerfen' }) !== false)
            st.meta = await st.store.updateProject(st.pid, { stil: { text: txt, metrics, ts: Date.now(), quelle: 'ki' } });
        } catch (e) { toast(kiError(e)); } finally { gm.busy = false; gm.abort = null; gm.progress = ''; }
        renderAside();
      };
    }
  }

  /* ---------- Seitenpanel ---------- */
  function openAside(tab) {
    st.asideTab = tab;
    $('#studio').classList.add('withaside');
    $('#asideBtn').setAttribute('aria-pressed', 'true');
    renderAside();
  }
  function closeAside() { st.asideTab = null; $('#studio').classList.remove('withaside'); $('#asideBtn').setAttribute('aria-pressed', 'false'); }
  $('#asideBtn').onclick = () => st.asideTab ? closeAside() : openAside('gedanken');
  $$('[data-open]').forEach(b => b.onclick = () => openAside(b.dataset.open));
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) openAside(b.dataset.tab); });

  async function renderAside() {
    const tab = st.asideTab; if (!tab) return;
    $$('#tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
    const body = $('#tabBody');
    const token = (st.asideToken = (st.asideToken || 0) + 1);
    const stillHere = () => token === st.asideToken && st.asideTab === tab;
    if (tab === 'pruefen') { renderReview(body); return; }
    if (tab === 'lektorat') { renderLektorat(body); return; }
    if (tab === 'gedaechtnis') { await renderGedaechtnis(body, stillHere); return; }
    if (tab === 'buchpruefung') { await renderBuchpruefung(body, stillHere); return; }
    if (tab === 'gedanken') {
      const notes = await st.store.listNotes(st.pid).catch(() => []);
      if (!stillHere()) return;
      body.innerHTML = '<p class="hint">Spontane Einfälle, ohne den Text zu verlassen. Schnell: ⌘⇧G.</p><textarea class="area" id="noteIn" placeholder="Neuer Gedanke …"></textarea><div class="row"><button class="btn primary" id="noteAdd">Ablegen</button></div>' +
        '<ul class="nlist">' + (notes.length ? notes.map(n => `<li class="${n.done ? 'done' : ''}" data-id="${esc(n.id)}">${esc(n.text)}<div class="acts"><span>${esc(relTime(n.ts))}</span><button class="link" data-a="ins">Ins Kapitel</button><button class="link" data-a="done">${n.done ? 'Offen' : 'Erledigt'}</button><button class="link" data-a="del">Löschen</button></div></li>`).join('') : '<p class="hint">Noch keine Gedanken.</p>') + '</ul>';
      $('#noteAdd').onclick = async () => { const t = $('#noteIn').value.trim(); if (!t) return; await st.store.addNote(st.pid, t); renderAside(); };
      $('#noteIn').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#noteAdd').click(); };
      body.querySelector('.nlist').onclick = async e => {
        const a = e.target.dataset.a; if (!a) return;
        const li = e.target.closest('li'), n = notes.find(x => x.id === li.dataset.id);
        if (a === 'done') { await st.store.updateNote(n.id, { done: !n.done }); renderAside(); }
        if (a === 'del') { await st.store.deleteNote(n.id); renderAside(); toast('Gedanke gelöscht.', 'Rückgängig', async () => { await st.store.addNote(st.pid, n.text, n); renderAside(); }); }
        if (a === 'ins' && st.cid) { editor.focus(); if (st.savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(st.savedRange); } document.execCommand('insertHTML', false, C.textToHtml(n.text)); markDirty(); }
      };
    }
    if (tab === 'notizen') {
      const c = st.chapters.get(st.cid);
      body.innerHTML = '<p class="hint">Private Notizen zu diesem Kapitel. Sie erscheinen nie im Buch.</p><textarea class="area" id="chNotes" style="min-height:50vh"></textarea>';
      const ta = $('#chNotes'); ta.value = (c && c.notes) || '';
      let t = 0;
      ta.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const h = await st.store.updateChapter(st.cid, { notes: ta.value }); st.chapters.set(st.cid, h); }, 800); };
    }
    if (tab === 'versionen') {
      if (!st.cid) { body.innerHTML = '<p class="hint">Kein Kapitel geöffnet.</p>'; return; }
      await flush();
      const vs = await st.store.listVersions(st.cid).catch(() => []);
      if (!stillHere()) return;
      const K = { auto: 'Automatisch', manuell: 'Von Hand', tag: 'Tagessicherung', konflikt: 'Anderes Fenster', 'vor-wiederherstellung': 'Vor Wiederherstellung', 'vor-ersetzen': 'Vor Ersetzen', 'vor-typografie': 'Vor Typografie', 'vor-ki': 'Vor KI-Prüfung', journal: 'Ungesicherter Stand' };
      body.innerHTML = '<p class="hint">Versionen von «' + esc(st.chapters.get(st.cid).title) + '». Alle zehn Minuten automatisch, dazu eine Tagessicherung. Wiederherstellen sichert vorher den aktuellen Stand.</p><div class="row"><button class="btn primary" id="vNow">Version jetzt sichern</button></div>' +
        '<ul class="vlist">' + (vs.length ? vs.map(v => `<li data-id="${esc(v.id)}"><span>${esc(clock(v.ts))}<br><span class="k">${esc(K[v.kind] || v.kind)}${v.label && v.kind === 'manuell' ? ' · ' + esc(v.label) : ''}</span></span><span class="k">${fmt(v.words || 0)} W.</span><span class="acts"><button class="link" data-a="view">Ansehen</button><button class="link" data-a="restore">Wiederherstellen</button></span></li>`).join('') : '<p class="hint">Noch keine Versionen.</p>') + '</ul>';
      $('#vNow').onclick = async () => { const l = await dialog({ title: 'Version sichern', input: '', placeholder: 'Bezeichnung (optional), z. B. «vor dem Umschreiben»', okText: 'Sichern' }); if (l === false) return; await flush(); await st.store.snapshot(st.cid, 'manuell', l.trim() || 'Von Hand gesichert'); renderAside(); toast('Version gesichert.'); };
      body.querySelector('.vlist').onclick = async e => {
        const a = e.target.dataset.a; if (!a) return;
        const id = e.target.closest('li').dataset.id;
        if (a === 'view') {
          const r = await st.store.loadVersion(id);
          const node = document.createElement('pre'); node.textContent = C.htmlToText(r.html || '') || '(leer)';
          if (await dialog({ title: 'Version vom ' + clock(r.version.ts), node, okText: 'Diese Version wiederherstellen', cancelText: 'Schliessen' }) === false) return;
        } else if (await dialog({ title: 'Version wiederherstellen?', text: 'Der aktuelle Stand wird vorher als Version gesichert.', okText: 'Wiederherstellen' }) === false) return;
        await flush(); await st.store.restoreVersion(st.cid, id); await openChapter(st.cid, true); renderAside(); toast('Version wiederhergestellt.');
      };
    }
    if (tab === 'papierkorb') {
      const all = await st.store.listChapters(st.pid).catch(() => []);
      if (!stillHere()) return;
      const tr = all.filter(c => c.trashed).sort((a, b) => b.trashed - a.trashed);
      body.innerHTML = '<p class="hint">Gelöschte Kapitel bleiben hier, bis du sie endgültig löschst.</p><ul class="vlist">' + (tr.length ? tr.map(c => `<li data-id="${esc(c.id)}"><span>${esc(c.title)}<br><span class="k">gelöscht ${esc(relTime(c.trashed))}</span></span><span class="k">${fmt(c.words || 0)} W.</span><span class="acts"><button class="link" data-a="restore">Wiederherstellen</button><button class="link" data-a="purge">Endgültig löschen</button></span></li>`).join('') : '<p class="hint">Der Papierkorb ist leer.</p>') + '</ul>';
      body.querySelector('.vlist').onclick = async e => {
        const a = e.target.dataset.a; if (!a) return;
        const id = e.target.closest('li').dataset.id, c = tr.find(x => x.id === id);
        if (a === 'restore') { st.meta = await st.store.restoreChapter(st.pid, id); await reloadChapterList(); renderAside(); toast('Kapitel wiederhergestellt.'); }
        if (a === 'purge') {
          if (await dialog({ title: 'Endgültig löschen?', text: '«' + c.title + '» und alle seine Versionen werden unwiderruflich gelöscht.', okText: 'Endgültig löschen', danger: true }) === false) return;
          await st.store.purgeChapter(id); st.chapters.delete(id); renderAside(); toast('Endgültig gelöscht.');
        }
      };
    }
    if (tab === 'sicherheit') {
      const integ = st.integrity;
      body.innerHTML = `<h4>Speicherort</h4><p class="hint">${esc(st.storageNote)}</p>${st.lastDailyInfo ? '<p class="hint">' + esc(st.lastDailyInfo) + '</p>' : ''}
        <h4>Export</h4><p class="hint">Die Projektdatei (.wortwerk.json) enthält alles: Kapitel, Notizen, Gedanken, Buchgedächtnis, Satzeinstellungen. Lege sie zusätzlich in iCloud Drive ab, so hast du eine unabhängige Sicherung.</p>
        <div class="row"><button class="btn primary" data-x="wortwerk">Projektdatei</button><button class="btn" data-x="md">Markdown</button><button class="btn" data-x="txt">Text</button><button class="btn" data-x="html">HTML</button></div>
        <h4>Buch weitergeben</h4><p class="hint">E-Book im Format EPUB 3 (mit Inhaltsverzeichnis, Titelei und, falls gestaltet, Umschlagbild) und ein Word-Dokument mit Formatvorlagen für Lektorat oder Verlag. Angaben wie Widmung und Impressum stammen aus dem Buchsatz.</p>
        <div class="row"><button class="btn" id="xEpub">E-Book (EPUB)</button><button class="btn" id="xDocx">Word (DOCX)</button></div>
        <h4>Import</h4><p class="hint">Eine Projektdatei (.wortwerk.json oder ältere .wortwerk) wird als neues Buch angelegt, nichts wird überschrieben. Text- und Markdown-Dateien werden als neues Kapitel eingefügt.</p>
        <div class="row"><button class="btn" id="impHere">Datei importieren</button></div>
        ${macBackupPanel()}
        <h4>Integrität</h4><div id="integ">${integ ? (integ.ok ? '<p class="check">Alle ' + integ.chapters + ' Kapitel geprüft: in Ordnung.</p>' : integ.problems.map(p => '<p class="check bad">' + esc((p.title ? '«' + p.title + '»: ' : '') + p.reason) + '</p>').join('')) : '<p class="hint">Noch nicht geprüft.</p>'}</div>
        <div class="row"><button class="btn" id="integRun">Jetzt prüfen</button>${integ && integ.problems.some(p => p.fix === 'order' || /Reihenfolge/.test(p.reason)) ? '<button class="btn" id="integFix">Reihenfolge reparieren</button>' : ''}</div>`;
      body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => exportAs(b.dataset.x));
      wireMacBackupPanel();
      $('#xEpub').onclick = () => exportBook('epub'); $('#xDocx').onclick = () => exportBook('docx');
      $('#impHere').onclick = () => pickFile('chapter');
      $('#integRun').onclick = async () => { await flush(); $('#integ').innerHTML = '<p class="hint">Wird geprüft …</p>'; st.integrity = await st.store.checkIntegrity(st.pid); renderAside(); };
      const fx = $('#integFix'); if (fx) fx.onclick = async () => { await st.store.repairOrder(st.pid); await reloadChapterList(); st.integrity = await st.store.checkIntegrity(st.pid); renderAside(); };
    }
    if (tab === 'ansicht') {
      const voices = germanVoices();
      body.innerHTML = `<h4>Erscheinung</h4><div class="seg" id="modeSeg">${[['hell', 'Hell'], ['dunkel', 'Dunkel'], ['sepia', 'Sepia'], ['papier', 'Papier']].map(([k, l]) => `<button data-m="${k}" aria-pressed="${prefs.mode === k}">${l}</button>`).join('')}</div>
        <label class="opt"><input type="checkbox" id="pAuto" ${prefs.mode === 'auto' ? 'checked' : ''}><span>Hell und dunkel automatisch wie das System</span></label>
        <label class="field"><span>Schriftgrösse: <b id="vFs">${prefs.fs}</b> px</span><input type="range" id="pFs" min="15" max="26" step="1" value="${prefs.fs}"></label>
        <label class="field"><span>Zeilenabstand: <b id="vLh">${prefs.lh}</b></span><input type="range" id="pLh" min="1.4" max="2.1" step="0.05" value="${prefs.lh}"></label>
        <label class="field"><span>Zeilenlänge: <b id="vMe">${prefs.measure}</b> Geviert</span><input type="range" id="pMe" min="28" max="48" step="1" value="${prefs.measure}"></label>
        <h4>Seiten und Prüfung</h4>
        <label class="opt"><input type="checkbox" id="pPages" ${prefs.pages !== false ? 'checked' : ''}><span>Seitenansicht: Seitenwechsel wie im Buch (Format aus dem Buchsatz)</span></label>
        <label class="opt"><input type="checkbox" id="pLive" ${prefs.live !== false ? 'checked' : ''}><span>Satzzeichen beim Schreiben prüfen (rot: Fehler, blau: Hinweis). Läuft nur auf diesem Gerät, ohne KI.</span></label>
        <label class="opt"><input type="checkbox" id="pLiveK" ${prefs.liveKomma !== false ? 'checked' : ''}><span>Kommahinweise vor «dass», «weil», «wenn» …</span></label>
        ${prefs.liveIgnore && prefs.liveIgnore.length ? '<p class="hint">' + prefs.liveIgnore.length + ' ignorierte Stellen. <button class="link" id="pLiveReset">Zurücksetzen</button></p>' : ''}
        <h4>Fokusmodus</h4>
        <label class="opt"><input type="checkbox" id="pDim" ${prefs.dim ? 'checked' : ''}><span>Aktuellen Absatz hervorheben</span></label>
        <label class="opt"><input type="checkbox" id="pTw" ${prefs.typewriter ? 'checked' : ''}><span>Schreibmaschinenmodus (Zeile bleibt in der Mitte)</span></label>
        <label class="field">Schreibziel pro Sitzung (Wörter, 0 = aus)<input type="number" id="pGoal" min="0" step="50" value="${prefs.sessionGoal}"></label>
        <h4>Diktat</h4>
        <label class="opt"><input type="checkbox" id="pCmd" ${prefs.cmds ? 'checked' : ''}><span>Sprachbefehle («neuer Absatz», «Komma», «Anführungszeichen auf»)</span></label>
        <label class="opt"><input type="checkbox" id="pFill" ${prefs.fillers ? 'checked' : ''}><span>Füllwörter entfernen (äh, ähm)</span></label>
        <label class="opt"><input type="checkbox" id="pRep" ${prefs.repeats ? 'checked' : ''}><span>Versehentliche Wortwiederholungen entfernen</span></label>
        <label class="opt"><input type="checkbox" id="pRaw" ${prefs.keepRaw ? 'checked' : ''}><span>Ursprüngliche Transkription in der Gedankenablage aufbewahren</span></label>
        <h4>KI-Unterstützung</h4>
        <label class="opt"><input type="checkbox" id="pKi" ${prefs.kiConsent ? 'checked' : ''}><span>KI-Prüfung erlaubt (nur ausgewählte Absätze werden an Claude geschickt)</span></label>
        <label class="opt"><input type="checkbox" id="pDA" ${prefs.dictAuto ? 'checked' : ''}><span>Diktierten Text nach dem Stopp automatisch aufbereiten</span></label>
        <label class="field"><span>Modus für Diktate</span><select id="pDM">${Object.entries(window.WWKi.MODI).map(([k, l]) => `<option value="${k}" ${prefs.dictKiMode === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <h4>Vorlesen</h4>
        ${voices.length ? `<label class="field">Stimme<select id="pVoice">${voices.map(v => `<option ${v.name === prefs.voice ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>` : '<p class="hint">Keine Systemstimme gefunden; Wortwerk nutzt dann die Claude-Stimme, falls verfügbar.</p>'}
        <label class="field"><span>Tempo: <b id="vRate">${prefs.rate}</b></span><input type="range" id="pRate" min="0.7" max="1.5" step="0.05" value="${prefs.rate}"></label>`;
      const bind = (id, key, conv, out) => { const el = $('#' + id); el.oninput = el.onchange = () => { prefs[key] = conv(el); savePrefs(); applyView(); updateSession(); if (out) $('#' + out).textContent = prefs[key]; }; };
      bind('pFs', 'fs', e => +e.value, 'vFs'); bind('pLh', 'lh', e => +e.value, 'vLh'); bind('pMe', 'measure', e => +e.value, 'vMe');
      bind('pDim', 'dim', e => e.checked); bind('pTw', 'typewriter', e => e.checked); bind('pGoal', 'sessionGoal', e => Math.max(0, +e.value || 0));
      bind('pCmd', 'cmds', e => e.checked); bind('pFill', 'fillers', e => e.checked); bind('pRep', 'repeats', e => e.checked); bind('pRaw', 'keepRaw', e => e.checked);
      bind('pRate', 'rate', e => +e.value, 'vRate'); bind('pKi', 'kiConsent', e => e.checked); bind('pDA', 'dictAuto', e => e.checked); bind('pDM', 'dictKiMode', e => e.value); if ($('#pVoice')) bind('pVoice', 'voice', e => e.value);
      $('#pPages').onchange = e => setPages(e.target.checked);
      $('#pLive').onchange = e => { prefs.live = e.target.checked; savePrefs(); liveRun(); };
      $('#pLiveK').onchange = e => { prefs.liveKomma = e.target.checked; savePrefs(); lv.cache = new WeakMap(); liveRun(); };
      if ($('#pLiveReset')) $('#pLiveReset').onclick = () => { prefs.liveIgnore = []; lv.ignore = new Set(); savePrefs(); liveRun(); renderAside(); };
      $('#pAuto').onchange = e => { prefs.mode = e.target.checked ? 'auto' : 'hell'; savePrefs(); applyView(); renderAside(); };
      $('#modeSeg').onclick = e => { const m = e.target.dataset.m; if (!m) return; prefs.mode = m; savePrefs(); applyView(); renderAside(); };
    }
  }

  /* ---------- Export / Import ---------- */
  /* Datei über die Claude-Downloads übergeben. Ergebnis: 'saved' | 'declined' | 'failed' */
  async function saveFile(name, data) {
    if (!st.dl) return 'failed';
    try {
      await st.dl.save({ filename: name, data });
      toast('«' + name + '» wurde übergeben. Wähle den Speicherort, z. B. iCloud Drive.');
      return 'saved';
    } catch (e) {
      const c = e && e.code;
      if (c === 'declined') { toast('Speichern abgebrochen.'); return 'declined'; }
      if (c === 'rate_limited') { toast('Ein Speicherdialog ist schon offen. Bitte kurz warten und erneut versuchen.'); return 'declined'; }
      if (c === 'host_unavailable') { toast('Diese App-Ansicht kann keine Dateien speichern. Öffne Wortwerk im Browser oder auf dem Mac.'); return 'declined'; }
      return 'failed';
    }
  }

  async function exportAs(kind, pid) {
    pid = pid || st.pid;
    if (pid === st.pid) await flush();
    let file;
    try { file = await st.store.exportProject(pid); } catch (e) { toast('Export fehlgeschlagen: ' + e.message); return; }
    const base = (file.meta.title || 'Buch').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Buch';
    const stamp = C.dayKey(Date.now());
    let data, name;
    if (kind === 'wortwerk') { data = JSON.stringify(file, null, 1); name = base + ' ' + stamp + '.wortwerk.json'; }
    if (kind === 'md') { data = '# ' + file.meta.title + '\n\n' + file.chapters.map(c => '## ' + c.title + '\n\n' + C.htmlToMarkdown(c.html)).join('\n\n') + '\n'; name = base + '.md'; }
    if (kind === 'txt') { data = file.meta.title.toUpperCase() + '\n\n\n' + file.chapters.map(c => c.title + '\n\n' + C.htmlToText(c.html)).join('\n\n\n') + '\n'; name = base + '.txt'; }
    if (kind === 'html') {
      data = '<!DOCTYPE html><html lang="de-CH"><head><meta charset="utf-8"><title>' + esc(file.meta.title) + '</title><style>body{max-width:38em;margin:3em auto;padding:0 1em;font:18px/1.65 Georgia,serif;color:#222}h1,h2{font-weight:500}p{margin:0;text-indent:1.4em}h2+p,hr+p{text-indent:0}hr{border:0;text-align:center}hr::after{content:"❦"}</style></head><body><h1>' + esc(file.meta.title) + '</h1>' +
        (file.meta.author ? '<p style="text-indent:0"><em>' + esc(file.meta.author) + '</em></p>' : '') + file.chapters.map(c => '<h2>' + esc(c.title) + '</h2>' + c.html).join('') + '</body></html>';
      name = base + '.html';
    }
    const r = await saveFile(name, data);
    if (r !== 'failed') return;
    const node = document.createElement('pre'); node.textContent = data.length > 200000 ? data.slice(0, 200000) + '\n…' : data;
    const ok = await dialog({ title: 'Export: ' + name, text: 'Herunterladen ist hier nicht verfügbar. Du kannst den Inhalt kopieren und als Datei speichern.', node, okText: 'Kopieren', cancelText: 'Schliessen' });
    if (ok) { try { await navigator.clipboard.writeText(data); toast('Kopiert.'); } catch (e) { toast('Kopieren wurde vom Browser verweigert.'); } }
  }

  let pickMode = 'project';
  function pickFile(mode) { pickMode = mode; $('#fileIn').value = ''; $('#fileIn').click(); }
  $('#importBtn').onclick = () => pickFile('project');
  $('#fileIn').onchange = async () => {
    const f = $('#fileIn').files[0]; if (!f) return;
    const text = await f.text();
    try {
      if (/\.(wortwerk|json)$/i.test(f.name)) {
        const { meta, warnings } = await st.store.importProject(text);
        if (warnings.length) await dialog({ title: 'Import mit Hinweis', text: warnings.join(' '), cancelText: null });
        toast('«' + meta.title + '» wurde als neues Buch importiert.');
        if (st.pid) await showLibrary(); else renderLibrary();
      } else {
        const html = C.textToHtml(text), title = f.name.replace(/\.(txt|md|markdown)$/i, '');
        if (pickMode === 'chapter' && st.pid) {
          await flush();
          const h = await st.store.createChapter(st.pid, title);
          await st.store.saveChapter(h.id, html);
          await reloadChapterList(); await openChapter(h.id); toast('Als neues Kapitel importiert.');
        } else {
          const m = await st.store.createProject({ title, chapters: [{ title, html }] });
          toast('Als neues Buch importiert.'); openProject(m.id);
        }
      }
    } catch (e) { dialog({ title: 'Import nicht möglich', text: e.message, cancelText: null }); }
  };

  /* ---------- Kontextmenü ---------- */
  function menu(x, y, items) {
    layer.querySelector('.ctx')?.remove();
    const m = document.createElement('div'); m.className = 'ctx'; m.setAttribute('role', 'menu');
    items.filter(i => !i[2]).forEach(([label, fn]) => { const b = document.createElement('button'); b.textContent = label; b.setAttribute('role', 'menuitem'); b.onclick = () => { m.remove(); fn(); }; m.append(b); });
    layer.append(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
    m.querySelector('button')?.focus();
  }

  /* ---------- Buchsatz und PDF ---------- */
  const SATZ = window.WWSatz;
  const S_FEAT = SATZ.FEATURES;
  const sz = { libs: null, fonts: {}, env: {}, layout: null, book: null, busy: false, timer: 0, obs: null, dirtyText: true };
  const FONTFILES = { literata: 'Literata', garamond: 'EBGaramond', instrument: 'InstrumentSans' };
  const SANSFILES = { r: '400-normal', i: '400-normal', b: '600-normal', bi: '600-normal' }; // Instrument Sans hat keine Kursive
  const STYLES = { r: '400-normal', i: '400-italic', b: '600-normal', bi: '600-italic' };
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Programmteil konnte nicht geladen werden: ' + src)); document.head.append(s); });

  async function satzLibs() {
    if (sz.libs) return sz.libs;
    if (!window.PDFLib) await loadScript('vendor/pdf-lib.min.js');
    if (!window.fontkit) await loadScript('vendor/fontkit.umd.min.js');
    if (!window.createHyphenator) await loadScript('vendor/hyphen.js');
    if (!window.hyphenationPatternsDe1996) await loadScript('vendor/hyphen-de-1996.js');
    sz.libs = { PDFLib: window.PDFLib, fontkit: window.fontkit, hyph: window.createHyphenator(window.hyphenationPatternsDe1996) };
    return sz.libs;
  }
  async function satzFonts(family) {
    if (sz.fonts[family]) return sz.fonts[family];
    const libs = await satzLibs();
    const bytes = {}, kit = {};
    for (const [k, f] of Object.entries(STYLES)) {
      const res = await fetch('fonts/' + FONTFILES[family] + '-' + (family === 'instrument' ? SANSFILES[k] : f) + '.ttf');
      if (!res.ok) throw new Error('Schrift konnte nicht geladen werden.');
      bytes[k] = new Uint8Array(await res.arrayBuffer());
      kit[k] = libs.fontkit.create(bytes[k]);
      try { const ff = new FontFace('WWS-' + family + '-' + k, bytes[k].slice(0)); await ff.load(); document.fonts.add(ff); } catch (e) { /* Vorschau fällt auf Systemschrift zurück */ }
    }
    const cache = new Map();
    const measure = (t, s, size) => {
      const key = s + '\u0001' + t; let w = cache.get(key);
      if (w == null) { const f = kit[s] || kit.r; let a = 0; for (const g of f.layout(t, S_FEAT).glyphs) a += g.advanceWidth; w = a / f.unitsPerEm; cache.set(key, w); }
      return w * size;
    };
    sz.fonts[family] = { bytes, kit, env: { measure, hyph: libs.hyph, hasGlyph: (ch, s) => (kit[s] || kit.r).hasGlyphForCodePoint(ch.codePointAt(0)) } };
    return sz.fonts[family];
  }
  const satzSettings = () => Object.assign(SATZ.defaults(st.meta.satz && st.meta.satz.format), st.meta.satz || {});

  async function collectBook() {
    await flush();
    const chapters = [];
    for (const id of st.meta.order) {
      const r = await st.store.loadChapter(id);
      chapters.push({ title: r.header.title, blocks: SATZ.htmlToBlocks(r.html || '') });
    }
    return { title: st.meta.title, subtitle: st.meta.subtitle, author: st.meta.author, chapters };
  }

  async function openSatz() {
    if (!st.pid) return;
    $('#cover').classList.add('hidden');
    $('#satz').classList.remove('hidden');
    $('#studio').classList.add('hidden');
    sz.dirtyText = true;
    $('#satzZoom').value = prefs.satzZoom || 300; $('#satzFrame').checked = !!prefs.satzRahmen;
    renderSatzPanel();
    await relayout();
  }
  function closeSatz() { $('#satz').classList.add('hidden'); $('#studio').classList.remove('hidden'); if (sz.obs) sz.obs.disconnect(); $('#satzPages').innerHTML = ''; sz.layout = null; }

  async function relayout() {
    const s = satzSettings();
    sz.busy = true; $('#satzState').textContent = 'Wird gesetzt …'; $('#satzPdf').disabled = true;
    try {
      const fonts = await satzFonts(s.schrift);
      if (sz.dirtyText || !sz.book) { sz.book = await collectBook(); sz.dirtyText = false; }
      await new Promise(r => setTimeout(r, 20));
      const t0 = performance.now();
      sz.layout = SATZ.layoutBook(sz.book, s, fonts.env);
      sz.ms = Math.round(performance.now() - t0);
      renderSatzPages(); renderSatzReport();
      $('#satzState').textContent = sz.layout.pages.length + ' Seiten';
      $('#satzPdf').disabled = false;
    } catch (e) {
      $('#satzState').textContent = 'Satz nicht möglich';
      $('#satzReport').innerHTML = '<p class="check bad">' + esc(e.message) + '</p>';
    } finally { sz.busy = false; }
  }
  function scheduleRelayout() { clearTimeout(sz.timer); sz.timer = setTimeout(relayout, 350); }

  function saveSatz(patch) {
    st.meta.satz = Object.assign(satzSettings(), patch);
    pv.geo = null; schedulePaginate(300);
    clearTimeout(sz.saveT); sz.saveT = setTimeout(() => st.store.updateProject(st.pid, { satz: st.meta.satz }).then(m => { st.meta = Object.assign(m, { satz: st.meta.satz }); }).catch(() => toast('Einstellungen konnten nicht gesichert werden.')), 600);
    scheduleRelayout();
  }

  function renderSatzPanel() {
    const s = satzSettings();
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
    const sizes = []; for (let x = 9; x <= 13; x += 0.25) sizes.push(x);
    const cb = (k, l) => `<label class="opt"><input type="checkbox" data-k="${k}" ${s[k] ? 'checked' : ''}><span>${l}</span></label>`;
    const num = (k, l, min, max, step) => `<label class="field"><span>${l}</span><input type="number" data-k="${k}" data-num min="${min}" max="${max}" step="${step}" value="${esc(s[k])}"></label>`;
    $('#satzPanel').innerHTML = `
      <h4>Format und Schrift</h4>
      <label class="field"><span>Buchformat</span><select data-k="format">${Object.entries(SATZ.FORMATE).map(([k, f]) => opt(k, f.name, s.format)).join('')}</select></label>
      <label class="field"><span>Schrift</span><select data-k="schrift">${Object.entries(SATZ.SCHRIFTEN).map(([k, l]) => opt(k, l, s.schrift)).join('')}</select></label>
      <div class="two"><label class="field"><span>Grösse (pt)</span><select data-k="size" data-num>${sizes.map(x => opt(x, String(x).replace('.', ','), s.size)).join('')}</select></label>
      ${num('lead', 'Zeilenabstand (pt)', 10, 20, 0.1)}</div>
      ${cb('blocksatz', 'Blocksatz')}${cb('trennung', 'Silbentrennung (deutsche Regeln)')}
      ${num('einzug', 'Erstzeileneinzug (Geviert)', 0, 3, 0.25)}
      <h4>Ränder (mm)</h4>
      <div class="two">${num('innen', 'Innen (Bund)', 8, 40, 0.5)}${num('aussen', 'Aussen', 8, 40, 0.5)}${num('oben', 'Oben', 8, 40, 0.5)}${num('unten', 'Unten', 8, 40, 0.5)}</div>
      <h4>Kapitel und Seiten</h4>
      ${cb('kapitelRechts', 'Kapitel beginnen auf einer rechten Seite')}${cb('kapitelNummer', 'Kapitelnummer über dem Titel')}
      <label class="field"><span>Abstand vor dem Kapiteltitel: <b>${Math.round(s.kapitelAbstand * 100)} %</b> der Seite</span><input type="range" data-k="kapitelAbstand" data-num min="0.08" max="0.4" step="0.02" value="${s.kapitelAbstand}"></label>
      ${cb('kolumnentitel', 'Kolumnentitel (links Buchtitel, rechts Kapitel)')}
      <label class="field"><span>Seitenzahl</span><select data-k="seitenzahl">${opt('unten-mitte', 'Unten in der Mitte', s.seitenzahl)}${opt('aussen-unten', 'Unten aussen', s.seitenzahl)}${opt('aussen-oben', 'Oben aussen', s.seitenzahl)}</select></label>
      <label class="field"><span>Szenentrenner</span><select data-k="szene">${opt('* * *', '* * *', s.szene)}${opt('⁂', '⁂', s.szene)}${opt('·  ·  ·', '·  ·  ·', s.szene)}${opt('leer', 'Leerzeile', s.szene)}</select></label>
      <h4>Titelei</h4>
      ${cb('schmutztitel', 'Schmutztitel')}${cb('titelseite', 'Titelseite')}${cb('impressum', 'Impressum auf der Rückseite')}${cb('inhalt', 'Inhaltsverzeichnis')}
      <label class="field"><span>Widmung (optional)</span><input data-k="widmung" value="${esc(s.widmung)}"></label>
      <div class="two"><label class="field"><span>Jahr</span><input data-k="jahr" value="${esc(s.jahr)}"></label><label class="field"><span>ISBN (falls vorhanden)</span><input data-k="isbn" value="${esc(s.isbn)}"></label></div>
      <label class="field"><span>Weitere Angaben im Impressum</span><textarea class="area" data-k="impressumText" placeholder="z. B. Lektorat, Umschlaggestaltung, Verlag">${esc(s.impressumText)}</textarea></label>
      <div class="row"><button class="btn" id="satzReset">Format-Standard wiederherstellen</button></div>`;
    $('#satzPanel').oninput = $('#satzPanel').onchange = e => {
      const el = e.target, k = el.dataset.k; if (!k) return;
      if (e.type === 'input' && (el.tagName === 'SELECT' || el.type === 'checkbox')) return;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.hasAttribute('data-num')) { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) return; const mn = +el.min, mx = +el.max; if (el.min !== '' && v < mn) return; if (el.max !== '' && v > mx) return; }
      if (k === 'format') { const d = SATZ.defaults(v); saveSatz({ format: v, size: d.size, lead: d.lead, innen: d.innen, aussen: d.aussen, oben: d.oben, unten: d.unten }); renderSatzPanel(); return; }
      if (k === 'size') { saveSatz({ size: v, lead: Math.round(v * 1.34 * 10) / 10 }); renderSatzPanel(); return; }
      saveSatz({ [k]: v });
      if (k === 'kapitelAbstand') el.closest('label').querySelector('b').textContent = Math.round(v * 100) + ' %';
    };
    $('#satzReset').onclick = () => { const d = SATZ.defaults(s.format); saveSatz({ size: d.size, lead: d.lead, innen: d.innen, aussen: d.aussen, oben: d.oben, unten: d.unten, einzug: d.einzug, kapitelAbstand: d.kapitelAbstand }); renderSatzPanel(); };
  }

  function pageSvg(p) {
    const L = sz.layout, fam = L.settings.schrift;
    const t = p.items.map(it => `<text x="${it.x.toFixed(2)}" y="${it.y.toFixed(2)}" font-size="${it.size.toFixed(2)}" font-family="WWS-${fam}-${it.s}, ${it.s.includes('i') ? 'serif' : 'serif'}"${it.s.includes('i') ? ' font-style="italic"' : ''}${it.s.includes('b') ? ' font-weight="600"' : ''}>${esc(it.t)}</text>`).join('');
    return `<svg viewBox="0 0 ${L.geo.W.toFixed(2)} ${L.geo.H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Seite ${p.no}">${prefs.satzRahmen ? `<rect class="spiegel" x="${p.no % 2 ? L.geo.inner : L.geo.outer}" y="${L.geo.top}" width="${L.geo.textW}" height="${L.geo.firstBase + (L.geo.nLines - 1) * L.geo.lead - L.geo.top + L.geo.lead * 0.3}"/>` : ''}${t}</svg>`;
  }
  function renderSatzPages() {
    const L = sz.layout, host = $('#satzPages');
    const keep = host.scrollTop;
    if (sz.obs) sz.obs.disconnect();
    const spreads = [[null, L.pages[0]]];
    for (let i = 1; i < L.pages.length; i += 2) spreads.push([L.pages[i], L.pages[i + 1] || null]);
    const ratio = (L.geo.H / L.geo.W).toFixed(4);
    host.style.setProperty('--pw', (prefs.satzZoom || 300) + 'px');
    host.innerHTML = spreads.map(sp => `<div class="spread">${sp.map(p => p ? `<figure class="page" data-no="${p.no}" style="aspect-ratio:1/${ratio}"><div class="pg"></div><figcaption>${p.kind === 'leer' ? 'Vakat · ' : ''}${p.no}</figcaption></figure>` : `<div class="page none" style="aspect-ratio:1/${ratio}"></div>`).join('')}</div>`).join('');
    sz.obs = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const f = e.target, p = sz.layout && sz.layout.pages[+f.dataset.no - 1];
      if (p && !f.dataset.done) { f.querySelector('.pg').innerHTML = pageSvg(p); f.dataset.done = '1'; }
    }), { root: host, rootMargin: '600px 0px' });
    host.querySelectorAll('figure.page').forEach(f => sz.obs.observe(f));
    host.scrollTop = keep;
  }

  function renderSatzReport() {
    const L = sz.layout, r = L.report, s = L.settings, f = SATZ.FORMATE[s.format];
    const words = sz.book.chapters.reduce((a, c) => a + c.blocks.reduce((b, k) => b + C.countWords(k.runs.map(x => x.t).join('')), 0), 0);
    const items = [];
    items.push(['ok', L.pages.length + ' Seiten, ' + fmt(words) + ' Wörter, ' + f.name + ', ' + L.geo.nLines + ' Zeilen je Seite. Gesetzt in ' + (sz.ms / 1000).toFixed(1).replace('.', ',') + ' s.']);
    items.push([r.ueberlang ? 'bad' : 'ok', r.ueberlang ? r.ueberlang + ' Zeilen ragen über den Satzspiegel hinaus (sehr lange Wörter oder Adressen). Bitte im Text prüfen.' : 'Keine Zeile ragt über den Satzspiegel hinaus.']);
    items.push(['ok', 'Schusterjungen und Hurenkinder: ' + (r.schusterjungen + r.hurenkinder ? (r.schusterjungen + r.hurenkinder === 1 ? '1 Fall' : (r.schusterjungen + r.hurenkinder) + ' Fälle') + ' durch Umbruch vermieden' : 'keine aufgetreten') + '.']);
    if (r.kurzseiten) items.push(['info', r.kurzseiten + ' Seiten enden dadurch eine Zeile früher oder am Kapitelende. Das ist im Buchsatz üblich.']);
    if (r.locker) items.push(['info', r.locker + ' Zeilen mit weiten Wortabständen. Ein etwas kleinerer Schriftgrad oder schmalere Ränder verringern sie.']);
    if (r.fehlendeZeichen.length) items.push(['bad', 'Diese Zeichen fehlen in der Schrift und würden als Kästchen gedruckt: ' + r.fehlendeZeichen.map(c => '«' + c + '» (U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + ')').join(', ') + '. Bitte im Text ersetzen oder entfernen.']);
    if (L.pages.length % 4) items.push(['info', 'Die Seitenzahl ist nicht durch 4 teilbar. Viele Druckverfahren arbeiten mit Bogen; ob Leerseiten ergänzt werden müssen, sagt dir die Druckerei.']);
    $('#satzReport').innerHTML = '<h4>Satzprüfung</h4>' + items.map(([k, t]) => '<p class="check ' + (k === 'bad' ? 'bad' : k === 'info' ? 'info' : '') + '">' + esc(t) + '</p>').join('') +
      '<p class="hint">Das PDF ist ein Innenteil mit eingebetteten Schriften im Endformat, ohne Beschnittzugabe und Schnittmarken. Ob es den Anforderungen einer bestimmten Druckerei entspricht (z. B. PDF/X, Farbprofil, Beschnitt), prüft Wortwerk nicht. Bitte vor dem Druck mit der Druckerei abklären.</p>';
  }

  async function makePdf() {
    if (!sz.layout || sz.busy) return;
    const btn = $('#satzPdf'); btn.disabled = true;
    const L = sz.layout;
    try {
      const fonts = await satzFonts(L.settings.schrift);
      const bytes = await SATZ.renderPdf(L, sz.libs, { r: fonts.bytes.r.slice(0), i: fonts.bytes.i.slice(0), b: fonts.bytes.b.slice(0), bi: fonts.bytes.bi.slice(0) }, {
        title: st.meta.title, subtitle: st.meta.subtitle, author: st.meta.author,
        onPage: async (n, total) => { if (n % 25 === 0) { $('#satzState').textContent = 'PDF: Seite ' + n + ' von ' + total + ' …'; await new Promise(r => setTimeout(r, 0)); } }
      });
      $('#satzState').textContent = L.pages.length + ' Seiten';
      const base = (st.meta.title || 'Buch').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Buch';
      const name = base + ' – Innenteil ' + SATZ.FORMATE[L.settings.format].w + 'x' + SATZ.FORMATE[L.settings.format].h + '.pdf';
      sz.lastPdf = bytes;
      const r = await saveFile(name, new Blob([bytes], { type: 'application/pdf' }));
      if (r === 'failed') dialog({ title: 'PDF erstellt, aber nicht gespeichert', text: 'Das PDF (' + Math.round(bytes.length / 1024) + ' KB) wurde erzeugt, aber diese Ansicht kann keine Dateien speichern. Öffne Wortwerk in der Claude-App oder im Browser und versuche es dort.', cancelText: null });
    } catch (e) { toast('PDF konnte nicht erstellt werden. Dein Text ist unverändert.'); console.warn('PDF-Fehler', e && e.name); }
    finally { btn.disabled = false; }
  }

  $('#satzBtn').onclick = openSatz;
  $('#satzBack').onclick = closeSatz;
  $('#satzPdf').onclick = makePdf;
  $('#satzZoom').oninput = e => { prefs.satzZoom = +e.target.value; savePrefs(); $('#satzPages').style.setProperty('--pw', prefs.satzZoom + 'px'); };
  $('#satzFrame').onchange = e => { prefs.satzRahmen = e.target.checked; savePrefs(); renderSatzPages(); };

  /* ---------- Export als E-Book (EPUB 3) und Word (DOCX) ---------- */
  async function zipLib() { if (!window.fflate) await loadScript('vendor/fflate.min.js'); return window.fflate; }
  const fileBase = () => (st.meta.title || 'Buch').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Buch';
  async function bookForExport() {
    await flush();
    const s = satzSettings(), chapters = [];
    for (const id of st.meta.order) { const r = await st.store.loadChapter(id); chapters.push({ title: r.header.title, html: r.html || '', kommentare: r.header.kommentare || [] }); }
    return { title: st.meta.title, subtitle: st.meta.subtitle, author: st.meta.author, lang: 'de-CH', year: s.jahr, impressum: s.impressumText, widmung: s.widmung, font: SATZ.SCHRIFTEN[s.schrift], chapters, isbn: s.isbn };
  }
  async function exportBook(kind) {
    if (!st.pid) return;
    try {
      const book = await bookForExport(), fz = await zipLib();
      let bytes, name, mime, extra = '';
      if (kind === 'epub') {
        delete book.isbn; // Die ISBN im Buchsatz gilt für die Druckausgabe; ein E-Book braucht eine eigene.
        if (st.meta.cover) { try { const blob = await coverJpeg(); if (blob) { book.cover = { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'image/jpeg' }; extra = ' mit Umschlagbild'; } } catch (e) { extra = ' ohne Umschlagbild (konnte nicht gezeichnet werden)'; } }
        bytes = E_X.buildEpub(book, fz, new Date()); name = fileBase() + '.epub'; mime = 'application/epub+zip';
      } else {
        const n = book.chapters.reduce((x, c) => x + c.kommentare.length, 0);
        if (n) {
          const ans = await dialog({ title: 'Kommentare mitnehmen?', text: 'Dein Manuskript hat ' + n + (n === 1 ? ' Kommentar' : ' Kommentare') + '. Word zeigt sie am Rand wie eigene Kommentare. Nimm sie nur mit, wenn die Datei für dich oder dein Lektorat ist.', okText: 'Mit Kommentaren', cancelText: 'Ohne Kommentare' });
          book.kommentare = !!ans; if (ans) extra = ' mit ' + n + (n === 1 ? ' Kommentar' : ' Kommentaren');
        }
        bytes = E_X.buildDocx(book, fz, new Date()); name = fileBase() + '.docx'; mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; }
      const r = await saveFile(name, new Blob([bytes], { type: mime }));
      if (r === 'saved' && extra) toast('«' + name + '» wurde übergeben' + extra + '.');
      if (r === 'failed') dialog({ title: 'Datei erstellt, aber nicht gespeichert', text: 'Diese Ansicht kann keine Dateien speichern. Öffne Wortwerk in der Claude-App oder im Browser und versuche es dort.', cancelText: null });
    } catch (e) { toast('Export nicht möglich. Dein Text ist unverändert.'); console.warn('Export-Fehler', e && e.name); }
  }
  const E_X = window.WWExport;

  /* ---------- Buchprüfung (ohne KI, über das ganze Manuskript) ---------- */
  const PR = window.WWPruefung;
  const bp = { res: null, ts: 0, filter: 'alle', busy: false };
  async function runBuchpruefung() {
    if (bp.busy) return; bp.busy = true;
    try {
      await flush();
      const chapters = [];
      for (const id of st.meta.order) { const r = await st.store.loadChapter(id); chapters.push({ id, title: r.header.title, status: r.header.status, text: C.htmlToText(r.html || '') }); }
      const memory = await st.store.listMemory(st.pid).catch(() => []);
      bp.res = PR.checkBook(chapters, memory, { findPersonalData: window.WWLek.findPersonalData }); bp.ts = Date.now(); bp.pid = st.pid;
    } finally { bp.busy = false; }
  }
  async function jumpTo(f) {
    if (!f.cid || !st.meta.order.includes(f.cid)) { toast('Dieses Kapitel gibt es nicht mehr.'); return; }
    if (st.cid !== f.cid) await openChapter(f.cid);
    if (!f.stelle) return;
    const norm = t => t.replace(/\s+/g, ' ');
    const core = norm(f.kontext || '').replace(/^…|…$/g, ''), at = core.indexOf(norm(f.stelle));
    const around = at >= 0 ? core.slice(Math.max(0, at - 12), at + f.stelle.length + 12).split(/ {2,}|\n/)[0] : '';
    let hit = null;
    for (const el of editor.children) {
      const t = blockText(el), i = t.indexOf(f.stelle);
      if (i < 0) continue;
      if (!hit) hit = { el, i };
      if (around && norm(t).includes(around)) { hit = { el, i }; break; }
    }
    if (!hit) { toast('Diese Stelle wurde inzwischen verändert.'); return; }
    const r = textRange(hit.el, hit.i, hit.i + f.stelle.length); if (!r) return;
    if (hasHL) CSS.highlights.set('ki', new Highlight(r)); else { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    const top = r.getBoundingClientRect().top - $('#desk').getBoundingClientRect().top;
    $('#desk').scrollTop += top - $('#desk').clientHeight / 3;
  }
  async function renderBuchpruefung(body, stillHere) {
    const stale = !bp.res || bp.pid !== st.pid;
    if (stale) { bp.res = null; }
    const head = '<p class="hint">Prüft das ganze Buch ohne KI: Aufbau, Typografie und Tippfehler-Muster, Schreibweisen von Namen, persönliche Daten Dritter und offene Fragen im Buchgedächtnis. Nichts wird automatisch geändert.</p>' +
      '<div class="row"><button class="btn primary" id="bpRun">' + (bp.res ? 'Neu prüfen' : 'Ganzes Buch prüfen') + '</button>' + (bp.res ? '<span class="k">Stand: ' + esc(relTime(bp.ts)) + '</span>' : '') + '</div>';
    if (!bp.res) { body.innerHTML = head; $('#bpRun').onclick = async () => { $('#bpRun').disabled = true; $('#bpRun').textContent = 'Wird geprüft …'; await runBuchpruefung(); if (stillHere()) renderAside(); }; return; }
    const res = bp.res, cnt = k => res.filter(f => k === 'alle' || f.art === k).length;
    const sev = { fehler: 0, warnung: 0, hinweis: 0 }; res.forEach(f => sev[f.schwere]++);
    const arts = Object.keys(PR.ARTEN).filter(k => cnt(k));
    const list = res.map((f, i) => [f, i]).filter(([f]) => bp.filter === 'alle' || f.art === bp.filter);
    const title = cid => { const c = st.chapters.get(cid); return c ? c.title : ''; };
    const ctx = f => { if (!f.kontext) return ''; const at = f.kontext.indexOf(f.stelle); return at < 0 || !f.stelle.trim() ? esc(f.kontext) : esc(f.kontext.slice(0, at)) + '<mark>' + esc(f.stelle) + '</mark>' + esc(f.kontext.slice(at + f.stelle.length)); };
    const SCH = { fehler: 'Fehler', warnung: 'Prüfen', hinweis: 'Hinweis' };
    body.innerHTML = head + (res.length ? '<p class="check">' + [sev.fehler && sev.fehler + ' Fehler', sev.warnung && sev.warnung + ' zu prüfen', sev.hinweis && sev.hinweis + ' Hinweise'].filter(Boolean).join(', ') + '.</p>' : '<p class="check">Keine Befunde. Das Buch ist in allen geprüften Punkten in Ordnung.</p>') +
      (arts.length > 1 ? '<div class="bsum" id="bpF"><button data-f="alle" aria-pressed="' + (bp.filter === 'alle') + '">Alle ' + res.length + '</button>' + arts.map(k => '<button data-f="' + k + '" aria-pressed="' + (bp.filter === k) + '">' + esc(PR.ARTEN[k]) + ' ' + cnt(k) + '</button>').join('') + '</div>' : '') +
      '<ul class="blist" id="bpL">' + list.slice(0, 300).map(([f, i]) => `<li data-i="${i}"><div><span class="badge ${f.schwere}">${SCH[f.schwere]}</span> ${esc(f.text)}</div>` +
        (f.kontext ? '<div class="bctx">' + ctx(f) + '</div>' : '') + (f.liste ? '<div class="bctx">' + esc(f.liste.join(', ')) + '</div>' : '') +
        '<div class="acts">' + (f.cid ? '<span class="k">' + esc(title(f.cid)) + '</span><button class="link" data-a="show">Zeigen</button>' : '') + (f.fix === 'typografie' && f.cid ? '<button class="link" data-a="fix">Typografie in diesem Kapitel korrigieren</button>' : '') + '</div></li>').join('') + '</ul>' +
      (list.length > 300 ? '<p class="hint">' + (list.length - 300) + ' weitere Befunde. Bitte zuerst die obigen bearbeiten und neu prüfen.</p>' : '');
    $('#bpRun').onclick = async () => { $('#bpRun').disabled = true; $('#bpRun').textContent = 'Wird geprüft …'; await runBuchpruefung(); if (stillHere()) renderAside(); };
    const fl = $('#bpF'); if (fl) fl.onclick = e => { const b = e.target.closest('[data-f]'); if (b) { bp.filter = b.dataset.f; renderAside(); } };
    $('#bpL').onclick = async e => {
      const a = e.target.dataset.a; if (!a) return;
      const f = res[+e.target.closest('li').dataset.i];
      if (a === 'show') jumpTo(f);
      if (a === 'fix') { if (st.cid !== f.cid) await openChapter(f.cid); await applyTypography(); }
    };
  }

  /* ---------- Umschlag ---------- */
  const CV = window.WWCover;
  const cv = { img: null, view: 'druck', timer: 0, saveT: 0, scene: null, busy: false };
  const coverCfg = () => Object.assign(CV.defaults(st.meta), st.meta.cover || {});
  const coverFmt = () => { const f = SATZ.FORMATE[satzSettings().format]; return { w: f.w, h: f.h, name: f.name }; };
  const coverFont = cfg => (f, s) => f === 'sans' ? '"WWS-instrument-r", sans-serif' : '"WWS-' + cfg.schrift + '-' + s + '", ' + (cfg.schrift === 'instrument' ? 'sans-serif' : 'serif');
  async function coverEnv(cfg) {
    const main = await satzFonts(cfg.schrift), sans = await satzFonts('instrument');
    return { measure: main.env.measure, sans: (t, s, size) => sans.env.measure(t, 'r', size) };
  }
  async function coverImage(cfg) {
    if (!cfg.bild) return (cv.img = null);
    if (cv.img && cv.img.id === cfg.bild) return cv.img;
    const r = await st.store.loadAsset(cfg.bild).catch(() => null);
    if (!r) { cv.img = null; return null; }
    const el = new Image(); el.src = r.data;
    try { await el.decode(); } catch (e) { cv.img = null; return null; }
    cv.img = { id: cfg.bild, url: r.data, el, iw: el.naturalWidth, ih: el.naturalHeight, name: r.meta.name || '' };
    return cv.img;
  }
  async function openCover() {
    if (!st.pid) return;
    closeSatz();
    $('#cover').classList.remove('hidden'); $('#studio').classList.add('hidden');
    cv.img = null;
    renderCoverPanel();
    await drawCover();
  }
  function closeCover() { $('#cover').classList.add('hidden'); $('#studio').classList.remove('hidden'); $('#coverStage').innerHTML = ''; }
  async function drawCover() {
    const cfg = coverCfg();
    $('#coverState').textContent = 'Wird gezeichnet …';
    try {
      const [env, img] = [await coverEnv(cfg), await coverImage(cfg)];
      const fmt = coverFmt();
      cv.scene = CV.buildScene(cfg, fmt, env, img, cv.view);
      const stage = $('#coverStage');
      stage.classList.toggle('ebook', cv.view === 'ebook');
      stage.innerHTML = CV.toSvg(cv.scene, { image: img && img.url, guides: $('#coverGuides').checked, font: coverFont(cfg) });
      const druck = cv.view === 'druck' ? CV.buildScene(cfg, fmt, env, img, 'druck') : cv.scene;
      $('#coverState').textContent = fmt.name + (cfg.ruecken ? ', Rücken ' + String(cfg.ruecken).replace('.', ',') + ' mm' : '');
      renderCoverReport(druck);
      $('#coverPdf').disabled = false; $('#coverJpg').disabled = false;
    } catch (e) { $('#coverState').textContent = 'Umschlag nicht möglich'; $('#coverReport').innerHTML = '<p class="check bad">' + esc(e.message) + '</p>'; }
  }
  const scheduleCover = () => { clearTimeout(cv.timer); cv.timer = setTimeout(drawCover, 250); };
  function saveCover(patch, now) {
    st.meta.cover = Object.assign(coverCfg(), patch);
    const write = () => st.store.updateProject(st.pid, { cover: st.meta.cover }).then(m => { st.meta = Object.assign(m, { cover: st.meta.cover }); }).catch(() => toast('Umschlag konnte nicht gesichert werden.'));
    clearTimeout(cv.saveT);
    if (now) return write();
    cv.saveT = setTimeout(write, 600);
    scheduleCover();
  }
  function renderCoverReport(scene) {
    const items = scene.report.slice().sort((a, b) => ({ bad: 0, info: 1, ok: 2 })[a[0]] - ({ bad: 0, info: 1, ok: 2 })[b[0]]);
    $('#coverReport').innerHTML = '<h4>Prüfung</h4>' + (items.length ? items.map(([k, t]) => '<p class="check ' + (k === 'bad' ? 'bad' : k === 'info' ? 'info' : '') + '">' + esc(t) + '</p>').join('') : '<p class="check">Keine offenen Punkte.</p>') +
      '<p class="hint">Das Druck-PDF enthält Vorderseite, Rücken und Rückseite mit Beschnitt, eingebetteten Schriften und gesetzten Formatrahmen (TrimBox, BleedBox). Es ist in RGB angelegt und kein PDF/X; Farbprofil und Umwandlung in CMYK übernimmt Wortwerk nicht. Rückenbreite, Beschnitt und Dateivorgaben müssen von deiner Druckerei kommen; verlange vor dem Druck einen Proof.</p>' +
      '<p class="hint">Das E-Book-Bild ist ein JPEG mit 1600 Pixel Breite im Seitenverhältnis des Buchformats. Es wird beim EPUB-Export automatisch als Umschlag eingefügt.</p>';
  }
  function renderCoverPanel() {
    const c = coverCfg(), code = CV.isbn(c.isbn);
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
    const rng = (k, l, min, max, step, show) => `<label class="field"><span>${l}: <b>${show(c[k])}</b></span><input type="range" data-k="${k}" data-num data-show="${k}" min="${min}" max="${max}" step="${step}" value="${esc(c[k])}"></label>`;
    const pct = v => Math.round(v * 100) + ' %';
    const img = cv.img && cv.img.id === c.bild ? cv.img : null;
    $('#coverPanel').innerHTML = `
      <h4>Gestaltung</h4>
      <label class="field"><span>Vorlage</span><select data-k="vorlage">${Object.entries(CV.VORLAGEN).map(([k, l]) => opt(k, l, c.vorlage)).join('')}</select></label>
      <div class="swatches" id="cvPal">${CV.PALETTEN.map((p, i) => `<button type="button" data-p="${i}" title="${esc(p.name)}" aria-label="Farben ${esc(p.name)}" style="--a:${p.f1};--b:${p.f2}"></button>`).join('')}</div>
      <div class="colors"><label>Grundfarbe<input type="color" data-k="f1" value="${esc(c.f1)}"></label><label>Akzent<input type="color" data-k="f2" value="${esc(c.f2)}"></label><label>Schrift<input type="color" data-k="tx" value="${esc(c.tx)}"></label></div>
      <label class="field"><span>Schrift</span><select data-k="schrift">${Object.entries(CV.SCHRIFTEN).map(([k, l]) => opt(k, l, c.schrift)).join('')}</select></label>
      <h4>Vorderseite</h4>
      <label class="field"><span>Titel</span><input data-k="titel" value="${esc(c.titel)}"></label>
      <label class="field"><span>Untertitel</span><input data-k="untertitel" value="${esc(c.untertitel)}"></label>
      <label class="field"><span>Autorin oder Autor</span><input data-k="autor" value="${esc(c.autor)}"></label>
      <p class="hint">Diese Angaben gelten nur für den Umschlag. Buchtitel und Name im Buch änderst du in den Buchangaben.</p>
      <h4>Bild</h4>
      ${c.bild ? `<div class="thumb">${img ? `<img src="${esc(img.url)}" alt="">` : ''}<span>${img ? esc(img.name || 'Bild') + '<br>' + img.iw + ' × ' + img.ih + ' Pixel' : 'Bild wird geladen …'}</span></div>` : '<p class="hint">JPEG oder PNG. Grosse Bilder werden auf 3000 Pixel verkleinert und als JPEG im Buch gespeichert; das Original bleibt auf deinem Mac unverändert.</p>'}
      <div class="row"><button class="btn" id="cvImg">${c.bild ? 'Anderes Bild' : 'Bild wählen'}</button>${c.bild ? '<button class="btn" id="cvImgDel">Bild entfernen</button>' : ''}</div>
      ${c.bild ? rng('bildX', 'Ausschnitt waagrecht', 0, 1, 0.01, pct) + rng('bildY', 'Ausschnitt senkrecht', 0, 1, 0.01, pct) + rng('bildZoom', 'Vergrösserung', 1, 3, 0.05, v => Math.round(v * 100) + ' %') + (c.vorlage === 'bild' ? rng('abdunkeln', 'Grundfarbe unter dem Titel', 0, 0.9, 0.05, pct) : '') : ''}
      <h4>Rückseite</h4>
      <label class="field"><span>Klappentext</span><textarea class="area" data-k="klappentext" rows="6" placeholder="Dein Text für die Rückseite">${esc(c.klappentext)}</textarea></label>
      <label class="field"><span>Kurzbiografie (optional)</span><textarea class="area" data-k="bio" rows="3">${esc(c.bio)}</textarea></label>
      <label class="field"><span>ISBN der Druckausgabe</span><input data-k="isbn" value="${esc(c.isbn)}" placeholder="978-…" inputmode="numeric"><span id="cvIsbn" class="${code.ok ? 'ok' : code.leer ? '' : 'bad'}">${code.ok ? 'Gültig. Strichcode wird erzeugt.' : esc(code.error || '')}</span></label>
      <h4>Druck</h4>
      <p class="hint">Format: ${esc(coverFmt().name)} (wie im Buchsatz).</p>
      <div class="two"><label class="field"><span>Rückenbreite (mm)</span><input type="number" data-k="ruecken" data-num min="0" max="120" step="0.1" value="${esc(c.ruecken)}"></label>
      <label class="field"><span>Beschnitt (mm)</span><input type="number" data-k="beschnitt" data-num min="0" max="10" step="0.5" value="${esc(c.beschnitt)}"></label></div>
      <div class="row"><button class="btn" id="cvSpine">Rücken schätzen</button></div>
      <p class="hint" id="cvSpineInfo">Die genaue Rückenbreite hängt von Papier und Bindung ab. Verwende die Angabe deiner Druckerei; die Schätzung ist nur ein Anhaltspunkt für die Gestaltung.</p>
      <label class="field"><span>Schrift auf dem Rücken</span><select data-k="ruecklauf">${opt('unten-oben', 'Von unten nach oben', c.ruecklauf)}${opt('oben-unten', 'Von oben nach unten', c.ruecklauf)}</select></label>
      <label class="opt"><input type="checkbox" data-k="schnittmarken" ${c.schnittmarken ? 'checked' : ''}><span>Schnittmarken im PDF</span></label>`;
    const panel = $('#coverPanel');
    panel.oninput = panel.onchange = e => {
      const el = e.target, k = el.dataset.k; if (!k) return;
      if (e.type === 'input' && (el.tagName === 'SELECT' || el.type === 'checkbox')) return;
      if (e.type === 'change' && el.type === 'range') return;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.hasAttribute('data-num')) { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) return; if (el.min !== '' && v < +el.min) return; if (el.max !== '' && v > +el.max) return; }
      saveCover({ [k]: v });
      if (el.dataset.show) { const b = el.closest('label').querySelector('b'); b.textContent = Math.round(v * 100) + ' %'; }
      if (k === 'isbn') { const r = CV.isbn(v), out = $('#cvIsbn'); out.className = r.ok ? 'ok' : r.leer ? '' : 'bad'; out.textContent = r.ok ? 'Gültig. Strichcode wird erzeugt.' : (r.error || ''); }
      if (k === 'vorlage' || k === 'schrift') renderCoverPanel();
    };
    $('#cvPal').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const p = CV.PALETTEN[+b.dataset.p]; saveCover({ f1: p.f1, f2: p.f2, tx: p.tx }); renderCoverPanel(); };
    $('#cvImg').onclick = () => { $('#coverFile').value = ''; $('#coverFile').click(); };
    const del = $('#cvImgDel'); if (del) del.onclick = async () => {
      const old = coverCfg().bild;
      await saveCover({ bild: null }, true); cv.img = null; renderCoverPanel(); drawCover();
      toast('Bild entfernt.', 'Rückgängig', async () => { await saveCover({ bild: old }, true); renderCoverPanel(); drawCover(); });
      // Die Bilddatei bleibt gespeichert, damit «Rückgängig» funktioniert; sie wird beim nächsten Bildwechsel aufgeräumt.
    };
    $('#cvSpine').onclick = async () => {
      const info = $('#cvSpineInfo'); info.textContent = 'Seitenzahl wird aus dem Buchsatz ermittelt …';
      try {
        let pages = sz.layout && sz.layout.pages.length;
        if (!pages) { const s = satzSettings(), fonts = await satzFonts(s.schrift); pages = SATZ.layoutBook(await collectBook(), s, fonts.env).pages.length; }
        const est = CV.schaetzeRuecken(pages);
        const ok = await dialog({ title: 'Rückenbreite schätzen', text: 'Der Buchsatz ergibt ' + pages + ' Seiten. Bei üblichem 80-g-Werkdruckpapier (Volumen 1,0) und Klebebindung sind das etwa ' + String(est).replace('.', ',') + ' mm. Papier mit mehr Volumen ergibt einen breiteren Rücken. Die verbindliche Breite nennt dir die Druckerei.', okText: 'Schätzung übernehmen' });
        if (ok !== false) { await saveCover({ ruecken: est }, true); renderCoverPanel(); drawCover(); }
        else renderCoverPanel();
      } catch (e) { info.textContent = 'Schätzung nicht möglich: ' + e.message; }
    };
    if (c.bild && !img) coverImage(c).then(x => { if (x && !$('#cover').classList.contains('hidden')) renderCoverPanel(); });
  }
  $('#coverFile').onchange = async () => {
    const f = $('#coverFile').files[0]; if (!f) return;
    if (!/^image\/(jpeg|png)$/.test(f.type)) { toast('Bitte ein JPEG- oder PNG-Bild wählen.'); return; }
    $('#coverState').textContent = 'Bild wird übernommen …';
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
      const cvs = document.createElement('canvas'); cvs.width = Math.round(bmp.width * k); cvs.height = Math.round(bmp.height * k);
      const g = cvs.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, cvs.width, cvs.height); g.drawImage(bmp, 0, 0, cvs.width, cvs.height);
      const url = cvs.toDataURL('image/jpeg', 0.9);
      const a = await st.store.saveAsset(st.pid, url, { name: f.name, mime: 'image/jpeg', w: cvs.width, h: cvs.height });
      const prev = coverCfg().bild;
      await saveCover({ bild: a.id, bildX: 0.5, bildY: 0.5, bildZoom: 1, vorlage: coverCfg().vorlage === 'klassisch' ? 'bild' : coverCfg().vorlage }, true);
      // Ältere, nicht mehr verwendete Bilder dieses Buches aufräumen
      for (const x of await st.store.listAssets(st.pid)) if (x.id !== a.id && x.id !== prev) await st.store.deleteAsset(x.id).catch(() => {});
      if (prev && prev !== a.id) await st.store.deleteAsset(prev).catch(() => {});
      cv.img = null; renderCoverPanel(); await drawCover();
      toast(k < 1 ? 'Bild übernommen und auf ' + cvs.width + ' × ' + cvs.height + ' Pixel verkleinert.' : 'Bild übernommen.');
    } catch (e) { $('#coverState').textContent = ''; toast('Dieses Bild konnte nicht gelesen werden.'); }
  };
  async function coverJpeg() {
    const cfg = coverCfg(), env = await coverEnv(cfg), img = await coverImage(cfg), fmt = coverFmt();
    const scene = CV.buildScene(cfg, fmt, env, img, 'ebook');
    const canvas = CV.toCanvas(scene, document.createElement('canvas'), 1600 / fmt.w, img && img.el, coverFont(cfg));
    return new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.92));
  }
  async function exportCoverJpg() {
    const btn = $('#coverJpg'); btn.disabled = true;
    try {
      const blob = await coverJpeg(); if (!blob) throw new Error('leer');
      const r = await saveFile(fileBase() + ' – E-Book-Umschlag.jpg', blob);
      if (r === 'failed') dialog({ title: 'Bild erstellt, aber nicht gespeichert', text: 'Diese Ansicht kann keine Dateien speichern. Öffne Wortwerk in der Claude-App oder im Browser.', cancelText: null });
    } catch (e) { toast('Das Bild konnte nicht erstellt werden.'); }
    finally { btn.disabled = false; }
  }
  async function exportCoverPdf() {
    const cfg = coverCfg(), btn = $('#coverPdf');
    btn.disabled = true;
    try {
      const env = await coverEnv(cfg), img = await coverImage(cfg), fmt = coverFmt();
      const scene = CV.buildScene(cfg, fmt, env, img, 'druck');
      const bad = scene.report.filter(r => r[0] === 'bad');
      if (bad.length && await dialog({ title: 'Noch offene Punkte', text: bad.map(r => r[1]).join(' '), okText: 'Trotzdem erstellen' }) === false) return;
      const libs = await satzLibs(), main = await satzFonts(cfg.schrift), sans = await satzFonts('instrument');
      const cp = o => ({ r: o.r.slice(0), i: o.i.slice(0), b: o.b.slice(0), bi: o.bi.slice(0) });
      let image = null;
      if (img) { const b64 = img.url.slice(img.url.indexOf(',') + 1), bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); image = { bytes: u, type: 'image/jpeg' }; }
      const bytes = await CV.renderPdf(scene, libs, { main: cp(main.bytes), sans: { r: sans.bytes.r.slice(0) } }, image, { title: st.meta.title, author: st.meta.author, schnittmarken: cfg.schnittmarken });
      const name = fileBase() + ' – Umschlag ' + Math.round(fmt.w) + 'x' + Math.round(fmt.h) + (cfg.ruecken ? ' Ruecken ' + String(cfg.ruecken).replace('.', ',') + ' mm' : '') + '.pdf';
      cv.lastPdf = bytes;
      const r = await saveFile(name, new Blob([bytes], { type: 'application/pdf' }));
      if (r === 'failed') dialog({ title: 'PDF erstellt, aber nicht gespeichert', text: 'Das PDF (' + Math.round(bytes.length / 1024) + ' KB) wurde erzeugt, aber diese Ansicht kann keine Dateien speichern.', cancelText: null });
    } catch (e) { toast('Das Umschlag-PDF konnte nicht erstellt werden.'); console.warn('Umschlag-Fehler', e && e.name); }
    finally { btn.disabled = false; }
  }
  $('#coverBtn').onclick = openCover;
  $('#coverBack').onclick = closeCover;
  $('#coverPdf').onclick = exportCoverPdf;
  $('#coverJpg').onclick = exportCoverJpg;
  $('#coverGuides').onchange = drawCover;
  $('#coverView').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; cv.view = b.dataset.v; $$('#coverView [data-v]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawCover(); };

  /* ---------- Befehlspalette ---------- */
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const K = s => mac ? s : s.replace(/⌘/g, 'Strg+').replace(/⇧/g, 'Umschalt+').replace(/⌥/g, 'Alt+');
  const actions = () => [
    ['Gedanke festhalten', '⌘⇧G', quickThought],
    ['Fokusmodus', '⌘⇧F', () => setFocus(!st.focus)],
    ['Diktat starten oder beenden', '⌘⇧D', toggleDictation],
    ['Ab hier vorlesen', '⌘⇧R', () => startReading(true)],
    ['Ganzes Kapitel vorlesen', '', () => startReading(false)],
    ['Suchen und Ersetzen', '⌘F', openFind],
    ['Absatz oder Auswahl prüfen (KI)', '⌘⇧P', () => runCheck('auswahl')],
    ['Ganzes Kapitel prüfen (KI)', '', () => runCheck('kapitel')],
    ['Änderungen und Vorschläge', '', () => openAside('pruefen')],
    ['Lektorat (sieben Rollen)', '⌘⇧K', () => openAside('lektorat')],
    ['Buchgedächtnis', '⌘⇧M', () => openAside('gedaechtnis')],
    ['Chronologie', '', () => { gm.view = 'chronik'; openAside('gedaechtnis'); }],
    ['Dieses Kapitel ins Buchgedächtnis aufnehmen (KI)', '', () => analyseChapters([st.cid])],
    ['Schweizer Typografie anwenden', '', applyTypography],
    ['Neues Kapitel', '⌘⇧N', () => addChapter()],
    ['Kapitel umbenennen', '', () => st.cid && renameChapter(st.cid)],
    ['Kapitel in den Papierkorb', '', () => st.cid && trashChapter(st.cid)],
    ['Version jetzt sichern', '⌘S', async () => { await flush(); await st.store.snapshot(st.cid, 'manuell', 'Von Hand gesichert'); toast('Version gesichert.'); }],
    ['Versionen anzeigen', '', () => openAside('versionen')],
    ['Gedankenablage', '', () => openAside('gedanken')],
    ['Kapitelnotizen', '', () => openAside('notizen')],
    ['Buchsatz und PDF', '⌘⇧B', openSatz],
    ['Umschlag gestalten', '⌘⇧U', openCover],
    ['Buchprüfung (ganzes Buch)', '', () => openAside('buchpruefung')],
    ['Als E-Book exportieren (EPUB)', '', () => exportBook('epub')],
    ['Als Word-Datei exportieren (DOCX)', '', () => exportBook('docx')],
    ['Projektdatei exportieren (.wortwerk.json)', '', () => exportAs('wortwerk')],
    ['Als Markdown exportieren', '', () => exportAs('md')],
    ['Integrität prüfen', '', () => openAside('sicherheit')],
    ['Ansicht und Schrift', '', () => openAside('ansicht')],
    ['Buchangaben bearbeiten', '', () => editBookMeta(st.pid)],
    ['Kapitelleiste ein/aus', '⌘⇧L', toggleSide],
    ['Zwischentitel', '⌥⌘2', commands.h2], ['Unterer Zwischentitel', '⌥⌘3', commands.h3], ['Zitat', '', commands.quote], ['Szenentrenner', '⌘⇧Enter', commands.scene],
    ['Tastenkürzel anzeigen', '⌘/', showShortcuts],
    ['Kommentar zur Auswahl', '⌥⌘A', () => addComment()],
    [pagesOn() ? 'Endlosansicht (ohne Seiten)' : 'Seitenansicht (mit Seitenwechseln)', '', () => setPages(!pagesOn())],
    ['Seitenübersicht und Gehe zu Seite', '⌥⌘J', pageOverview, !pagesOn()],
    ['Nächste Seite', '⌥⌘↓', () => stepPage(1), !pagesOn()], ['Vorherige Seite', '⌥⌘↑', () => stepPage(-1), !pagesOn()],
    ['Jetzt auf dem Mac sichern', '', () => macBackup(true), !(st.mac && st.mac.d.fs)],
    ['Zur Bibliothek', '', showLibrary]
  ].concat(st.meta ? st.meta.order.map((id, i) => ['Kapitel ' + (i + 1) + ': ' + ((st.chapters.get(id) || {}).title || ''), '', () => openChapter(id)]) : []);

  function palette() {
    if (!st.pid) return;
    layer.querySelector('.veil')?.remove();
    const range = st.savedRange;
    const v = document.createElement('div'); v.className = 'veil';
    v.innerHTML = '<div class="dlg palette" role="dialog" aria-label="Befehle"><input placeholder="Befehl oder Kapitel …" aria-label="Befehl suchen"><ul role="listbox"></ul></div>';
    layer.append(v);
    const inp = v.querySelector('input'), ul = v.querySelector('ul');
    let list = [], sel = 0;
    const draw = () => {
      const q = inp.value.toLowerCase().trim();
      list = actions().filter(a => !a[3]).filter(a => !q || q.split(/\s+/).every(w => a[0].toLowerCase().includes(w))).slice(0, 40);
      sel = Math.min(sel, Math.max(0, list.length - 1));
      ul.innerHTML = list.map((a, i) => `<li role="option" class="${i === sel ? 'sel' : ''}" data-i="${i}"><span>${esc(a[0])}</span><kbd>${esc(a[1] ? K(a[1]) : '')}</kbd></li>`).join('') || '<li>Nichts gefunden</li>';
      ul.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    };
    const close = () => { v.remove(); if (range && st.cid) { editor.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(range); } };
    const run = i => { const a = list[i]; v.remove(); if (range && st.cid) { editor.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(range); } if (a) a[2](); };
    inp.oninput = () => { sel = 0; draw(); };
    inp.onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(list.length - 1, sel + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
      if (e.key === 'Enter') { e.preventDefault(); run(sel); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    ul.onclick = e => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); };
    v.onmousedown = e => { if (e.target === v) close(); };
    draw(); inp.focus();
  }
  $('#palBtn').onclick = palette;

  function toggleSide() {
    if (innerWidth <= 700) { $('#studio').classList.toggle('mobside'); return; }
    prefs.side = !prefs.side; savePrefs(); $('#studio').classList.toggle('noside', !prefs.side);
  }
  $('#toggleSide').onclick = toggleSide;
  $('#toLib').onclick = showLibrary;

  /* ---------- Seitenansicht: Seitenwechsel schon beim Schreiben ----------
     Die Seiten entstehen ohne Eingriff in den Text: Am Seitenende bekommt ein Absatz ein schwebendes,
     unsichtbares Band (float + shape-outside), über das die nächste Zeile auf die neue Seite springt.
     Geändert werden nur Attribute, nie Textknoten; Cursor, Auswahl und Rückgängig bleiben intakt.
     Beim Sichern werden diese Attribute entfernt (serialize). */
  const pv = { geo: null, pages: 1, firsts: [], timer: 0, cur: 1, lastMs: 0 };
  const PB_CLS = ['pb', 'pbt'];
  const pagesOn = () => prefs.pages !== false && !!st.cid;

  function pageGeo() {
    const s = satzSettings(), f = SATZ.FORMATE[s.format] || SATZ.FORMATE['125x205'];
    const desk = $('#desk'), avail = Math.max(320, desk.clientWidth - 40);
    const sizeMM = s.size * 25.4 / 72;
    let fs = prefs.fs, k = fs / sizeMM;
    if (f.w * k > avail) { k = avail / f.w; fs = k * sizeMM; }
    const nLines = Math.max(8, Math.floor((f.h * SATZ.MM - s.unten * SATZ.MM - (s.oben * SATZ.MM + s.size)) / s.lead) + 1);
    const lh = fs * s.lead / s.size;
    return { fs, k, lh, nLines, pageW: f.w * k, pageH: f.h * k, side: (s.innen + s.aussen) / 2 * k, top: s.oben * k, bottom: f.h * k - s.oben * k - nLines * lh,
      textH: nLines * lh, gap: 26, justify: !!s.blocksatz, format: f.name };
  }

  function clearBands(root) {
    root.querySelectorAll('.pb,.pbt').forEach(el => {
      el.classList.remove(...PB_CLS);
      el.style.removeProperty('--pbh'); el.style.removeProperty('--pbs'); el.style.removeProperty('--pbt');
      if (!el.getAttribute('style')) el.removeAttribute('style');
      if (!el.className) el.removeAttribute('class');
    });
  }
  /* Gereinigtes HTML eines Blocks (für Vergleiche, unabhängig von Seitenbändern und Markierungen) */
  function cleanOuter(el) {
    const c = el.cloneNode(true); const w = document.createElement('div'); w.append(c);
    w.querySelectorAll('[style]').forEach(n => n.removeAttribute('style'));
    w.querySelectorAll('.cur,.pb,.pbt').forEach(n => { n.classList.remove('cur', ...PB_CLS); if (!n.className) n.removeAttribute('class'); });
    return w.innerHTML;
  }

  function schedulePaginate(ms) {
    clearTimeout(pv.timer);
    pv.timer = setTimeout(paginate, ms == null ? 180 : ms);
  }

  function paginate() {
    clearTimeout(pv.timer);
    const studio = $('#studio'), sheet = $('#sheet');
    if (!pagesOn()) {
      studio.classList.remove('pages'); clearBands(editor); sheet.style.removeProperty('min-height');
      $('#pgs').innerHTML = ''; $('#pageNav').classList.add('hidden'); pv.pages = 1; positionComments(); return;
    }
    const t0 = performance.now();
    const g = pv.geo = pageGeo();
    studio.classList.add('pages');
    studio.classList.toggle('pjust', g.justify);
    const sv = sheet.style;
    sv.setProperty('--pw', g.pageW + 'px'); sv.setProperty('--pside', g.side + 'px'); sv.setProperty('--ptop', g.top + 'px');
    sv.setProperty('--pfs', g.fs + 'px'); sv.setProperty('--plh', g.lh + 'px'); sv.setProperty('--pbot', g.bottom + 'px');
    clearBands(editor);
    const P = g.pageH + g.gap;
    const textTop = k => k * P + g.top, textBot = k => k * P + g.top + g.textH;
    const pageOf = y => Math.max(0, Math.floor((y - g.top + 0.5) / P));
    const E = editor.offsetTop;
    const kids = [...editor.children];
    // Lesephase: alles in einem Zug messen
    const ms = kids.map(el => {
      const cs = getComputedStyle(el);
      const padT = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), padB = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
      return { el, top: el.offsetTop, h: el.offsetHeight, padT, padB, lh: parseFloat(cs.lineHeight) || g.lh, mb: parseFloat(cs.marginBottom) || 0, mt: parseFloat(cs.marginTop) || 0 };
    });
    // Rechenphase
    let S = 0;
    const writes = [], firsts = [{ i: 0, line: 0 }];
    const notePage = (k, i, line) => { while (firsts.length <= k) firsts.push({ i, line }); };
    ms.forEach((m, i) => {
      const el = m.el, tag = el.tagName;
      if (tag === 'HR') {
        const y0 = E + m.top + S, k = pageOf(y0);
        if (y0 + m.h > textBot(k) + 0.5 && y0 > textTop(k) + 0.5) { const push = textTop(k + 1) - y0; writes.push([el, 'pbt', push]); S += push; notePage(k + 1, i, 0); }
        return;
      }
      const n = Math.max(1, Math.round((m.h - m.padT - m.padB) / m.lh));
      const S0 = S, bands = [];
      const base = E + m.top + m.padT;
      if (tag === 'H2' || tag === 'H3') {
        const y = base + S, k = pageOf(y), nx = ms[i + 1];
        const need = n * m.lh + m.mb + (nx ? (nx.mt > m.mb ? nx.mt - m.mb : 0) + nx.padT + 2 * nx.lh : 0);
        if (y + need > textBot(k) + 0.5 && y > textTop(k) + 0.5) { const push = textTop(k + 1) - y; bands.push([1, push - 1]); S += push; notePage(k + 1, i, 0); }
      }
      for (let j = 0; j < n; j++) {
        const y = base + j * m.lh + S, k = pageOf(y);
        if (y + m.lh > textBot(k) + 0.5) {
          const push = textTop(k + 1) - y;
          if (push > 0.5) { bands.push([j * m.lh + (S - S0) + 1, push - 1]); S += push; }
          notePage(k + 1, i, j);
        } else if (j === 0 || k >= firsts.length) notePage(k, i, j);
      }
      if (bands.length) writes.push([el, 'pb', bands]);
    });
    // Schreibphase
    for (const [el, kind, v] of writes) {
      el.classList.add(kind);
      if (kind === 'pbt') { el.style.setProperty('--pbt', v.toFixed(2) + 'px'); continue; }
      const pts = [];
      v.forEach(([a, h]) => { pts.push('0 ' + a.toFixed(2) + 'px', '100% ' + a.toFixed(2) + 'px', '100% ' + (a + h).toFixed(2) + 'px', '0 ' + (a + h).toFixed(2) + 'px'); });
      const last = v[v.length - 1];
      el.style.setProperty('--pbh', (last[0] + last[1]).toFixed(2) + 'px');
      el.style.setProperty('--pbs', 'polygon(' + pts.join(', ') + ')');
    }
    const end = E + editor.offsetHeight;
    const N = Math.max(1, pageOf(end - 1) + 1, firsts.length);
    pv.pages = N; pv.firsts = firsts.slice(0, N);
    sheet.style.minHeight = (N * P - g.gap) + 'px';
    const pgs = $('#pgs');
    while (pgs.children.length > N) pgs.lastChild.remove();
    while (pgs.children.length < N) { const d = document.createElement('div'); d.className = 'pg'; d.innerHTML = '<span class="pn"></span>'; pgs.append(d); }
    [...pgs.children].forEach((d, k) => { d.style.top = (k * P) + 'px'; d.style.height = g.pageH + 'px'; d.firstChild.textContent = k + 1; });
    $('#pageNav').classList.remove('hidden');
    pv.lastMs = performance.now() - t0;
    $('#pageNav').dataset.pages = N; $('#pageNav').dataset.ms = Math.round(pv.lastMs);
    updatePageNav();
    positionComments();
  }

  function sheetY() { const sheet = $('#sheet'); return sheet.offsetTop; }
  function currentPage() {
    if (!pv.geo) return 1;
    const desk = $('#desk'), P = pv.geo.pageH + pv.geo.gap;
    const y = desk.scrollTop + desk.clientHeight * 0.35 - sheetY();
    return Math.min(pv.pages, Math.max(1, Math.floor(y / P) + 1));
  }
  function updatePageNav() {
    if (!pagesOn()) return;
    pv.cur = currentPage();
    $('#pgNum').textContent = 'Seite ' + pv.cur + ' von ' + pv.pages;
    const idx = st.meta ? st.meta.order.indexOf(st.cid) : -1;
    $('#pgPrev').disabled = pv.cur <= 1 && idx <= 0;
    $('#pgNext').disabled = pv.cur >= pv.pages && (idx < 0 || idx >= st.meta.order.length - 1);
    $('#pgPrev').title = pv.cur <= 1 ? 'Vorheriges Kapitel (letzte Seite)' : 'Vorherige Seite (⌥⌘↑)';
    $('#pgNext').title = pv.cur >= pv.pages ? 'Nächstes Kapitel' : 'Nächste Seite (⌥⌘↓)';
  }
  $('#desk').addEventListener('scroll', () => { if (pagesOn()) { cancelAnimationFrame(pv.raf); pv.raf = requestAnimationFrame(() => { updatePageNav(); }); } }, { passive: true });

  function goToPage(n, caret) {
    if (!pv.geo) return;
    n = Math.min(pv.pages, Math.max(1, n));
    const desk = $('#desk'), P = pv.geo.pageH + pv.geo.gap;
    const old = desk.style.scrollBehavior; desk.style.scrollBehavior = 'auto';
    desk.scrollTop = sheetY() + (n - 1) * P - 14;
    desk.style.scrollBehavior = old;
    if (caret !== false) {
      const f = pv.firsts[n - 1];
      const el = f && editor.children[f.i];
      if (el) {
        const sr = $('#sheet').getBoundingClientRect();
        const x = sr.left + pv.geo.side + 2, y = sr.top + (n - 1) * P + pv.geo.top + pv.geo.lh / 2;
        let r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
        if (!r || !editor.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(el); r.collapse(true); }
        editor.focus({ preventScroll: true });
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        desk.style.scrollBehavior = 'auto'; desk.scrollTop = sheetY() + (n - 1) * P - 14; desk.style.scrollBehavior = old;
      }
    }
    updatePageNav();
  }
  async function stepPage(d) {
    if (!pagesOn()) return;
    const cur = currentPage(), order = st.meta.order, idx = order.indexOf(st.cid);
    if (d < 0 && cur <= 1) { if (idx > 0) { await openChapter(order[idx - 1]); paginate(); goToPage(pv.pages); } return; }
    if (d > 0 && cur >= pv.pages) { if (idx >= 0 && idx < order.length - 1) { await openChapter(order[idx + 1]); paginate(); goToPage(1); } return; }
    goToPage(cur + d);
  }
  function pageOverview() {
    if (!pagesOn()) { toast('Die Seitenübersicht gibt es in der Seitenansicht.'); return; }
    paginate();
    const node = document.createElement('div');
    const snip = f => { const el = editor.children[f.i]; if (!el) return ''; const t = blockText(el).replace(/\s+/g, ' ').trim(); return (f.line ? '… ' : '') + (el.tagName === 'HR' ? '❦' : t.slice(0, 70)); };
    node.innerHTML = '<div class="pgjump"><label>Gehe zu Seite <input type="number" id="pgGo" min="1" max="' + pv.pages + '" value="' + currentPage() + '"></label></div>' +
      '<ol class="pglist">' + pv.firsts.map((f, k) => '<li><button data-p="' + (k + 1) + '" class="' + (k + 1 === currentPage() ? 'on' : '') + '"><b>' + (k + 1) + '</b><span>' + esc(snip(f)) + '</span></button></li>').join('') + '</ol>' +
      '<p class="hint">Die Seiten entsprechen dem Format «' + esc(pv.geo.format) + '» aus dem Buchsatz. Sie sind eine Annäherung: Den genauen Umbruch mit Silbentrennung macht der Buchsatz.</p>';
    const done = dialog({ title: 'Seiten in «' + ((st.chapters.get(st.cid) || {}).title || 'Kapitel') + '»', node, okText: 'Gehe zu Seite', cancelText: 'Schliessen' });
    let pick = 0;
    node.querySelector('.pglist').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; pick = +b.dataset.p; node.closest('.dlg').querySelector('.row .btn:not(.primary)').click(); };
    done.then(ok => { if (pick) goToPage(pick); else if (ok) goToPage(+node.querySelector('#pgGo').value || 1); });
    setTimeout(() => node.querySelector('.pglist .on')?.scrollIntoView({ block: 'center' }), 30);
  }
  function setPages(on) { prefs.pages = !!on; savePrefs(); paginate(); if (on) goToPage(currentPage(), false); if (st.asideTab === 'ansicht') renderAside(); toast(on ? 'Seitenansicht: Seitenwechsel wie im Buch.' : 'Endlosansicht: fortlaufendes Papier.'); }
  $('#pgPrev').onclick = () => stepPage(-1);
  $('#pgNext').onclick = () => stepPage(1);
  $('#pgNum').onclick = pageOverview;
  $('#pagesBtn').onclick = () => setPages(!pagesOn());
  if (typeof ResizeObserver !== 'undefined') { let lastW = 0; new ResizeObserver(es => { const w = Math.round(es[0].contentRect.width); if (w !== lastW && st.cid) { lastW = w; schedulePaginate(120); } }).observe($('#desk')); }
  else window.addEventListener('resize', () => schedulePaginate(250));
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => schedulePaginate(50));

  /* ---------- Live-Prüfung: Satzzeichen und Kommas, lokal und ohne KI ---------- */
  const LV = window.WWLive;
  const lv = { cache: new WeakMap(), issues: [], timer: 0, act: null, ignore: new Set(prefs.liveIgnore || []) };
  const liveOn = () => prefs.live !== false && hasHL && !!st.cid;
  function scheduleLive(ms) { clearTimeout(lv.timer); lv.timer = setTimeout(liveRun, ms == null ? 450 : ms); }
  function liveRun() {
    clearTimeout(lv.timer);
    if (!hasHL) return;
    if (!liveOn()) { CSS.highlights.delete('lf'); CSS.highlights.delete('lh'); lv.issues = []; return; }
    const act = currentBlock(); lv.act = act;
    const lf = [], lh = [], issues = [];
    for (const el of editor.children) {
      if (el.tagName === 'HR') continue;
      const txt = blockText(el), aktiv = el === act && document.activeElement === editor;
      let c = lv.cache.get(el);
      if (!c || c.t !== txt || c.a !== aktiv) {
        c = { t: txt, a: aktiv, f: LV.check(txt, { aktiv, kommas: prefs.liveKomma !== false, schluss: el.tagName === 'P' || el.tagName === 'BLOCKQUOTE' }) };
        lv.cache.set(el, c);
      }
      for (const f of c.f) {
        const key = C.hash(LV.ignoreKey(txt, f));
        if (lv.ignore.has(key)) continue;
        const r = textRange(el, f.start, f.end); if (!r) continue;
        issues.push({ el, f, r, key, t: txt });
        (f.art === 'fehler' ? lf : lh).push(r);
      }
    }
    lv.issues = issues;
    const a = new Highlight(...lf), b = new Highlight(...lh); a.priority = 2; b.priority = 1;
    CSS.highlights.set('lf', a); CSS.highlights.set('lh', b);
  }
  function applyLiveFix(iss) {
    if (!iss.el.isConnected || blockText(iss.el) !== iss.t) { liveRun(); toast('Die Stelle hat sich verändert. Bitte noch einmal anklicken.'); return; }
    const fx = iss.f.fix, r = textRange(iss.el, fx.start, fx.end); if (!r) return;
    editor.focus({ preventScroll: true });
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    if (fx.neu) document.execCommand('insertText', false, fx.neu); else document.execCommand('delete');
    scheduleLive(30);
  }
  function ignoreLive(iss) {
    lv.ignore.add(iss.key);
    prefs.liveIgnore = [...lv.ignore].slice(-800); savePrefs();
    liveRun();
  }

  /* ---------- Markierungen direkt im Text: KI-Vorschläge, Änderungen, Kommentare ---------- */
  const km = { list: [], ranges: [], timer: 0 };
  function chapterItems() {
    const a = rv.cid === st.cid ? rv.items.map(it => Object.assign(it, { src: 'pruefen' })) : [];
    const b = lk.cid === st.cid ? lk.items.map(it => Object.assign(it, { src: 'lektorat' })) : [];
    return a.concat(b).filter(it => it.blk && it.status !== 'veraltet');
  }
  function markInline() {
    if (!hasHL) return;
    const open = [], done = [], note = [];
    km.inline = [];
    if (st.cid) for (const it of chapterItems()) {
      if (it.status === 'offen' || it.status === 'übernommen') {
        if (it.quiet) continue;
        const r = itemRange(it); if (!r || r.collapsed) continue;
        km.inline.push({ it, r });
        (it.status === 'übernommen' ? done : it.neu ? open : note).push(r);
      }
    }
    const set = (n, list, p) => { const h = new Highlight(...list); h.priority = p; CSS.highlights.set(n, h); };
    set('kio', open, 4); set('kid', done, 3); set('kib', note, 3);
    markComments();
  }
  function scheduleInline() { clearTimeout(km.timer); km.timer = setTimeout(markInline, 300); }

  /* Kommentare: im Kapitelkopf gespeichert, über Zitat und Umfeld im Text verankert */
  function comments() { const c = st.chapters.get(st.cid); return (c && c.kommentare) || []; }
  async function saveComments(list) {
    const h = await st.store.updateChapter(st.cid, { kommentare: list });
    st.chapters.set(st.cid, Object.assign(st.chapters.get(st.cid) || {}, h));
    markComments();
  }
  function commentRange(k) {
    let best = null;
    for (const el of editor.children) {
      if (el.tagName === 'HR') continue;
      const t = blockText(el); let i = t.indexOf(k.quote);
      while (i >= 0) {
        let sc = 0;
        const b = t.slice(0, i), a = t.slice(i + k.quote.length);
        for (let j = 1; j <= Math.min(k.before.length, b.length) && k.before[k.before.length - j] === b[b.length - j]; j++) sc++;
        for (let j = 0; j < Math.min(k.after.length, a.length) && k.after[j] === a[j]; j++) sc++;
        if (!best || sc > best.sc) best = { el, i, sc };
        i = t.indexOf(k.quote, i + 1);
      }
    }
    return best ? textRange(best.el, best.i, best.i + k.quote.length) : null;
  }
  function markComments() {
    km.ranges = comments().map(k => ({ k, r: commentRange(k) }));
    if (hasHL) { const h = new Highlight(...km.ranges.filter(x => x.r).map(x => x.r)); h.priority = 0; CSS.highlights.set('kom', h); }
    positionComments();
  }
  function positionComments() {
    const col = $('#komCol'); if (!col) return;
    const list = st.cid ? km.ranges : [];
    col.classList.toggle('hidden', !list.length);
    if (!list.length) { col.innerHTML = ''; return; }
    const sheet = $('#sheet'), sr = sheet.getBoundingClientRect(), desk = $('#desk');
    const room = desk.getBoundingClientRect().right - sr.right - 24;
    col.classList.toggle('pins', room < 250);
    const ordered = list.map(x => ({ x, y: x.r ? x.r.getBoundingClientRect().top - sr.top : -1 })).sort((a, b) => a.y - b.y);
    col.innerHTML = ordered.map(({ x }, n) => {
      const k = x.k, who = k.quelle === 'lektorat' ? 'Lektorat' + (k.rolle ? ' · ' + (LEK.rolle(k.rolle) || {}).name : '') : 'Notiz';
      return `<div class="kom ${x.r ? '' : 'lost'}" data-id="${esc(k.id)}" tabindex="0" role="note" aria-label="Kommentar ${n + 1}">
        <span class="pin">${n + 1}</span>
        <div class="kbody"><div class="kmeta">${esc(who)} · ${esc(new Date(k.ts || Date.now()).toLocaleDateString('de-CH'))}${x.r ? '' : ' · <b>Stelle nicht mehr gefunden</b>'}</div>
        <div class="kq">«${esc(k.quote.length > 60 ? k.quote.slice(0, 57) + '…' : k.quote)}»</div>
        <div class="kt">${esc(k.text).replace(/\n/g, '<br>')}</div>
        <div class="kact"><button class="link" data-a="edit">Bearbeiten</button><button class="link" data-a="del">Erledigt</button></div></div></div>`;
    }).join('');
    // ohne Überlappung untereinander stapeln
    let minY = 0;
    [...col.children].forEach((c, n) => {
      const y = Math.max(ordered[n].y < 0 ? 0 : ordered[n].y, minY);
      c.style.top = y + 'px'; minY = y + c.offsetHeight + 8;
    });
  }
  $('#komCol').addEventListener('click', e => {
    const card = e.target.closest('.kom'); if (!card) return;
    const x = km.ranges.find(z => z.k.id === card.dataset.id); if (!x) return;
    const a = e.target.dataset.a;
    if (a === 'del') { removeComment(x.k); return; }
    if (a === 'edit') { editComment(x.k, x.r); return; }
    if (x.r) { flashRange(x.r); if ($('#komCol').classList.contains('pins')) openPop(x.r.getBoundingClientRect(), commentPopHtml(x.k), commentPopWire(x.k, x.r)); }
  });
  function flashRange(r) {
    const top = r.getBoundingClientRect().top - $('#desk').getBoundingClientRect().top;
    if (top < 40 || top > $('#desk').clientHeight - 60) $('#desk').scrollTop += top - $('#desk').clientHeight / 3;
    if (hasHL) { CSS.highlights.set('komon', new Highlight(r)); setTimeout(() => CSS.highlights.delete('komon'), 1400); }
  }
  function selectionAnchor() {
    const sel = getSelection(); if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
    let r = sel.getRangeAt(0);
    let el = r.startContainer; while (el && el.parentNode !== editor) el = el.parentNode;
    if (!el || el.nodeType !== 1 || el.tagName === 'HR') return null;
    const pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset);
    const t = blockText(el); let s = pre.toString().length, e;
    if (r.collapsed) {
      // Wort am Cursor
      const re = /[\p{L}\p{N}’'-]+/gu; let m; s = Math.min(s, t.length); e = s;
      while ((m = re.exec(t))) { if (m.index <= s && m.index + m[0].length >= s) { s = m.index; e = m.index + m[0].length; break; } }
      if (s === e) return null;
    } else {
      e = el.contains(r.endContainer) ? (() => { const p2 = document.createRange(); p2.selectNodeContents(el); p2.setEnd(r.endContainer, r.endOffset); return p2.toString().length; })() : t.length;
    }
    const quote = t.slice(s, e); if (!quote.trim()) return null;
    return { quote, before: t.slice(Math.max(0, s - 40), s), after: t.slice(e, e + 40), range: textRange(el, s, e) };
  }
  async function addComment(preset) {
    if (!st.cid) return;
    const a = preset || selectionAnchor();
    if (!a) { toast('Markiere zuerst die Textstelle, die du kommentieren willst.'); return; }
    if (hasHL && a.range) CSS.highlights.set('komon', new Highlight(a.range));
    const node = document.createElement('div');
    node.innerHTML = '<p class="hint">Zu «' + esc(a.quote.length > 80 ? a.quote.slice(0, 77) + '…' : a.quote) + '». Der Kommentar steht am Rand und verändert deinen Text nicht.</p><textarea id="komText" rows="4" aria-label="Kommentar"></textarea>';
    const p = dialog({ title: 'Kommentar', node, okText: 'Kommentieren', cancelText: 'Abbrechen' });
    setTimeout(() => node.querySelector('textarea').focus(), 30);
    node.querySelector('textarea').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); node.closest('.veil')?.querySelector('.btn.primary')?.click(); } });
    const ok = await p; const text = (node.querySelector('textarea').value || '').trim();
    if (hasHL) CSS.highlights.delete('komon');
    if (!ok || !text) return;
    const k = { id: C.uid('k'), quote: a.quote, before: a.before, after: a.after, text, ts: Date.now(), quelle: (preset && preset.quelle) || 'autor', rolle: preset && preset.rolle };
    await saveComments(comments().concat([k]));
    toast('Kommentar gesetzt.');
  }
  async function editComment(k) {
    const node = document.createElement('div');
    node.innerHTML = '<textarea rows="5" aria-label="Kommentar"></textarea>';
    node.querySelector('textarea').value = k.text;
    const p = dialog({ title: 'Kommentar bearbeiten', node, okText: 'Sichern', cancelText: 'Abbrechen' });
    setTimeout(() => node.querySelector('textarea').focus(), 30);
    if (!(await p)) return;
    const text = node.querySelector('textarea').value.trim();
    if (!text) { removeComment(k); return; }
    await saveComments(comments().map(x => x.id === k.id ? Object.assign({}, x, { text, ts: Date.now() }) : x));
  }
  async function removeComment(k) {
    const before = comments();
    await saveComments(before.filter(x => x.id !== k.id));
    closePop();
    toast('Kommentar erledigt.', 'Rückgängig', () => saveComments(before));
  }
  function commentFromItem(it) {
    const r = itemRange(it);
    if (!r) { toast('Diese Stelle wurde inzwischen verändert.'); return; }
    let el = r.startContainer; while (el && el.parentNode !== editor) el = el.parentNode;
    const t = blockText(el), pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset);
    const s = pre.toString().length, quote = r.toString();
    const k = { id: C.uid('k'), quote, before: t.slice(Math.max(0, s - 40), s), after: t.slice(s + quote.length, s + quote.length + 40),
      text: it.grund + (it.neu ? '\nVorschlag: «' + it.neu + '»' : ''), ts: Date.now(), quelle: 'lektorat', rolle: it.rolle };
    saveComments(comments().concat([k])).then(() => { it.status = 'erledigt'; renderAside(); markInline(); toast('Als Kommentar an den Rand gesetzt.'); });
  }

  /* ---------- Kleines Fenster an der Textstelle ---------- */
  const popEl = $('#inpop');
  function openPop(rect, html, wire) {
    popEl.innerHTML = html; popEl.classList.remove('hidden');
    const w = Math.min(340, innerWidth - 16);
    popEl.style.width = w + 'px';
    let x = Math.min(Math.max(8, rect.left), innerWidth - w - 8), y = rect.bottom + 8;
    popEl.style.left = x + 'px'; popEl.style.top = y + 'px';
    const h = popEl.offsetHeight; if (y + h > innerHeight - 8) popEl.style.top = Math.max(8, rect.top - h - 8) + 'px';
    if (wire) wire(popEl);
  }
  function closePop() { popEl.classList.add('hidden'); popEl.innerHTML = ''; }
  const diffHtmlInline = it => KI.diffWords(it.alt, it.neu).map(d => d.t === 'gleich' ? esc(d.s) : '<' + (d.t === 'weg' ? 'del' : 'ins') + '>' + esc(d.s).replace(/\n\n/g, '¶ ') + '</' + (d.t === 'weg' ? 'del' : 'ins') + '>').join('');
  function commentPopHtml(k) { return '<div class="pk">' + esc(k.quelle === 'lektorat' ? 'Lektorat' : 'Kommentar') + '</div><p>' + esc(k.text).replace(/\n/g, '<br>') + '</p><div class="row"><button class="btn" data-a="edit">Bearbeiten</button><button class="btn" data-a="del">Erledigt</button></div>'; }
  function commentPopWire(k) { return p => { p.onclick = e => { const a = e.target.dataset.a; if (a === 'del') removeComment(k); if (a === 'edit') { closePop(); editComment(k); } }; }; }

  function hitAt(list, x, y, pad) {
    for (const o of list) { if (!o.r) continue; for (const c of o.r.getClientRects()) if (x >= c.left - 1 && x <= c.right + 1 && y >= c.top - 2 && y <= c.bottom + (pad || 4)) return o; }
    return null;
  }
  editor.addEventListener('click', e => {
    if (e.detail > 1) return;
    const sel = getSelection(); if (sel.rangeCount && !sel.isCollapsed) return;
    const x = e.clientX, y = e.clientY;
    const ki = hitAt(km.inline || [], x, y);
    if (ki) {
      const it = ki.it, where = it.src === 'lektorat' ? 'Lektorat · ' + (LEK.rolle(it.rolle) || {}).name : 'Prüfung';
      if (it.status === 'übernommen') {
        openPop(ki.r.getBoundingClientRect(), `<div class="pk">Geändert · ${esc(where)}</div><div class="rd">${diffHtmlInline(it)}</div><div class="row"><button class="btn" data-a="undo">Rückgängig</button><button class="btn" data-a="ok">Markierung entfernen</button></div>`, p => {
          p.onclick = ev => { const a = ev.target.dataset.a; if (!a) return; closePop();
            if (a === 'undo') { if (!revertItem(it)) toast('Nicht mehr direkt möglich, weil du dort weitergeschrieben hast. Der Stand davor liegt in den Versionen.'); else markDirty(); }
            if (a === 'ok') it.quiet = true;
            renderAside(); markInline(); };
        });
      } else {
        openPop(ki.r.getBoundingClientRect(), `<div class="pk">${it.neu ? 'Vorschlag' : 'Befund'} · ${esc(where)}</div>${it.neu ? '<div class="rd">' + diffHtmlInline(it) + '</div>' : ''}${it.grund ? '<p>' + esc(it.grund) + '</p>' : ''}
          <div class="row">${it.neu ? '<button class="btn primary" data-a="ok">Annehmen</button><button class="btn" data-a="no">Ablehnen</button>' : '<button class="btn" data-a="erledigt">Erledigt</button>'}<button class="btn" data-a="kom">Als Kommentar</button></div>`, p => {
          p.onclick = async ev => { const a = ev.target.dataset.a; if (!a) return; closePop();
            if (a === 'ok') { await ensureSnapshot(); if (!applyItem(it)) toast('Diese Stelle wurde inzwischen verändert; der Vorschlag passt nicht mehr.'); markDirty(); }
            if (a === 'no') { if (it.src === 'lektorat') lk.items = lk.items.filter(i => i !== it); else rv.items = rv.items.filter(i => i !== it); }
            if (a === 'erledigt') it.status = 'erledigt';
            if (a === 'kom') { commentFromItem(it); return; }
            renderAside(); markInline(); };
        });
      }
      return;
    }
    const li = liveOn() ? hitAt(lv.issues, x, y, 6) : null;
    if (li) {
      const f = li.f;
      openPop(li.r.getBoundingClientRect(), `<div class="pk ${f.art}">${f.art === 'fehler' ? 'Satzzeichen' : f.regel === 'komma' ? 'Komma?' : 'Hinweis'}</div><p>${esc(f.text)}</p>
        <div class="row">${f.fix ? `<button class="btn primary" data-a="fix">${esc(f.fix.label)}</button>` : ''}<button class="btn" data-a="ign">Ignorieren</button></div>
        ${f.regel === 'komma' ? '<button class="link" data-a="off">Kommahinweise ausschalten</button>' : ''}`, p => {
        p.onclick = ev => { const a = ev.target.dataset.a; if (!a) return; closePop(); if (a === 'fix') applyLiveFix(li); if (a === 'ign') ignoreLive(li); if (a === 'off') { prefs.liveKomma = false; savePrefs(); lv.cache = new WeakMap(); liveRun(); toast('Kommahinweise aus. Wieder einschalten unter «Ansicht».'); } };
      });
      return;
    }
    const kc = hitAt(km.ranges, x, y);
    if (kc && kc.r) { openPop(kc.r.getBoundingClientRect(), commentPopHtml(kc.k), commentPopWire(kc.k)); return; }
    closePop();
  });
  document.addEventListener('mousedown', e => { if (!popEl.classList.contains('hidden') && !popEl.contains(e.target) && !editor.contains(e.target)) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !popEl.classList.contains('hidden')) { e.stopPropagation(); closePop(); } }, true);
  $('#komBtn').addEventListener('mousedown', e => e.preventDefault());
  $('#komBtn').onclick = () => addComment();

  /* Nach jeder Eingabe: Seiten, Prüfung und Markierungen nachführen */
  editor.addEventListener('input', () => { closePop(); schedulePaginate(); scheduleLive(); scheduleInline(); });
  document.addEventListener('selectionchange', () => {
    if (!st.cid) return;
    const b = currentBlock();
    if (b !== lv.act && liveOn()) scheduleLive(250);
  });
  editor.addEventListener('blur', () => { if (liveOn()) scheduleLive(200); });
  function afterOpen() { paginate(); liveRun(); markInline(); closePop(); }

  /* ---------- Tastatur ---------- */
  document.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (layer.querySelector('.veil')) return;
    if (!st.pid) { if (mod && k === 'n') { e.preventDefault(); $('#newBook').click(); } return; }
    if (mod && !e.shiftKey && k === 'k') { e.preventDefault(); palette(); return; }
    if (mod && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); showShortcuts(); return; }
    if (mod && e.shiftKey && k === 'g') { e.preventDefault(); quickThought(); return; }
    if (mod && e.shiftKey && k === 'f') { e.preventDefault(); setFocus(!st.focus); return; }
    if (mod && e.shiftKey && k === 'd') { e.preventDefault(); toggleDictation(); return; }
    if (mod && e.shiftKey && k === 'r') { e.preventDefault(); st.reading ? stopReading() : startReading(true); return; }
    if (mod && e.shiftKey && k === 'l') { e.preventDefault(); toggleSide(); return; }
    if (mod && e.shiftKey && k === 'p') { e.preventDefault(); runCheck('auswahl'); return; }
    if (mod && e.shiftKey && k === 'k') { e.preventDefault(); openAside('lektorat'); return; }
    if (mod && e.shiftKey && k === 'b') { e.preventDefault(); openSatz(); return; }
    if (mod && e.shiftKey && k === 'u') { e.preventDefault(); openCover(); return; }
    if (mod && e.shiftKey && k === 'm') { e.preventDefault(); openAside('gedaechtnis'); return; }
    if (mod && e.shiftKey && k === 'e') { e.preventDefault(); st.asideTab ? closeAside() : openAside('gedanken'); return; }
    if (mod && e.shiftKey && k === 'n') { e.preventDefault(); addChapter(); return; }
    if (mod && e.shiftKey && e.key === 'Enter') { e.preventDefault(); commands.scene(); return; }
    if (mod && e.altKey && (e.code === 'Digit2' || e.code === 'Digit3')) { e.preventDefault(); commands[e.code === 'Digit2' ? 'h2' : 'h3'](); return; }
    if (mod && !e.shiftKey && k === 'f') { e.preventDefault(); openFind(); return; }
    if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyA' || k === 'a')) { e.preventDefault(); addComment(); return; }
    if (mod && e.altKey && (e.code === 'KeyJ' || k === 'j')) { e.preventDefault(); pageOverview(); return; }
    if (mod && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && pagesOn()) { e.preventDefault(); stepPage(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (mod && !e.shiftKey && k === 's') { e.preventDefault(); flush().then(() => st.store.snapshot(st.cid, 'manuell', 'Von Hand gesichert')).then(() => toast('Gesichert, Version angelegt.')).catch(() => toast('Konto nicht erreichbar; der Text ist auf diesem Gerät gesichert.')); return; }
    if (e.key === 'Escape') {
      if (st.reading) { stopReading(); return; }
      if (!$('#findbar').classList.contains('hidden')) { closeFind(); return; }
      if (st.focus) { setFocus(false); return; }
      if (st.asideTab) { closeAside(); return; }
    }
  });

  /* ---------- Tastenkürzel-Übersicht ---------- */
  function showShortcuts() {
    const node = document.createElement('div');
    const rows = actions().filter(a => a[1] && !a[3]);
    rows.push(['Befehle suchen', '⌘K'], ['Tastenkürzel anzeigen', '⌘/'], ['Fett', '⌘B'], ['Kursiv', '⌘I'], ['Panel oder Modus schliessen', 'esc']);
    node.innerHTML = '<table class="keys">' + rows.map(a => '<tr><td>' + esc(a[0]) + '</td><td><kbd>' + esc(K(a[1])) + '</kbd></td></tr>').join('') + '</table>' +
      (st.mac && st.mac.shortcutOn ? '<p class="hint">Von überall auf dem Mac: <kbd>' + esc(K('⌃⌥⌘G')) + '</kbd> hält einen Gedanken fest.</p>' : '');
    dialog({ title: 'Tastenkürzel', node, cancelText: null, okText: 'Schliessen' });
  }

  /* ---------- Mac-App (nur im installierten Wortwerk-Fenster) ---------- */
  /* Keine Telemetrie: Wortwerk ruft hier nur Fenster-, Menü- und Dateifunktionen des eigenen Macs auf. */
  const BACKUP_KEEP = 30; // Tagesdateien je Buch
  const lastKey = { combo: '', ts: 0 };
  document.addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey) { lastKey.combo = (e.shiftKey ? 'S' : '') + (e.altKey ? 'A' : '') + e.key.toLowerCase(); lastKey.ts = Date.now(); } }, true);
  function drawIcon(size) {
    const s = size || 512, c = document.createElement('canvas'); c.width = c.height = s;
    const g = c.getContext('2d'), k = s / 1024;
    const r = (x, y, w, h, rad) => { g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); };
    g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 24 * k; g.shadowOffsetY = 10 * k;
    r(100 * k, 100 * k, 824 * k, 824 * k, 185 * k); g.fillStyle = '#2f4a3a'; g.fill();
    g.shadowColor = 'transparent';
    // Manuskriptblatt
    g.save(); g.translate(512 * k, 520 * k); g.rotate(-0.06);
    r(-230 * k, -300 * k, 460 * k, 600 * k, 18 * k); g.fillStyle = '#fbf8f1'; g.fill();
    g.fillStyle = '#2f4a3a'; g.font = '600 ' + Math.round(300 * k) + 'px Literata, Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillText('W', 0, 40 * k);
    g.fillStyle = '#8fa58c'; for (let i = 0; i < 4; i++) g.fillRect(-150 * k, (110 + i * 42) * k, (i === 3 ? 180 : 300) * k, 12 * k);
    g.fillStyle = '#b5603f'; g.fillRect(-150 * k, -220 * k, 70 * k, 12 * k);
    g.restore();
    return c.toDataURL('image/png');
  }
  async function setupMacApp(d) {
    st.mac = { d, shortcutOn: false };
    document.documentElement.classList.add('macapp');
    try { await document.fonts.load('600 100px Literata'); } catch (e) { }
    d.app.dock.setIcon(drawIcon(512)).catch(() => {});
    // Immer dieselben Optionen: andere Werte würden das Fenster neu aufbauen.
    d.window.setOptions({ titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 18 }, minWidth: 760, minHeight: 520, backgroundColor: '#efe9dc' }).catch(() => {});
    const go = (combo, fn) => () => { if (combo && lastKey.combo === combo && Date.now() - lastKey.ts < 500) return; fn(); }; // Kürzel nicht doppelt ausführen
    const inBook = fn => () => { if (st.pid) fn(); else toast('Öffne zuerst ein Buch.'); };
    const mode = m => () => { prefs.mode = m; savePrefs(); applyView(); if (st.asideTab === 'ansicht') renderAside(); };
    const item = (label, accel, fn, combo) => ({ label, accelerator: accel || undefined, click: go(combo, fn) });
    d.Menu.setApplicationMenu([
      { label: 'Ablage', submenu: [
        item('Neues Buch …', '', () => { if (st.pid) showLibrary().then(() => $('#newBook').click()); else $('#newBook').click(); }),
        item('Neues Kapitel', 'CmdOrCtrl+Shift+N', inBook(() => addChapter()), 'Sn'),
        { type: 'separator' },
        item('Version sichern', 'CmdOrCtrl+S', inBook(async () => { await flush(); await st.store.snapshot(st.cid, 'manuell', 'Von Hand gesichert'); toast('Version gesichert.'); }), 's'),
        item('Jetzt auf dem Mac sichern', '', inBook(() => macBackup(true))),
        { type: 'separator' },
        item('Projektdatei exportieren (.wortwerk.json)', '', inBook(() => exportAs('wortwerk'))),
        item('Als E-Book exportieren (EPUB)', '', inBook(() => exportBook('epub'))),
        item('Als Word-Datei exportieren (DOCX)', '', inBook(() => exportBook('docx'))),
        item('Importieren …', '', () => pickFile(st.pid ? 'chapter' : 'project')),
        { type: 'separator' },
        item('Zur Bibliothek', '', () => st.pid && showLibrary())
      ] },
      { role: 'editMenu' },
      { label: 'Darstellung', submenu: [
        item('Fokusmodus', 'CmdOrCtrl+Shift+F', inBook(() => setFocus(!st.focus)), 'Sf'),
        item('Kapitelleiste ein/aus', 'CmdOrCtrl+Shift+L', inBook(toggleSide), 'Sl'),
        item('Werkzeuge ein/aus', 'CmdOrCtrl+Shift+E', inBook(() => st.asideTab ? closeAside() : openAside('gedanken')), 'Se'),
        item('Befehle …', 'CmdOrCtrl+K', inBook(palette), 'k'),
        item('Seitenansicht ein/aus', '', inBook(() => setPages(!pagesOn()))),
        item('Seitenübersicht …', '', inBook(pageOverview)),
        { type: 'separator' },
        item('Hell', '', mode('hell')), item('Dunkel', '', mode('dunkel')), item('Sepia', '', mode('sepia')), item('Papier', '', mode('papier')), item('Wie das System', '', mode('auto')),
        { type: 'separator' }, { role: 'togglefullscreen' }
      ] },
      { label: 'Buch', submenu: [
        item('Suchen und Ersetzen', 'CmdOrCtrl+F', inBook(openFind), 'f'),
        item('Gedanke festhalten', 'CmdOrCtrl+Shift+G', inBook(quickThought), 'Sg'),
        item('Diktieren', 'CmdOrCtrl+Shift+D', inBook(toggleDictation), 'Sd'),
        item('Vorlesen', 'CmdOrCtrl+Shift+R', inBook(() => st.reading ? stopReading() : startReading(true)), 'Sr'),
        { type: 'separator' },
        item('Absatz prüfen (KI)', 'CmdOrCtrl+Shift+P', inBook(() => runCheck('auswahl')), 'Sp'),
        item('Lektorat', 'CmdOrCtrl+Shift+K', inBook(() => openAside('lektorat')), 'Sk'),
        item('Buchgedächtnis', 'CmdOrCtrl+Shift+M', inBook(() => openAside('gedaechtnis')), 'Sm'),
        item('Buchprüfung', '', inBook(() => openAside('buchpruefung'))),
        { type: 'separator' },
        item('Buchsatz und PDF', 'CmdOrCtrl+Shift+B', inBook(openSatz), 'Sb'),
        item('Umschlag gestalten', 'CmdOrCtrl+Shift+U', inBook(openCover), 'Su'),
        item('Buchangaben …', '', inBook(() => editBookMeta(st.pid)))
      ] },
      { role: 'windowMenu' },
      { label: 'Hilfe', submenu: [item('Tastenkürzel', 'CmdOrCtrl+/', showShortcuts, '/')] }
    ]).catch(() => {});
    // Globales Kürzel nur, wenn es früher eingeschaltet und erlaubt wurde (keine Rückfrage beim Start)
    if (prefs.globalThought && d.permissions && await d.permissions.state('shortcuts').catch(() => '') === 'granted') registerThought().catch(() => {});
  }
  const THOUGHT_KEY = 'Control+Alt+CmdOrCtrl+G';
  async function registerThought() {
    const d = st.mac.d;
    const ok = await d.globalShortcut.register(THOUGHT_KEY, async () => {
      await d.window.show().catch(() => {});
      if (!st.pid) { const id = prefs.lastBook; if (id) await openProject(id).catch(() => {}); }
      if (st.pid) quickThought(); else toast('Öffne zuerst ein Buch, dann kannst du Gedanken festhalten.');
    });
    st.mac.shortcutOn = !!ok;
    return ok;
  }

  /* Automatische Sicherung als Datei auf dem Mac: nur auf Wunsch, nur in den gewählten Ordner. */
  async function backupDir() {
    const fs = st.mac.d.fs;
    const icloud = '~/Library/Mobile Documents/com~apple~CloudDocs';
    return (await fs.exists(icloud).catch(() => false)) ? icloud + '/Wortwerk-Sicherungen' : '~/Documents/Wortwerk-Sicherungen';
  }
  async function macBackup(now) {
    if (!st.mac || !st.mac.d.fs || !st.pid) return;
    if (!now && !(prefs.backup && prefs.backup.on)) return;
    const last = (prefs.backup && prefs.backup.last && prefs.backup.last[st.pid]) || 0;
    if (!now && Date.now() - last < 30 * 60000) return;
    const d = st.mac.d;
    try {
      await flush();
      const file = await st.store.exportProject(st.pid);
      const dir = (prefs.backup && prefs.backup.dir) || await backupDir();
      const base = fileBase();
      await d.fs.mkdir(dir, { recursive: true });
      const name = dir + '/' + base + ' ' + C.dayKey(Date.now()) + '.wortwerk.json';
      const data = JSON.stringify(file, null, 1);
      await d.fs.writeFile(name + '.tmp', data, 'utf8');
      await d.fs.rename(name + '.tmp', name); // erst vollständig schreiben, dann ersetzen
      prefs.backup = Object.assign({ on: false, last: {} }, prefs.backup, { dir });
      prefs.backup.last = Object.assign({}, prefs.backup.last, { [st.pid]: Date.now() }); savePrefs();
      // Ältere Tagesdateien dieses Buches in den Papierkorb (wiederherstellbar), die neusten 30 bleiben
      const mine = (await d.fs.readdir(dir)).filter(e => e.isFile && e.name.startsWith(base + ' ') && /^\d{4}-\d{2}-\d{2}\.wortwerk\.json$/.test(e.name.slice(base.length + 1))).map(e => e.name).sort();
      for (const old of mine.slice(0, Math.max(0, mine.length - BACKUP_KEEP))) await d.shell.trashItem(dir + '/' + old).catch(() => {});
      if (now) toast('Auf dem Mac gesichert: ' + name.replace(/^~\/Library\/Mobile Documents\/com~apple~CloudDocs/, 'iCloud Drive').replace(/^~\//, ''));
      if (st.asideTab === 'sicherheit') renderAside();
    } catch (e) {
      const code = String(e && e.message || '').split(':')[0];
      if (now || code !== 'EPERM') toast(code === 'EPERM' ? 'Wortwerk darf nicht auf deine Dateien zugreifen. Erlaube es unter «Sicherung und Export».' : 'Sicherung auf dem Mac nicht möglich (' + code + '). Dein Text ist im Konto gesichert.');
    }
  }
  function macBackupPanel() {
    if (!st.mac || !st.mac.d.fs) return '';
    const b = prefs.backup || {}, last = b.last && b.last[st.pid];
    const where = b.dir ? b.dir.replace(/^~\/Library\/Mobile Documents\/com~apple~CloudDocs/, 'iCloud Drive').replace(/^~\//, '') : 'iCloud Drive (falls eingerichtet), sonst Dokumente, Ordner «Wortwerk-Sicherungen»';
    return `<h4>Automatisch auf dem Mac sichern</h4><p class="hint">Zusätzlich zum Konto legt Wortwerk alle 30 Minuten während der Arbeit und beim Schliessen eines Buches eine vollständige Projektdatei ab: eine Datei pro Tag, die neusten ${BACKUP_KEEP} bleiben, ältere kommen in den Papierkorb. Ort: ${esc(where)}.</p>
      <label class="opt"><input type="checkbox" id="mbOn" ${b.on ? 'checked' : ''}><span>Automatische Sicherung einschalten</span></label>
      <p class="hint">Dafür fragt der Mac einmal, ob Wortwerk auf deine Dateien zugreifen darf. Wortwerk schreibt nur in diesen Ordner.${last ? ' Letzte Sicherung: ' + esc(relTime(last)) + '.' : ''}</p>
      <div class="row"><button class="btn" id="mbNow">Jetzt sichern</button>${b.dir ? '<button class="btn" id="mbShow">Im Finder zeigen</button>' : ''}</div>
      <h4>Gedanken von überall</h4><label class="opt"><input type="checkbox" id="gtOn" ${prefs.globalThought ? 'checked' : ''}><span>Mit ${esc(K('⌃⌥⌘G'))} einen Gedanken festhalten, auch wenn Wortwerk im Hintergrund ist</span></label>`;
  }
  function wireMacBackupPanel() {
    if (!$('#mbOn')) return;
    const d = st.mac.d;
    $('#mbOn').onchange = async e => {
      if (e.target.checked) {
        const p = await d.permissions.request(['full-access']).catch(() => ({}));
        if (p['full-access'] !== 'granted') { e.target.checked = false; toast('Ohne Zugriff auf deine Dateien ist keine Sicherung auf dem Mac möglich.'); return; }
        prefs.backup = Object.assign({ last: {} }, prefs.backup, { on: true }); savePrefs();
        await macBackup(true);
      } else { prefs.backup = Object.assign({}, prefs.backup, { on: false }); savePrefs(); renderAside(); }
    };
    $('#mbNow').onclick = async () => {
      if (await d.permissions.state('full-access').catch(() => '') !== 'granted') { const p = await d.permissions.request(['full-access']).catch(() => ({})); if (p['full-access'] !== 'granted') { toast('Ohne Zugriff auf deine Dateien ist keine Sicherung auf dem Mac möglich.'); return; } }
      macBackup(true);
    };
    const sh = $('#mbShow'); if (sh) sh.onclick = () => d.shell.openPath(prefs.backup.dir).catch(() => toast('Ordner konnte nicht geöffnet werden.'));
    $('#gtOn').onchange = async e => {
      if (e.target.checked) {
        const ok = await registerThought().catch(() => false);
        if (!ok) { e.target.checked = false; toast('Das Kürzel ist nicht verfügbar oder wurde nicht erlaubt.'); return; }
        prefs.globalThought = true; savePrefs(); toast('Eingeschaltet: ' + K('⌃⌥⌘G') + ' hält von überall einen Gedanken fest.');
      } else { prefs.globalThought = false; savePrefs(); st.mac.shortcutOn = false; d.globalShortcut.unregister(THOUGHT_KEY).catch(() => {}); }
    };
  }

  /* ---------- Start ---------- */
  applyView();
  (async () => {
    await connect();
    lateCapabilities();
    await renderLibrary();
  })().catch(e => { $('#books').innerHTML = '<li class="empty">Wortwerk konnte nicht starten. Bitte neu laden.</li>'; console.error(e && e.message); });
}

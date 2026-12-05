/* Wortwerk – Speicherschicht.
   Primär: privater Datenspeicher des Kontos (claude db, Pfad data/users/<id>/), überlebt Browser- und App-Abstürze.
   Zusätzlich: lokales Journal (IndexedDB) für jeden Tastendruck, damit nichts zwischen zwei Speicherungen verloren geht.
   Schreibvorgänge sind atomar: Inhaltsteile zuerst, dann der Kopf, der auf sie verweist (Commit). */
(function (root) {
  'use strict';
  const C = root.WWCore || (typeof require !== 'undefined' ? require('./core.js') : null);

  /* ---------- Backends: get/set/del/query ---------- */

  function DbBackend(db, userId) {
    const col = db.collection('data/users/' + userId);
    return {
      kind: 'konto',
      // Der Konto-Speicher liefert eingefrorene Objekte: immer eine veränderbare Kopie zurückgeben
      async get(k) { const s = await col.doc(k).get(); return s.exists ? JSON.parse(JSON.stringify(s.data())) : null; },
      async set(k, v) { await col.doc(k).set(v); },
      async del(k) { await col.doc(k).delete(); },
      async query(f, v) { const s = await col.where(f, '==', v).get(); return s.docs.map(d => ({ id: d.id, data: JSON.parse(JSON.stringify(d.data())) })); }
    };
  }

  function MemoryBackend() {
    const m = new Map();
    const clone = v => JSON.parse(JSON.stringify(v));
    return {
      kind: 'speicher', _map: m, failNext: 0,
      async get(k) { this._maybeFail(); return m.has(k) ? clone(m.get(k)) : null; },
      async set(k, v) { this._maybeFail(); JSON.stringify(v).length; m.set(k, clone(v)); },
      async del(k) { this._maybeFail(); m.delete(k); },
      async query(f, v) { this._maybeFail(); return [...m.entries()].filter(([, d]) => d[f] === v).map(([id, d]) => ({ id, data: clone(d) })); },
      _maybeFail() { if (this.failNext > 0) { this.failNext--; const e = new Error('nicht erreichbar'); e.code = 'unavailable'; throw e; } }
    };
  }

  function idbOpen(name) {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('journal'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function idbReq(db, store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode), s = t.objectStore(store), r = fn(s);
      t.oncomplete = () => res(r && r.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }

  async function IdbBackend() {
    const db = await idbOpen('wortwerk');
    return {
      kind: 'browser',
      get: k => idbReq(db, 'docs', 'readonly', s => s.get(k)).then(v => v || null),
      set: (k, v) => idbReq(db, 'docs', 'readwrite', s => s.put(v, k)),
      del: k => idbReq(db, 'docs', 'readwrite', s => s.delete(k)),
      async query(f, v) {
        const out = [];
        await new Promise((res, rej) => {
          const t = db.transaction('docs'), c = t.objectStore('docs').openCursor();
          c.onsuccess = () => { const cur = c.result; if (cur) { if (cur.value && cur.value[f] === v) out.push({ id: cur.key, data: cur.value }); cur.continue(); } };
          t.oncomplete = res; t.onerror = () => rej(t.error);
        });
        return out;
      }
    };
  }

  /* Journal: unbestätigte Eingaben pro Kapitel. */
  async function IdbJournal() {
    let db = null;
    try { db = await idbOpen('wortwerk-journal'); } catch (e) { return MemoryJournal(); }
    return {
      put: (cid, rec) => idbReq(db, 'journal', 'readwrite', s => s.put(rec, cid)),
      get: cid => idbReq(db, 'journal', 'readonly', s => s.get(cid)).then(v => v || null),
      del: cid => idbReq(db, 'journal', 'readwrite', s => s.delete(cid)),
      all: () => idbReq(db, 'journal', 'readonly', s => s.getAll()).then(v => v || [])
    };
  }
  function MemoryJournal() {
    const m = new Map();
    return {
      put: async (cid, rec) => { m.set(cid, JSON.parse(JSON.stringify(rec))); },
      get: async cid => m.get(cid) || null,
      del: async cid => { m.delete(cid); },
      all: async () => [...m.values()]
    };
  }

  /* ---------- Store ---------- */

  function Store(backend, journal, opts) {
    this.b = backend;
    this.j = journal || MemoryJournal();
    this.o = Object.assign({ retries: 3, backoff: [400, 1500, 4000], sleep: ms => new Promise(r => setTimeout(r, ms)) }, opts || {});
    this.queues = new Map();
    this.known = new Map(); // cid -> zuletzt bekannte Revision
    this.onStatus = () => {};
  }

  Store.prototype._retry = async function (fn) {
    let last;
    for (let i = 0; i <= this.o.retries; i++) {
      try { return await fn(); } catch (e) {
        last = e;
        if (e && e.code && !['unavailable', 'rate_limited', 'internal'].includes(e.code)) throw e;
        if (i < this.o.retries) await this.o.sleep(this.o.backoff[Math.min(i, this.o.backoff.length - 1)]);
      }
    }
    throw last;
  };
  Store.prototype.get = function (k) { return this._retry(() => this.b.get(k)); };
  Store.prototype.set = function (k, v) { return this._retry(() => this.b.set(k, v)); };
  Store.prototype.del = function (k) { return this._retry(() => this.b.del(k)); };
  Store.prototype.query = function (f, v) { return this._retry(() => this.b.query(f, v)); };

  /* Nacheinander ausführen, pro Schlüssel (eine Schreiboperation je Dokument gleichzeitig). */
  Store.prototype._serial = function (key, fn) {
    const prev = this.queues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.queues.set(key, next);
    return next;
  };

  /* Inhalt schreiben: klein -> im Kopf; gross -> Teile mit Revisionspräfix, danach Kopf. */
  Store.prototype._writeContent = async function (prefix, html) {
    if (html.length <= C.INLINE_LIMIT) return { content: html, parts: 0, hash: C.hash(html) };
    const chunks = C.splitChunks(html);
    for (let i = 0; i < chunks.length; i++) await this.set(prefix + '_' + i, { type: 'part', of: prefix, i, data: chunks[i] });
    return { content: null, partPrefix: prefix, parts: chunks.length, hash: C.hash(html) };
  };
  Store.prototype._readContent = async function (h) {
    let html;
    if (!h.parts) html = h.content || '';
    else {
      const arr = [];
      for (let i = 0; i < h.parts; i++) {
        const p = await this.get(h.partPrefix + '_' + i);
        if (!p) return { html: null, ok: false, reason: 'Teil ' + (i + 1) + ' von ' + h.parts + ' fehlt' };
        arr.push(p.data);
      }
      html = arr.join('');
    }
    const ok = !h.hash || C.hash(html) === h.hash;
    return { html, ok, reason: ok ? null : 'Prüfsumme stimmt nicht' };
  };
  Store.prototype._dropParts = async function (h) {
    if (!h || !h.parts) return;
    for (let i = 0; i < h.parts; i++) { try { await this.del(h.partPrefix + '_' + i); } catch (e) { /* verwaiste Teile sind harmlos */ } }
  };

  /* ----- Projekte ----- */

  Store.prototype.listProjects = async function () {
    const rows = await this.query('k', 'p');
    return rows.map(r => r.data).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  };

  Store.prototype.createProject = async function (data) {
    const now = Date.now(), pid = C.uid('p');
    const meta = { type: 'project', k: 'p', id: pid, pid, schema: C.SCHEMA, title: data.title || 'Unbenanntes Buch', subtitle: data.subtitle || '',
      author: data.author || '', goal: data.goal || 0, created: now, updated: now, order: [], trashed: null };
    await this.set('p_' + pid, meta);
    const chs = data.chapters && data.chapters.length ? data.chapters : [{ title: 'Erstes Kapitel', html: '' }];
    for (const c of chs) {
      const h = await this._newChapter(pid, c.title, c.html || '', c.status, c.notes);
      if (Array.isArray(c.kommentare) && c.kommentare.length) await this.updateChapter(h.id, { kommentare: c.kommentare });
      meta.order.push(h.id);
    }
    await this.set('p_' + pid, meta);
    for (const n of (data.notes || [])) await this.addNote(pid, n.text, n);
    return meta;
  };

  Store.prototype.getProject = async function (pid) { return this.get('p_' + pid); };

  Store.prototype.updateProject = function (pid, patch) {
    return this._serial('p_' + pid, async () => {
      const m = await this.get('p_' + pid);
      if (!m) throw new Error('Projekt nicht gefunden');
      Object.assign(m, patch, { updated: Date.now() });
      await this.set('p_' + pid, m);
      return m;
    });
  };

  Store.prototype.trashProject = function (pid) { return this.updateProject(pid, { trashed: Date.now() }); };
  Store.prototype.restoreProject = function (pid) { return this.updateProject(pid, { trashed: null }); };

  Store.prototype.purgeProject = async function (pid) {
    const rows = await this.query('pid', pid);
    for (const r of rows) {
      if (r.data.parts) await this._dropParts(r.data);
      await this.del(r.id);
    }
  };

  /* ----- Kapitel ----- */

  Store.prototype._newChapter = async function (pid, title, html, status, notes) {
    const cid = C.uid('c'), now = Date.now();
    const content = await this._writeContent('cp_' + cid + '_1', html);
    const h = Object.assign({ type: 'chapter', k: 'c:' + pid, id: cid, pid, title: title || 'Neues Kapitel', status: status || 'entwurf', notes: notes || '',
      rev: 1, created: now, updated: now, words: C.countWords(C.htmlToText(html)), trashed: null }, content);
    await this.set('c_' + cid, h);
    this.known.set(cid, 1);
    return h;
  };

  Store.prototype.listChapters = async function (pid) {
    const rows = await this.query('k', 'c:' + pid);
    return rows.filter(r => r.data.type === 'chapter').map(r => { const d = Object.assign({}, r.data); delete d.content; return d; });
  };

  Store.prototype.createChapter = function (pid, title, index) {
    return this._serial('p_' + pid, async () => {
      const h = await this._newChapter(pid, title, '');
      const m = await this.get('p_' + pid);
      const at = index == null ? m.order.length : Math.max(0, Math.min(index, m.order.length));
      m.order.splice(at, 0, h.id);
      m.updated = Date.now();
      await this.set('p_' + pid, m);
      delete h.content;
      return h;
    });
  };

  Store.prototype.loadChapter = async function (cid) {
    const h = await this.get('c_' + cid);
    if (!h) throw new Error('Kapitel nicht gefunden');
    const r = await this._readContent(h);
    this.known.set(cid, h.rev);
    return { header: h, html: r.html, ok: r.ok, reason: r.reason };
  };

  /* Atomare Speicherung mit Konflikterkennung. */
  Store.prototype.saveChapter = function (cid, html, extra) {
    return this._serial('c_' + cid, async () => {
      const cur = await this.get('c_' + cid);
      if (!cur) throw new Error('Kapitel nicht gefunden');
      const known = this.known.has(cid) ? this.known.get(cid) : cur.rev;
      let conflict = null;
      if (cur.rev !== known) {
        // Ein anderes Gerät oder Fenster hat inzwischen gespeichert: dessen Stand als Version sichern, nichts überschreiben ohne Kopie.
        const theirs = await this._readContent(cur);
        if (theirs.html != null) conflict = await this._version(cur, theirs.html, 'konflikt', 'Stand eines anderen Fensters');
      }
      if (cur.hash === C.hash(html) && !extra) { this.known.set(cid, cur.rev); return { header: cur, conflict, unchanged: true }; }
      const rev = cur.rev + 1;
      const content = await this._writeContent('cp_' + cid + '_' + rev, html);
      const next = Object.assign({}, cur, extra || {}, content, { rev, updated: Date.now(), words: C.countWords(C.htmlToText(html)) });
      if (!content.parts) { delete next.partPrefix; }
      await this.set('c_' + cid, next); // Commit
      this.known.set(cid, rev);
      if (cur.parts && cur.partPrefix !== next.partPrefix) await this._dropParts(cur);
      await this._touchProject(cur.pid);
      return { header: next, conflict };
    });
  };

  Store.prototype._touchProject = async function (pid) {
    try {
      await this._serial('p_' + pid, async () => {
        const m = await this.get('p_' + pid);
        if (m) { m.updated = Date.now(); await this.set('p_' + pid, m); }
      });
    } catch (e) { /* Zeitstempel ist nicht kritisch */ }
  };

  Store.prototype.updateChapter = function (cid, patch) {
    return this._serial('c_' + cid, async () => {
      const h = await this.get('c_' + cid);
      if (!h) throw new Error('Kapitel nicht gefunden');
      const safe = {};
      ['title', 'status', 'notes', 'summary', 'summaryHash', 'summaryTs'].forEach(k => { if (k in patch) safe[k] = patch[k]; });
      if ('kommentare' in patch) safe.kommentare = C.cleanComments(patch.kommentare);
      Object.assign(h, safe);
      await this.set('c_' + cid, h);
      const d = Object.assign({}, h); delete d.content; return d;
    });
  };

  Store.prototype.reorder = function (pid, order) { return this.updateProject(pid, { order }); };

  Store.prototype.trashChapter = async function (pid, cid) {
    await this._serial('c_' + cid, async () => { const h = await this.get('c_' + cid); h.trashed = Date.now(); await this.set('c_' + cid, h); });
    const m = await this.getProject(pid);
    return this.updateProject(pid, { order: m.order.filter(x => x !== cid) });
  };

  Store.prototype.restoreChapter = async function (pid, cid) {
    await this._serial('c_' + cid, async () => { const h = await this.get('c_' + cid); h.trashed = null; await this.set('c_' + cid, h); });
    const m = await this.getProject(pid);
    return this.updateProject(pid, { order: m.order.includes(cid) ? m.order : m.order.concat(cid) });
  };

  Store.prototype.purgeChapter = async function (cid) {
    const h = await this.get('c_' + cid);
    if (!h || !h.trashed) throw new Error('Nur Kapitel im Papierkorb können endgültig gelöscht werden.');
    for (const v of await this.listVersions(cid)) await this.deleteVersion(v);
    await this._dropParts(h);
    await this.del('c_' + cid);
  };

  /* ----- Versionen ----- */

  Store.prototype._version = async function (header, html, kind, label) {
    const vid = C.uid('v'), ts = Date.now();
    const content = await this._writeContent('vp_' + vid, html);
    const v = Object.assign({ type: 'version', k: 'v:' + header.id, id: vid, pid: header.pid, cid: header.id, ts, kind, label: label || '', title: header.title,
      words: C.countWords(C.htmlToText(html)), rev: header.rev }, content);
    await this.set('v_' + vid, v);
    return v;
  };

  Store.prototype.snapshot = async function (cid, kind, label) {
    const { header, html } = await this.loadChapter(cid);
    if (html == null) throw new Error('Kapitelinhalt nicht lesbar');
    const v = await this._version(header, html, kind || 'manuell', label);
    await this.prune(cid);
    return v;
  };

  Store.prototype.listVersions = async function (cid) {
    const rows = await this.query('k', 'v:' + cid);
    return rows.filter(r => r.data.type === 'version').map(r => { const d = Object.assign({}, r.data); delete d.content; return d; }).sort((a, b) => b.ts - a.ts);
  };

  Store.prototype.loadVersion = async function (vid) {
    const v = await this.get('v_' + vid);
    if (!v) throw new Error('Version nicht gefunden');
    const r = await this._readContent(v);
    return { version: v, html: r.html, ok: r.ok };
  };

  Store.prototype.deleteVersion = async function (v) {
    const full = v.parts !== undefined ? v : await this.get('v_' + v.id);
    await this._dropParts(full);
    await this.del('v_' + v.id);
  };

  Store.prototype.restoreVersion = async function (cid, vid) {
    await this.snapshot(cid, 'vor-wiederherstellung', 'Stand vor der Wiederherstellung');
    const { html, ok } = await this.loadVersion(vid);
    if (html == null || !ok) throw new Error('Die Version ist beschädigt und wurde nicht wiederhergestellt.');
    return this.saveChapter(cid, html);
  };

  Store.prototype.prune = async function (cid, now) {
    const vs = await this.listVersions(cid);
    const drop = C.selectVersionsToPrune(vs.map(v => Object.assign({}, v, { kind: v.kind === 'auto' ? 'auto' : v.kind === 'tag' ? 'daily' : v.kind })), { now: now || Date.now() });
    for (const v of drop) await this.deleteVersion(vs.find(x => x.id === v.id));
    return drop.length;
  };

  /* Tagessicherung: einmal pro Tag und Kapitel, nur für geänderte Kapitel. */
  Store.prototype.dailyBackup = async function (pid) {
    const today = C.dayKey(Date.now());
    const m = await this.getProject(pid);
    if (!m || m.lastDaily === today) return 0;
    const chs = (await this.listChapters(pid)).filter(c => !c.trashed);
    let n = 0;
    for (const c of chs) {
      if (m.lastDaily && C.dayKey(c.updated) < m.lastDaily) continue;
      await this.snapshot(c.id, 'tag', 'Tagessicherung ' + today);
      n++;
    }
    await this.updateProject(pid, { lastDaily: today });
    return n;
  };

  /* ----- Gedankenablage ----- */

  Store.prototype.addNote = async function (pid, text, extra) {
    const id = (extra && extra.id) || C.uid('n');
    const n = { type: 'note', k: 'n:' + pid, id, pid, text: String(text).slice(0, 20000), ts: (extra && extra.ts) || Date.now(), done: !!(extra && extra.done) };
    await this.set('n_' + id, n);
    return n;
  };
  Store.prototype.listNotes = async function (pid) {
    return (await this.query('k', 'n:' + pid)).filter(r => r.data.type === 'note').map(r => r.data).sort((a, b) => b.ts - a.ts);
  };
  Store.prototype.updateNote = async function (id, patch) {
    const n = await this.get('n_' + id); if (!n) return null;
    Object.assign(n, patch); await this.set('n_' + id, n); return n;
  };
  Store.prototype.deleteNote = function (id) { return this.del('n_' + id); };

  /* ----- Buchgedächtnis ----- */

  Store.prototype.listMemory = async function (pid) {
    return (await this.query('k', 'm:' + pid)).filter(r => r.data.type === 'memory').map(r => r.data);
  };
  Store.prototype.saveMemory = async function (pid, entry) {
    const id = entry.id || C.uid('m');
    const e = Object.assign({}, entry, { type: 'memory', k: 'm:' + pid, id, pid, updated: Date.now() });
    if (!e.created) e.created = e.updated;
    await this.set('m_' + id, e);
    return e;
  };
  Store.prototype.deleteMemory = function (id) { return this.del('m_' + id); };

  /* ----- Bilder (z. B. Umschlag), als Data-URL in Teilen gespeichert ----- */

  Store.prototype.saveAsset = async function (pid, data, meta) {
    const id = (meta && meta.id) || C.uid('a');
    const prefix = 'ap_' + id + '_' + Date.now().toString(36);
    const chunks = C.splitChunks(String(data));
    for (let i = 0; i < chunks.length; i++) await this._retry(() => this.set(prefix + '_' + i, { type: 'part', of: prefix, pid, i, data: chunks[i] }));
    const old = await this.get('a_' + id);
    const h = Object.assign({}, meta || {}, { type: 'asset', k: 'a:' + pid, id, pid, partPrefix: prefix, parts: chunks.length, hash: C.hash(String(data)), size: String(data).length, updated: Date.now() });
    await this.set('a_' + id, h); // Commit
    if (old && old.partPrefix !== prefix) await this._dropParts(old);
    return h;
  };
  Store.prototype.loadAsset = async function (id) {
    const h = await this.get('a_' + id);
    if (!h) return null;
    const r = await this._readContent(h);
    return r.ok ? { meta: h, data: r.html } : null;
  };
  Store.prototype.listAssets = async function (pid) {
    return (await this.query('k', 'a:' + pid)).filter(r => r.data.type === 'asset').map(r => r.data);
  };
  Store.prototype.deleteAsset = async function (id) {
    const h = await this.get('a_' + id);
    if (h) { await this.del('a_' + id); await this._dropParts(h); }
  };

  /* ----- Journal und Wiederherstellung nach Absturz ----- */

  Store.prototype.journalWrite = function (cid, pid, html, baseRev) {
    return this.j.put(cid, { cid, pid, html, baseRev, ts: Date.now(), hash: C.hash(html) });
  };
  Store.prototype.journalClear = async function (cid, savedHash) {
    const e = await this.j.get(cid);
    if (e && (!savedHash || e.hash === savedHash)) await this.j.del(cid);
  };
  /* Liefert Journaleinträge, deren Text nicht dem gespeicherten Stand entspricht. */
  Store.prototype.pendingRecovery = async function (pid) {
    const all = (await this.j.all()).filter(e => e.pid === pid);
    const out = [];
    for (const e of all) {
      const h = await this.get('c_' + e.cid);
      if (!h) continue;
      if (h.hash === e.hash) { await this.j.del(e.cid); continue; }
      out.push({ entry: e, header: h });
    }
    return out;
  };
  /* Stellt Journaleinträge wieder her; der gespeicherte Stand wird vorher als Version gesichert. */
  Store.prototype.recover = async function (pid) {
    const pend = await this.pendingRecovery(pid);
    const done = [];
    for (const { entry, header } of pend) {
      if (C.hash(entry.html) !== entry.hash) continue;
      await this.snapshot(entry.cid, 'vor-wiederherstellung', 'Gespeicherter Stand vor Absturz-Wiederherstellung');
      this.known.set(entry.cid, header.rev);
      await this.saveChapter(entry.cid, entry.html);
      await this.j.del(entry.cid);
      done.push({ cid: entry.cid, title: header.title, ts: entry.ts });
    }
    return done;
  };

  /* ----- Integrität, Export, Import ----- */

  Store.prototype.checkIntegrity = async function (pid) {
    const m = await this.getProject(pid);
    const chs = await this.listChapters(pid);
    const problems = [];
    for (const id of m.order) if (!chs.find(c => c.id === id)) problems.push({ cid: id, reason: 'Kapitel in der Reihenfolge, aber nicht gespeichert' });
    for (const c of chs) {
      if (!c.trashed && !m.order.includes(c.id)) problems.push({ cid: c.id, title: c.title, reason: 'Kapitel fehlt in der Reihenfolge', fix: 'order' });
      const r = await this.loadChapter(c.id);
      if (!r.ok) problems.push({ cid: c.id, title: c.title, reason: r.reason });
    }
    return { ok: problems.length === 0, problems, chapters: chs.length };
  };

  Store.prototype.repairOrder = async function (pid) {
    const m = await this.getProject(pid);
    const chs = await this.listChapters(pid);
    const ids = new Set(chs.filter(c => !c.trashed).map(c => c.id));
    const order = m.order.filter(id => ids.has(id));
    chs.filter(c => !c.trashed && !order.includes(c.id)).sort((a, b) => a.created - b.created).forEach(c => order.push(c.id));
    return this.updateProject(pid, { order });
  };

  Store.prototype.exportProject = async function (pid) {
    const m = await this.getProject(pid);
    const chapters = [];
    for (const id of m.order) {
      const r = await this.loadChapter(id);
      chapters.push({ id, title: r.header.title, status: r.header.status, notes: r.header.notes, html: r.html || '', kommentare: r.header.kommentare || [] });
    }
    const notes = await this.listNotes(pid);
    const memory = await this.listMemory(pid);
    const assets = [];
    for (const a of await this.listAssets(pid)) { const r = await this.loadAsset(a.id); if (r) assets.push({ id: a.id, name: a.name || '', mime: a.mime || '', data: r.data }); }
    return C.buildProjectFile(m, chapters, notes, memory, assets);
  };

  Store.prototype.importProject = async function (text) {
    const { project, warnings } = C.parseProjectFile(text);
    const meta = await this.createProject({
      title: project.meta.title, subtitle: project.meta.subtitle, author: project.meta.author, goal: project.meta.goal,
      chapters: project.chapters, notes: project.notes
    });
    const extra = {};
    ['stil', 'satz', 'geburtsjahr', 'cover'].forEach(k => { if (project.meta[k]) extra[k] = JSON.parse(JSON.stringify(project.meta[k])); });
    // Bilder bekommen neue Kennungen, damit ein Import nie die Bilder eines bestehenden Buches berührt
    const idMap = {};
    for (const a of (project.assets || [])) if (a && a.id && typeof a.data === 'string') idMap[a.id] = (await this.saveAsset(meta.id, a.data, { name: a.name, mime: a.mime })).id;
    if (extra.cover && extra.cover.bild) extra.cover.bild = idMap[extra.cover.bild] || null;
    if (Object.keys(extra).length) Object.assign(meta, await this.updateProject(meta.id, extra));
    for (const e of (project.memory || [])) { const c = Object.assign({}, e); delete c.id; delete c.pid; await this.saveMemory(meta.id, c); }
    return { meta, warnings };
  };

  const api = { Store, DbBackend, MemoryBackend, IdbBackend, IdbJournal, MemoryJournal };
  root.WWStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

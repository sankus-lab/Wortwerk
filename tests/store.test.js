/* Automatisierte Tests für Kern und Speicherschicht. Ausführen: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const { Store, MemoryBackend, MemoryJournal } = require('../js/store.js');

const fast = { sleep: async () => {} };
const mk = () => { const b = MemoryBackend(); const j = MemoryJournal(); return { b, j, s: new Store(b, j, fast) }; };

/* Synthetisches Manuskript: deterministisch, mit Umlauten, Sonderzeichen, langen Absätzen. */
function synthChapter(words, seed) {
  const vocab = ['Erinnerung', 'Morgen', 'Zürich', 'ich', 'du', 'Weg', 'Stille', 'Schmerz', 'Hoffnung', 'Mutter', 'Vater', 'Bahnhof',
    'Nacht', 'trinken', 'aufhören', 'Kraft', 'Gott', 'Licht', 'Zweifel', 'Wahrheit', 'Strasse', 'Glück', 'Ängste', 'Übergang', '«Nein»,', 'sagte', 'er.', 'und', 'dann'];
  let s = seed || 1, out = [], para = [];
  for (let i = 0; i < words; i++) {
    s = (s * 16807) % 2147483647;
    para.push(vocab[s % vocab.length]);
    if (para.length > 60 + (s % 400)) { out.push('<p>' + C.escapeHtml(para.join(' ')) + '.</p>'); para = []; }
  }
  if (para.length) out.push('<p>' + C.escapeHtml(para.join(' ')) + '.</p>');
  return out.join('');
}

test('Projekt anlegen, Kapitel speichern und wieder laden', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Mein Weg', author: 'A. Autor' });
  assert.equal(p.order.length, 1);
  const cid = p.order[0];
  const html = '<p>Äpfel, Öl, Übermut – «Zitat» ‹innen› … 100 % é ñ 你好 🙂</p>';
  const r = await s.saveChapter(cid, html);
  assert.equal(r.header.rev, 2);
  const back = await s.loadChapter(cid);
  assert.equal(back.html, html);
  assert.ok(back.ok);
  assert.equal(back.header.words, C.countWords(C.htmlToText(html)));
});

test('Kapitelverwaltung: anlegen, umbenennen, sortieren, Papierkorb, wiederherstellen, endgültig löschen', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'B' });
  const a = await s.createChapter(p.id, 'Zwei');
  const b = await s.createChapter(p.id, 'Null', 0);
  let m = await s.getProject(p.id);
  assert.deepEqual(m.order, [b.id, p.order[0], a.id]);
  await s.updateChapter(a.id, { title: 'Zwei (neu)', status: 'überarbeitet', rev: 999 });
  const la = await s.loadChapter(a.id);
  assert.equal(la.header.title, 'Zwei (neu)');
  assert.equal(la.header.rev, 1, 'Revision darf über updateChapter nicht veränderbar sein');
  await s.reorder(p.id, [a.id, b.id, p.order[0]]);
  await s.trashChapter(p.id, b.id);
  m = await s.getProject(p.id);
  assert.deepEqual(m.order, [a.id, p.order[0]]);
  await assert.rejects(s.purgeChapter(a.id), /Papierkorb/);
  await s.restoreChapter(p.id, b.id);
  m = await s.getProject(p.id);
  assert.ok(m.order.includes(b.id));
  await s.trashChapter(p.id, b.id);
  await s.snapshot(b.id, 'manuell', 'x');
  await s.purgeChapter(b.id);
  await assert.rejects(s.loadChapter(b.id), /nicht gefunden/);
  assert.equal((await s.listVersions(b.id)).length, 0);
});

test('Grosse Kapitel werden in Teilen gespeichert und atomar ersetzt', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'Gross' });
  const cid = p.order[0];
  const big = synthChapter(60000, 7); // ~ 450 000 Zeichen
  assert.ok(big.length > C.INLINE_LIMIT);
  await s.saveChapter(cid, big);
  const keysAfter1 = [...b._map.keys()].filter(k => k.startsWith('cp_' + cid));
  assert.ok(keysAfter1.length >= 4);
  const big2 = big + '<p>Nachtrag.</p>';
  await s.saveChapter(cid, big2);
  const keysAfter2 = [...b._map.keys()].filter(k => k.startsWith('cp_' + cid));
  assert.ok(keysAfter2.every(k => k.startsWith('cp_' + cid + '_3_')), 'alte Teile wurden entfernt');
  assert.equal((await s.loadChapter(cid)).html, big2);
  // zurück auf klein: Inhalt wieder direkt im Kopf
  await s.saveChapter(cid, '<p>kurz</p>');
  assert.equal((await s.loadChapter(cid)).html, '<p>kurz</p>');
  assert.equal([...b._map.keys()].filter(k => k.startsWith('cp_' + cid)).length, 0);
});

test('Abbruch mitten im Schreiben eines grossen Kapitels verliert den alten Stand nicht', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'Absturz' });
  const cid = p.order[0];
  const v1 = synthChapter(40000, 3);
  await s.saveChapter(cid, v1);
  // Simulierter Absturz: das Backend fällt nach dem ersten Teil aus, ohne Wiederholung
  const s2 = new Store(b, MemoryJournal(), { retries: 0, sleep: async () => {} });
  const origSet = b.set.bind(b);
  let n = 0;
  b.set = async (k, v) => { if (++n > 1) { const e = new Error('Absturz'); e.code = 'unavailable'; throw e; } return origSet(k, v); };
  await assert.rejects(s2.saveChapter(cid, synthChapter(40000, 4)));
  b.set = origSet;
  const r = await s.loadChapter(cid);
  assert.equal(r.html, v1, 'der zuletzt bestätigte Stand bleibt vollständig lesbar');
  assert.ok(r.ok);
});

test('Wiederholungslogik übersteht kurze Ausfälle', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'Netz' });
  b.failNext = 2;
  const r = await s.saveChapter(p.order[0], '<p>trotzdem gespeichert</p>');
  assert.equal(r.header.rev, 2);
});

test('Integritätsprüfung erkennt beschädigte Daten und fehlende Teile', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'Prüfung' });
  const c2 = await s.createChapter(p.id, 'Gross');
  await s.saveChapter(p.order[0], '<p>gut</p>');
  await s.saveChapter(c2.id, synthChapter(40000, 9));
  assert.ok((await s.checkIntegrity(p.id)).ok);
  const h = b._map.get('c_' + p.order[0]); h.content = '<p>manipuliert</p>';
  const parts = [...b._map.keys()].filter(k => k.startsWith('cp_' + c2.id));
  b._map.delete(parts[1]);
  const res = await s.checkIntegrity(p.id);
  assert.equal(res.ok, false);
  assert.equal(res.problems.length, 2);
  assert.match(res.problems.map(x => x.reason).join(' '), /Prüfsumme/);
  assert.match(res.problems.map(x => x.reason).join(' '), /fehlt/);
});

test('Reihenfolge-Reparatur nimmt verwaiste Kapitel wieder auf', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'R' });
  const c = await s.createChapter(p.id, 'verwaist');
  const m = b._map.get('p_' + p.id); m.order = [p.order[0], 'c_gibtsnicht']; b._map.set('p_' + p.id, m);
  assert.equal((await s.checkIntegrity(p.id)).ok, false);
  await s.repairOrder(p.id);
  assert.deepEqual((await s.getProject(p.id)).order, [p.order[0], c.id]);
});

test('Versionsverlauf: sichern, wiederherstellen, Stand vor Wiederherstellung bleibt erhalten', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'V' });
  const cid = p.order[0];
  await s.saveChapter(cid, '<p>Fassung A</p>');
  const vA = await s.snapshot(cid, 'manuell', 'A');
  await s.saveChapter(cid, '<p>Fassung B</p>');
  await s.restoreVersion(cid, vA.id);
  assert.equal((await s.loadChapter(cid)).html, '<p>Fassung A</p>');
  const vs = await s.listVersions(cid);
  const before = vs.find(v => v.kind === 'vor-wiederherstellung');
  assert.ok(before);
  assert.equal((await s.loadVersion(before.id)).html, '<p>Fassung B</p>');
});

test('Rotierende Sicherungen: automatische begrenzt, manuelle bleiben', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Rot' });
  const cid = p.order[0];
  for (let i = 0; i < 35; i++) { await s.saveChapter(cid, '<p>' + i + '</p>'); await s.snapshot(cid, 'auto'); }
  await s.snapshot(cid, 'manuell', 'wichtig');
  const vs = await s.listVersions(cid);
  assert.equal(vs.filter(v => v.kind === 'auto').length, 30);
  assert.equal(vs.filter(v => v.kind === 'manuell').length, 1);
  assert.deepEqual(C.selectVersionsToPrune([{ id: 1, kind: 'daily', ts: 0 }, { id: 2, kind: 'daily', ts: Date.now() }]).map(v => v.id), [1]);
});

test('Tagessicherung einmal pro Tag', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Tag' });
  await s.createChapter(p.id, 'zwei');
  assert.equal(await s.dailyBackup(p.id), 2);
  assert.equal(await s.dailyBackup(p.id), 0);
});

test('Konflikterkennung: paralleles Fenster überschreibt nicht ohne Kopie', async () => {
  const { b } = mk();
  const j = MemoryJournal();
  const w1 = new Store(b, j, fast), w2 = new Store(b, MemoryJournal(), fast);
  const p = await w1.createProject({ title: 'K' });
  const cid = p.order[0];
  await w1.loadChapter(cid); await w2.loadChapter(cid);
  await w2.saveChapter(cid, '<p>aus Fenster 2</p>');
  const r = await w1.saveChapter(cid, '<p>aus Fenster 1</p>');
  assert.ok(r.conflict, 'Konflikt erkannt');
  assert.equal((await w1.loadVersion(r.conflict.id)).html, '<p>aus Fenster 2</p>');
  assert.equal((await w1.loadChapter(cid)).html, '<p>aus Fenster 1</p>');
});

test('Wiederherstellung nach Absturz aus dem Journal', async () => {
  const { b } = mk();
  const journal = MemoryJournal();
  const s1 = new Store(b, journal, fast);
  const p = await s1.createProject({ title: 'Crash' });
  const cid = p.order[0];
  await s1.saveChapter(cid, '<p>gespeichert</p>');
  await s1.journalWrite(cid, p.id, '<p>gespeichert und noch mehr getippt</p>', 2);
  // "Absturz": neues Store-Objekt, gleicher Speicher, gleiches Journal
  const s2 = new Store(b, journal, fast);
  const pend = await s2.pendingRecovery(p.id);
  assert.equal(pend.length, 1);
  const done = await s2.recover(p.id);
  assert.equal(done.length, 1);
  assert.equal((await s2.loadChapter(cid)).html, '<p>gespeichert und noch mehr getippt</p>');
  assert.ok((await s2.listVersions(cid)).some(v => v.kind === 'vor-wiederherstellung'));
  assert.equal((await journal.all()).length, 0);
  // Journal identisch mit gespeichertem Stand -> nichts wiederherzustellen
  await s2.journalWrite(cid, p.id, '<p>gespeichert und noch mehr getippt</p>', 3);
  assert.equal((await s2.pendingRecovery(p.id)).length, 0);
});

test('Export und Import der Projektdatei (verlustfrei, Prüfsumme, Migration)', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Export «Test»', author: 'Zoë Müller' });
  await s.saveChapter(p.order[0], '<p>Inhalt mit ß und «Zitat»</p>');
  await s.createChapter(p.id, 'Leeres Kapitel');
  await s.addNote(p.id, 'Spontaner Gedanke');
  const file = await s.exportProject(p.id);
  const text = JSON.stringify(file);
  const { meta, warnings } = await s.importProject(text);
  assert.equal(warnings.length, 0);
  assert.equal(meta.title, 'Export «Test»');
  const chs = await s.listChapters(meta.id);
  assert.equal(chs.length, 2);
  assert.equal((await s.loadChapter(meta.order[0])).html, '<p>Inhalt mit ß und «Zitat»</p>');
  assert.equal((await s.listNotes(meta.id))[0].text, 'Spontaner Gedanke');
  // Manipulation erkennen
  const bad = JSON.parse(text); bad.chapters[0].html = 'x';
  assert.equal(C.parseProjectFile(JSON.stringify(bad)).warnings.length, 1);
  // Altes Format (Schema 0) migrieren
  const old = { title: 'Alt', chapters: [{ title: 'K1', text: 'Absatz eins\n\nAbsatz zwei' }] };
  const mig = C.parseProjectFile(JSON.stringify(old)).project;
  assert.equal(mig.schema, C.SCHEMA);
  assert.equal(mig.chapters[0].html, '<p>Absatz eins</p><p>Absatz zwei</p>');
  assert.throws(() => C.parseProjectFile('{kaputt'), /JSON/);
  assert.throws(() => C.parseProjectFile(JSON.stringify({ schema: 99, chapters: [] })), /neueren/);
});

test('Projekt-Papierkorb und endgültiges Löschen', async () => {
  const { s, b } = mk();
  const p = await s.createProject({ title: 'Weg' });
  await s.trashProject(p.id);
  assert.ok((await s.listProjects())[0].trashed);
  await s.restoreProject(p.id);
  assert.equal((await s.listProjects())[0].trashed, null);
  await s.saveChapter(p.order[0], synthChapter(40000, 5));
  await s.snapshot(p.order[0], 'manuell');
  await s.purgeProject(p.id);
  assert.equal(b._map.size, 0, 'keine Reste im Speicher');
});

test('Langes Manuskript: 100 000+ Wörter in 120 Kapiteln', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Lang' });
  const t0 = Date.now();
  let total = 0;
  for (let i = 0; i < 120; i++) {
    const words = i === 50 ? 15000 : 800 + (i * 37) % 700; // ein sehr langes Kapitel dazwischen
    const html = synthChapter(words, i + 11);
    const c = i === 0 ? { id: p.order[0] } : await s.createChapter(p.id, 'Kapitel ' + (i + 1));
    await s.saveChapter(c.id, html);
    total += C.countWords(C.htmlToText(html));
  }
  assert.ok(total >= 100000, 'Wörter: ' + total);
  const chs = await s.listChapters(p.id);
  assert.equal(chs.length, 120);
  assert.equal(chs.reduce((a, c) => a + c.words, 0), total);
  const integ = await s.checkIntegrity(p.id);
  assert.ok(integ.ok);
  const file = await s.exportProject(p.id);
  const imp = await s.importProject(JSON.stringify(file));
  assert.equal((await s.listChapters(imp.meta.id)).reduce((a, c) => a + c.words, 0), total);
  console.log('  100k-Test: ' + total + ' Wörter, ' + (Date.now() - t0) + ' ms');
});

test('Leere Kapitel und viele Kapitel', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Viele', chapters: Array.from({ length: 300 }, (_, i) => ({ title: 'K' + i, html: '' })) });
  assert.equal(p.order.length, 300);
  assert.equal((await s.loadChapter(p.order[299])).html, '');
  assert.ok((await s.checkIntegrity(p.id)).ok);
});

test('Konto-Speicher mit eingefrorenen Objekten (wie der echte Claude-Speicher)', async () => {
  const mem = new Map();
  const deepFreeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const snap = (id, v) => ({ id, exists: v !== undefined, data: () => deepFreeze(JSON.parse(JSON.stringify(v))) });
  const fakeDb = { collection: () => ({
    doc: k => ({ get: async () => snap(k, mem.get(k)), set: async v => { mem.set(k, JSON.parse(JSON.stringify(v))); }, delete: async () => { mem.delete(k); } }),
    where: (f, op, v) => ({ get: async () => ({ docs: [...mem.entries()].filter(([, d]) => d[f] === v).map(([id, d]) => snap(id, d)) }) })
  }) };
  const { DbBackend } = require('../js/store.js');
  const s = new Store(DbBackend(fakeDb, 'u1'), MemoryJournal(), fast);
  const p = await s.createProject({ title: 'Eingefroren' });
  await s.updateProject(p.id, { sample: true });
  await s.saveChapter(p.order[0], '<p>geht</p>');
  await s.updateChapter(p.order[0], { title: 'Neu' });
  await s.snapshot(p.order[0], 'manuell');
  await s.trashChapter(p.id, p.order[0]);
  await s.restoreChapter(p.id, p.order[0]);
  assert.equal((await s.loadChapter(p.order[0])).html, '<p>geht</p>');
});

test('Buchgedächtnis: speichern, ändern, exportieren, importieren', async () => {

  const s = new Store(new MemoryBackend(), new MemoryJournal());
  const p = await s.createProject({ title: 'Gedächtnis' });
  const e = await s.saveMemory(p.id, { art: 'person', name: 'Marco', status: 'autor', quelle: 'autor', beschreibung: 'Bruder' });
  await s.saveMemory(p.id, Object.assign({}, e, { beschreibung: 'älterer Bruder' }));
  await s.updateProject(p.id, { stil: { text: 'kurze Sätze' } });
  const cid = (await s.getProject(p.id)).order[0];
  await s.updateChapter(cid, { summary: 'Kindheit', summaryHash: 'x', words: 999999 });
  const h = (await s.listChapters(p.id))[0];
  assert.equal(h.summary, 'Kindheit');
  assert.notEqual(h.words, 999999, 'nur erlaubte Felder');
  const list = await s.listMemory(p.id);
  assert.equal(list.length, 1); assert.equal(list[0].beschreibung, 'älterer Bruder');
  const file = JSON.stringify(await s.exportProject(p.id));
  const { meta, warnings } = await s.importProject(file);
  assert.equal(warnings.length, 0);
  const m2 = await s.listMemory(meta.id);
  assert.equal(m2.length, 1); assert.equal(m2[0].name, 'Marco'); assert.notEqual(m2[0].id, e.id);
  assert.equal((await s.getProject(meta.id)).stil.text, 'kurze Sätze');
  await s.deleteMemory(list[0].id);
  assert.equal((await s.listMemory(p.id)).length, 0);
});

test('Bilder: grosse Data-URL in Teilen speichern, ersetzen, exportieren, importieren, löschen', async () => {
  const s = new Store(new MemoryBackend(), new MemoryJournal());
  const p = await s.createProject({ title: 'Mit Bild' });
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(350000);
  const a = await s.saveAsset(p.id, big, { name: 'umschlag.jpg', mime: 'image/jpeg' });
  assert.ok(a.parts >= 4);
  assert.equal((await s.loadAsset(a.id)).data, big);
  const big2 = big.replace(/A{10}$/, 'BBBBBBBBBB');
  await s.saveAsset(p.id, big2, { id: a.id, name: 'umschlag.jpg', mime: 'image/jpeg' });
  assert.equal((await s.loadAsset(a.id)).data, big2);
  const parts = (await s.query('pid', p.id)).filter(r => r.data.type === 'part');
  assert.equal(parts.length, a.parts, 'alte Teile entfernt');
  await s.updateProject(p.id, { cover: { bild: a.id, vorlage: 'bild' } });
  const { meta } = await s.importProject(JSON.stringify(await s.exportProject(p.id)));
  assert.notEqual(meta.cover.bild, a.id, 'neue Kennung');
  assert.equal((await s.loadAsset(meta.cover.bild)).data, big2);
  assert.equal((await s.loadAsset(a.id)).meta.pid, p.id, 'Bild des Originals unberührt');
  await s.deleteAsset(a.id);
  assert.equal(await s.loadAsset(a.id), null);
});

test('Kommentare: im Kapitelkopf gespeichert, bereinigt, exportiert und importiert', async () => {
  const { s } = mk();
  const p = await s.createProject({ title: 'Kommentare' });
  const cid = p.order[0];
  await s.saveChapter(cid, '<p>Mein Vater trank jeden Abend zwei Flaschen Wein.</p>');
  const h = await s.updateChapter(cid, { kommentare: [
    { id: 'k1', quote: 'zwei Flaschen', before: 'jeden Abend ', after: ' Wein.', text: 'Mit Marco klären.', ts: 5, quelle: 'autor' },
    { id: 'k2', quote: '', text: 'ohne Stelle' }, { quote: 'Vater', text: 42 }, null,
    { id: 'k3', quote: 'Wein', text: 'Lektorat sagt …', quelle: 'unbekannt', html: '<script>', ts: 'x' }
  ] });
  assert.equal(h.kommentare.length, 2);
  assert.deepEqual(Object.keys(h.kommentare[1]).sort(), ['after', 'before', 'id', 'quelle', 'quote', 'rolle', 'text', 'ts'].sort());
  assert.equal(h.kommentare[1].quelle, 'autor');
  assert.equal(h.kommentare[1].ts, 0);
  // Speichern des Textes lässt die Kommentare stehen
  await s.saveChapter(cid, '<p>Damals trank mein Vater jeden Abend zwei Flaschen Wein.</p>');
  assert.equal((await s.loadChapter(cid)).header.kommentare.length, 2);
  // Projektdatei
  const file = await s.exportProject(p.id);
  assert.equal(file.chapters[0].kommentare[0].text, 'Mit Marco klären.');
  const { meta } = await s.importProject(JSON.stringify(file));
  const r = await s.loadChapter(meta.order[0]);
  assert.equal(r.header.kommentare.length, 2);
  assert.equal(r.header.kommentare[0].quote, 'zwei Flaschen');
  // Kapitel ohne Kommentare: Datei bleibt wie bisher (kein leeres Feld)
  const p2 = await s.createProject({ title: 'Ohne' });
  assert.ok(!('kommentare' in (await s.exportProject(p2.id)).chapters[0]));
});

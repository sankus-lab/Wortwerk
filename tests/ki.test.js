const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../js/ki.js');

test('Klassifizierung: Zeichen, Schreibung, Inhalt', () => {
  const roh = 'ich schaute ihn an was willst du von mir fragte ich er sagte ich will nur dass du ehrlich bist';
  const gut = 'Ich schaute ihn an.\n\n«Was willst du von mir?», fragte ich.\n\nEr sagte: «Ich will nur, dass du ehrlich bist.»';
  assert.equal(K.classifyChange(roh, gut), 'zeichen', 'Dialogformatierung ohne Wortänderung');
  assert.equal(K.classifyChange('Strasse', 'Straße'), 'zeichen', 'ß und ss sind gleichwertig');
  assert.equal(K.classifyChange('Ich habe das Problemm', 'Ich habe das Problem'), 'schreibung');
  assert.equal(K.classifyChange('so dass', 'sodass'), 'schreibung');
  assert.equal(K.classifyChange('ich war traurig', 'ich war unendlich traurig'), 'inhalt', 'hinzugefügtes Wort');
  assert.equal(K.classifyChange('äh ich ging', 'ich ging'), 'inhalt', 'entferntes Wort ist eine inhaltliche Änderung');
  assert.equal(K.classifyChange('mein Vater', 'mein Bruder'), 'inhalt');
  assert.equal(K.classifyChange('Mutter', 'Butter'), 'schreibung', 'kurze Wortverwechslung bleibt Schreibung, aber unsicher je nach KI-Angabe');
});

test('Automatische Übernahme: Inhalt nie, unsicher nie, Modus beachtet', () => {
  const ch = (klasse, extra) => Object.assign({ klasse, sicher: true, neu: 'x', art: '' }, extra);
  assert.equal(K.autoApply('vorschlaege', ch('zeichen')), false);
  assert.equal(K.autoApply('korrigieren', ch('schreibung')), true);
  assert.equal(K.autoApply('korrigieren', ch('zeichen')), true);
  assert.equal(K.autoApply('korrigieren', ch('zeichen', { art: 'dialog' })), false, 'Dialogumbau nur in Modus 3');
  assert.equal(K.autoApply('korrigieren', ch('zeichen', { neu: 'a\n\nb' })), false, 'Absatzumbau nur in Modus 3');
  assert.equal(K.autoApply('formatieren', ch('zeichen', { neu: 'a\n\nb', art: 'dialog' })), true);
  for (const m of ['vorschlaege', 'korrigieren', 'formatieren']) {
    assert.equal(K.autoApply(m, ch('inhalt')), false, 'Inhalt nie automatisch: ' + m);
    assert.equal(K.autoApply(m, ch('schreibung', { sicher: false })), false, 'unsicher nie automatisch: ' + m);
  }
});

test('Antwort lesen: mit Codeblock, Text drumherum, kaputt', () => {
  const r = K.parseAnswer('Hier:\n```json\n{"bloecke":[{"id":"b1","aenderungen":[]}],"hinweise":[]}\n```');
  assert.equal(r.bloecke[0].id, 'b1');
  assert.deepEqual(K.parseAnswer('{"bloecke":null}'), { bloecke: [], hinweise: [] });
  assert.throws(() => K.parseAnswer('Tut mir leid.'), /keine auswertbaren/);
  assert.throws(() => K.parseAnswer('{kaputt}'));
  assert.throws(() => K.parseAnswer(''), /Leere/);
});

test('Änderungen verorten: erfundene Ausschnitte und Überschneidungen werden verworfen, ß wird ersetzt', () => {
  const t = 'Das ist ein Tset. Das ist ein Tset.';
  const r = K.locateChanges(t, [
    { alt: 'Tset', neu: 'Test', grund: 'Tippfehler', sicher: true },
    { alt: 'Tset', neu: 'Test' },
    { alt: 'gibt es nicht', neu: 'x' },
    { alt: 'ist ein T', neu: 'ist kein T' },
    { alt: 'Das', neu: 'Das' },
    { alt: 'ein', neu: 'groß' }
  ]);
  assert.equal(r.ok.length, 3);
  assert.deepEqual(r.ok.map(o => o.start), [8, 12, 30]);
  assert.equal(r.ok[0].neu, 'gross');
  assert.equal(r.dropped.length, 3);
  assert.ok(r.ok.every(o => t.slice(o.start, o.end) === o.alt));
});

test('Prompt enthält Regeln, Blöcke und Schweizer Vorgaben', () => {
  const p = K.buildPrompt([{ id: 'b1', text: 'hallo welt' }], { mode: 'formatieren' });
  assert.match(p, /niemals ß/);
  assert.match(p, /«…»/);
  assert.match(p, /Erfinde nichts/);
  assert.match(p, /\[b1\]\nhallo welt/);
  assert.match(K.buildPrompt([{ id: 'x', text: 'y' }], { mode: 'vorschlaege' }), /Keine stilistischen/);
});

test('Stapel und Wortunterschied', () => {
  const bl = Array.from({ length: 10 }, (_, i) => ({ id: 'b' + i, text: 'x'.repeat(2500) }));
  const st = K.batchBlocks(bl, 6000);
  assert.equal(st.length, 5);
  assert.equal(st.flat().length, 10);
  const d = K.diffWords('ich ging nach Hause', 'Ich ging nach Hause.');
  assert.deepEqual(d.map(x => x.t), ['weg', 'neu', 'gleich', 'neu']);
  assert.equal(d.filter(x => x.t !== 'weg').map(x => x.s).join(''), 'Ich ging nach Hause.');
});

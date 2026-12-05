/* Unit-Tests der Live-Prüfung (lokal, ohne KI). Ausführen: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/live.js');

const find = (t, o) => L.check(t, o).map(f => ({ art: f.art, regel: f.regel, stelle: t.slice(f.start, f.end), fix: f.fix && f.fix.neu }));
const apply = (t, f) => t.slice(0, f.fix.start) + f.fix.neu + t.slice(f.fix.end);

test('Kommas vor Nebensätzen werden als Hinweis vorgeschlagen', () => {
  const t = 'Ich wusste dass es schwer wird. Ich trank weil ich Angst hatte. Ich fragte mich ob er kommt. Nicht dies sondern das.';
  const k = find(t).filter(f => f.regel === 'komma');
  assert.deepEqual(k.map(f => f.stelle), ['wusste dass', 'trank weil', 'mich ob', 'dies sondern']);
  assert.ok(k.every(f => f.art === 'hinweis' && f.fix === ','));
  const f = L.check(t).find(x => x.regel === 'komma');
  assert.equal(apply(t, f).slice(0, 18), 'Ich wusste, dass e');
});

test('Keine Kommahinweise, wo im Deutschen keins steht', () => {
  for (const t of ['Er sagte, dass er kommt.', 'Auch wenn es regnet, komme ich.', 'Ich komme, auch wenn es regnet.', 'Ohne dass ich es merkte, war es vorbei.',
    'Er tat so, als ob nichts wäre.', 'Während des Essens schwieg ich.', 'Er arbeitet und dass er müde ist, merkt man.', 'Ich weiss nicht, ob', 'Dass du kommst, freut mich.',
    'Seine Ehe war schwierig.', 'Damit hatte niemand gerechnet.', 'Er hat sich damit abgefunden.', 'Ich ging, weil es spät war.', 'Es ist so dass, nein.'])
    assert.deepEqual(find(t).filter(f => f.regel === 'komma'), [], t);
});

test('Sichere Fehler sind rot: Leerzeichen, Satzanfang, doppelte Wörter, Absatzende', () => {
  const t = 'Der Abend war lang , und niemand sprach.Danach kam er. dann ging er. Das war war schlimm. Es kam der Moment';
  const f = find(t);
  const rot = f.filter(x => x.art === 'fehler').map(x => x.regel + ':' + x.stelle);
  assert.deepEqual(rot, ['leer-vor: ,', 'leer-nach:.D', 'gross:dann', 'doppelt:war war', 'schluss:Moment']);
  // Korrekturen
  const all = L.check(t);
  assert.equal(apply(t, all.find(x => x.regel === 'leer-vor')).slice(14, 22), 'lang, un');
  assert.equal(apply(t, all.find(x => x.regel === 'gross')).includes('. Dann ging'), true);
  assert.equal(apply(t, all.find(x => x.regel === 'doppelt')).includes('Das war schlimm'), true);
  assert.equal(apply(t, all.find(x => x.regel === 'schluss')).endsWith('Moment.'), true);
});

test('Abkürzungen, Ordnungszahlen und Auslassungen sind keine Satzanfänge', () => {
  for (const t of ['Wir kauften z. B. Brot und Milch.', 'Am 3. mai kam er.', 'Er kam usw. und so fort.', 'Ich wartete … und dann kam er.', 'Ich wartete... und dann kam er.', 'Dr. med. Huber kam.'])
    assert.deepEqual(find(t).filter(f => f.regel === 'gross'), [], t);
});

test('Im gerade geschriebenen Absatz kein Schlusspunkt-Fehler', () => {
  const t = 'Ich schreibe gerade an diesem Satz';
  assert.equal(find(t, { aktiv: true }).length, 0);
  assert.equal(find(t, { aktiv: false })[0].regel, 'schluss');
  assert.equal(find('Kurz', {}).length, 0); // zu kurz für eine Aussage
  assert.equal(find('Er rief: «Komm!»', {}).filter(f => f.regel === 'schluss').length, 0);
});

test('Typografie-Hinweise: gerade Anführungszeichen, drei Punkte, doppelte Leerzeichen', () => {
  const t = 'Er sagte "Hallo" und ging...  Dann kam sie.';
  const f = find(t);
  assert.deepEqual(f.filter(x => x.regel === 'anfuehrung').map(x => x.fix), ['«', '»']);
  assert.equal(f.find(x => x.regel === 'auslassung').fix, '…');
  assert.equal(f.find(x => x.regel === 'leer-doppelt').fix, ' ');
  assert.ok(f.every(x => x.art === 'hinweis'));
});

test('Doppelte Artikel und Pronomen sind nur ein Hinweis («die, die»)', () => {
  const f = find('Die Frau die die Tür öffnete, lachte.');
  assert.equal(f.find(x => x.regel === 'doppelt').art, 'hinweis');
});

test('Ignorieren-Schlüssel hängt an der Stelle, nicht am ganzen Absatz', () => {
  const a = 'Das war war schlimm. Später schrieb ich viel.', b = 'Das war war schlimm. Später schrieb ich mehr.';
  const fa = L.check(a).find(x => x.regel === 'doppelt'), fb = L.check(b).find(x => x.regel === 'doppelt');
  assert.equal(L.ignoreKey(a, fa), L.ignoreKey(b, fb));
});

test('Leistung: 70\'000 Wörter in unter einer Sekunde', () => {
  const p = 'Im Winter danach war ich oft allein in der Wohnung, und die Abende wurden lang. Ich las, kochte für mich und schrieb Briefe dass niemand sie las. ';
  const t0 = Date.now(); let n = 0;
  for (let i = 0; i < 2600; i++) n += L.check(p + i + '.').length;
  assert.ok(Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');
  assert.ok(n >= 2600);
});

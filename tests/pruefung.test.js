const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/pruefung.js');
const L = require('../js/lektorat.js');

const fill = 'Ich ging durch die Stadt und dachte an früher. '.repeat(40);
const chapters = [
  { id: 'c1', title: 'Ankunft', status: 'fertig', text: fill + '\n\nMarco half mir. Marco lachte. Marco schwieg. Marco ging. Marco kam zurück. Dann sagte Marko etwas.' },
  { id: 'c2', title: 'Neues Kapitel', status: 'entwurf', text: 'Er sagte: "Komm." Das war das das Ende... Wir  gingen - weit weg , sehr weit. «Offen bleibt das.\n\nTODO: Datum klären. Ruf 079 123 45 67 an. Großartig.' },
  { id: 'c3', title: 'Ankunft', status: 'entwurf', text: '' }
];
const memory = [{ art: 'person', name: 'Marco', status: 'autor' }, { art: 'frage', name: 'Wann genau?', status: 'ungeklaert' }, { art: 'ort', name: 'Zürich', status: 'vermutung' }];

test('Buchprüfung findet Aufbau-, Typografie-, Namens-, Datenschutz- und Gedächtnispunkte', () => {
  const r = P.checkBook(chapters, memory, { findPersonalData: L.findPersonalData });
  const t = r.map(f => f.text).join('\n');
  assert.match(t, /Kapitel 2 hat noch keinen eigenen Titel/);
  assert.match(t, /«Ankunft» ist leer/);
  assert.match(t, /2 Kapitel heissen gleich/);
  assert.match(t, /2 von 3 Kapiteln sind noch nicht als «fertig»/);
  assert.match(t, /Gerade Anführungszeichen/);
  assert.match(t, /Drei Punkte/);
  assert.match(t, /Bindestrich als Gedankenstrich/);
  assert.match(t, /Doppeltes Leerzeichen/);
  assert.match(t, /Leerzeichen vor Satzzeichen/);
  assert.match(t, /ß ist in der Schweiz/);
  assert.match(t, /Doppeltes Wort «das das»/);
  assert.match(t, /Anführungszeichen nicht paarig/);
  assert.match(t, /Platzhalter/);
  assert.match(t, /«Marko» \(1×\) ähnelt «Marco»/);
  assert.match(t, /Telefonnummer im Text/);
  assert.match(t, /1 offene Fragen/);
  assert.match(t, /1 KI-Vermutungen/);
  const dash = r.find(f => /Gedankenstrich/.test(f.text));
  assert.equal(dash.cid, 'c2'); assert.equal(dash.stelle, ' - '); assert.equal(dash.fix, 'typografie');
  assert.equal(r[0].schwere === 'fehler' || r[0].schwere === 'warnung', true, 'Wichtiges zuerst');
});

test('Sauberer Text nach Schweizer Norm: keine Typografie-Befunde', () => {
  const r = P.checkBook([{ id: 'a', title: 'Gut', status: 'fertig', text: fill + '\n\n«Komm», sagte er – und ging. Es war ‹so› gemeint … Ich hab’s gewusst. Nein nein, sagte sie.' }], [], {});
  assert.deepEqual(r.filter(f => f.art === 'typografie').map(f => f.text), []);
});

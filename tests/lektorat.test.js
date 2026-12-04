const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/lektorat.js');

const KAP = 'Im Sommer 1998 zog ich nach Zürich. Mein Bruder Marco half mir beim Umzug. «Du schaffst das», sagte er. Damals trank ich schon zu viel.';

test('Alle sieben Rollen vorhanden, Prompt enthält Regeln gegen Erfindungen', () => {
  assert.equal(L.ROLLEN.length, 7);
  const p = L.buildRolePrompt('sensibilitaet', { blocks: [{ id: 'b1', text: KAP }], intensitaet: 'professionell', stil: 'kurze Sätze', gedaechtnis: '- [person] Marco' });
  assert.match(p, /Erfinde niemals/);
  assert.match(p, /wörtlichen Ausschnitt/);
  assert.match(p, /Persönlichkeitsrechte/);
  assert.match(p, /Professionelles Lektorat/);
  assert.match(p, /STIMME DES AUTORS[\s\S]*kurze Sätze/);
  assert.match(p, /BUCHGEDÄCHTNIS[\s\S]*Marco/);
  assert.match(L.buildRolePrompt('publikation', { blocks: [] }), /"texte"/);
  assert.doesNotMatch(L.buildRolePrompt('korrektor', { blocks: [] }), /"texte"/);
});

test('Befunde ohne wörtliche Stelle werden verworfen, falsche Block-id korrigiert', () => {
  const blocks = [{ id: 'b1', text: KAP }, { id: 'b2', text: 'Zweiter Absatz über Weihnachten.' }];
  const r = L.parseRoleAnswer(JSON.stringify({
    befunde: [
      { id: 'b1', alt: 'trank ich schon zu viel', neu: '', grund: 'Wirkung stark', schwere: 'hinweis' },
      { id: 'b1', alt: 'Weihnachten', neu: 'Weihnacht', grund: 'x', schwere: 'empfehlung' },
      { id: 'b1', alt: 'Das steht nirgends', neu: 'x', grund: 'erfunden' },
      { id: 'b1', alt: '', grund: 'allgemeine Kritik ohne Stelle' },
      { id: 'b1', alt: 'Zürich', neu: 'Zürich', grund: 'gleich', schwere: 'kaputt' }
    ], fazit: 'Klarer Einstieg.'
  }), blocks);
  assert.equal(r.befunde.length, 3);
  assert.equal(r.befunde[1].id, 'b2', 'Stelle im richtigen Block gefunden');
  assert.equal(r.befunde[2].neu, '', 'identischer Vorschlag ist kein Vorschlag');
  assert.equal(r.befunde[2].schwere, 'hinweis', 'unbekannte Schwere wird Hinweis');
  assert.equal(r.dropped.length, 2);
  assert.equal(r.fazit, 'Klarer Einstieg.');
  assert.equal(r.texte, null);
});

test('Gedächtnis: nur mit wörtlichem Beleg, Herkunft KI-Vermutung, Zusammenführung mit Bestehendem', () => {
  const existing = [{ art: 'person', name: 'Marco', aliases: ['mein Bruder'], status: 'autor', beschreibung: 'Bruder, zwei Jahre älter', kapitel: ['c0'], belege: [] }];
  const r = L.mergeMemory(existing, [
    { art: 'person', name: 'Marco', beschreibung: 'hilft beim Umzug', beleg: 'Mein Bruder Marco half mir beim Umzug.' },
    { art: 'ort', name: 'Zürich', beschreibung: 'neuer Wohnort', beleg: 'zog ich nach Zürich' },
    { art: 'ereignis', name: 'Umzug nach Zürich', datum: 'Sommer 1998', beleg: 'Im Sommer 1998 zog ich nach Zürich.' },
    { art: 'person', name: 'Sandra', beschreibung: 'Freundin', beleg: 'Sandra war auch da.' },
    { art: 'erfunden', name: 'x', beleg: 'Zürich' },
    { art: 'frage', name: 'Wann begann das Trinken?', beleg: 'Damals trank ich schon zu viel.' }
  ], { cid: 'c1', text: KAP });
  assert.equal(r.neu.length, 3);
  assert.equal(r.aktualisiert.length, 1);
  assert.equal(existing[0].beschreibung, 'Bruder, zwei Jahre älter', 'Angaben des Autors werden nie überschrieben');
  assert.deepEqual(existing[0].kapitel, ['c0', 'c1']);
  assert.ok(r.neu.every(n => n.quelle === 'ki' && n.belege.length === 1));
  assert.equal(r.neu.find(n => n.art === 'ort').status, 'vermutung');
  assert.equal(r.neu.find(n => n.art === 'frage').status, 'ungeklaert');
  assert.equal(r.neu.find(n => n.art === 'ereignis').jahr, 1998.5);
  assert.equal(r.verworfen.length, 2, 'Sandra ohne Beleg und ungültige Art verworfen');
});

test('Ungefähre Daten sortierbar', () => {
  assert.equal(L.sortYear('1998'), 1998);
  assert.equal(L.sortYear('Winter 2003'), 2003.8);
  assert.equal(L.sortYear('in den 80er-Jahren'), 1985);
  assert.equal(L.sortYear('mit 17', 1975), 1992);
  assert.equal(L.sortYear('mit 17'), null);
  assert.equal(L.sortYear('irgendwann'), null);
});

test('Kontextauswahl: nur Erwähntes, Budget eingehalten, Autor vor KI', () => {
  const mem = [
    { art: 'person', name: 'Marco', status: 'vermutung', beschreibung: 'Bruder' },
    { art: 'person', name: 'Anna', aliases: ['meine Mutter'], status: 'autor', beschreibung: 'Mutter' },
    { art: 'person', name: 'Peter', status: 'autor', beschreibung: 'kommt nicht vor' },
    { art: 'ereignis', name: 'Entzug', datum: '2005', status: 'bestaetigt' },
    ...Array.from({ length: 200 }, (_, i) => ({ art: 'ereignis', name: 'Ereignis ' + i, datum: '2000', status: 'vermutung', beschreibung: 'x'.repeat(100) }))
  ];
  const c = L.selectContext(mem, 'Marco und meine Mutter sassen am Tisch.', [{ title: 'K1', summary: 'Kindheit.' }], 3000);
  const lines = c.gedaechtnis.split('\n');
  assert.ok(lines[0].includes('Anna'), 'Autorenangaben zuerst');
  assert.ok(c.gedaechtnis.includes('Marco') && c.gedaechtnis.includes(', KI]'));
  assert.ok(!c.gedaechtnis.includes('Peter'), 'nicht erwähnte Personen bleiben weg');
  assert.ok(c.gedaechtnis.length + c.uebersicht.length <= 3000);
});

test('Stilmessung und Prompt', () => {
  const m = L.styleMetrics('Ich ging. Es regnete. «Komm zurück», rief sie. Ich drehte mich nicht um, weil ich wusste, dass es keinen Weg zurück mehr gab, nicht nach allem, was in jenem Winter geschehen war.');
  assert.equal(m.saetze, 4);
  assert.ok(m.kurzeSaetze >= 2);
  assert.ok(m.dialoganteil > 0);
  assert.ok(m.ichAnteil > 0);
  assert.match(L.buildStylePrompt(['Probe'], m), /typische Formulierungen/);
});

test('Personenbezogene Daten erkennen', () => {
  const f = L.findPersonalData('Schreib an marco.r@example.ch oder ruf 079 123 45 67 an. Er wohnt an der Bahnhofstrasse 12. AHV 756.1234.5678.97.');
  assert.deepEqual(f.map(x => x.art), ['E-Mail-Adresse', 'Telefonnummer', 'Strassenadresse', 'AHV-Nummer']);
  assert.equal(L.findPersonalData('Ein ganz normaler Satz ohne Daten.').length, 0);
});

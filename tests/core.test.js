const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');

test('Schweizer Typografie: ß, Anführungszeichen, Leerzeichen', () => {
  const r = C.swissTypography('Er sagte: "Das ist groß." Sie meinte: \'leise\'.  Gut ... oder - nicht?');
  assert.equal(r.text, 'Er sagte: «Das ist gross.» Sie meinte: ‹leise›. Gut … oder – nicht?');
  assert.ok(r.changes.length >= 4);
});

test('Schweizer Typografie: Apostrophe bleiben, deutsche Zeichen werden umgewandelt', () => {
  assert.equal(C.swissTypography("Geht's dir gut? „Ja“, sagte er.").text, "Geht's dir gut? «Ja», sagte er.");
  assert.equal(C.swissTypography('«Schon richtig»').text, '«Schon richtig»');
  assert.equal(C.swissTypography('STRASSE und Straße').text, 'STRASSE und Strasse');
});

test('Wörter zählen mit Umlauten und Sonderzeichen', () => {
  assert.equal(C.countWords('Über Äcker – 3 Kühe, «ja» geht\'s'), 6);
  assert.equal(C.countWords(''), 0);
});

test('Suchen: normal, ganze Wörter, regulärer Ausdruck, ungültiger Ausdruck', () => {
  const t = 'Der Weg, die Wege, unterwegs. Weg!';
  assert.equal(C.findMatches(t, 'weg').matches.length, 4);
  assert.equal(C.findMatches(t, 'weg', { wholeWord: true }).matches.length, 2);
  assert.equal(C.findMatches(t, 'Weg', { caseSensitive: true }).matches.length, 3);
  const re = C.findMatches(t, 'W(eg)e?', { regex: true });
  assert.equal(re.matches.length, 4); // inkl. «unterwegs»
  assert.equal(C.expandReplacement('[$1]', re.matches[0].groups, true), '[eg]');
  assert.equal(C.findMatches(t, '(', { regex: true }).error, 'Ungültiger regulärer Ausdruck');
  assert.equal(C.findMatches(t, 'x*', { regex: true }).matches.length, 0, 'leere Treffer erzeugen keine Endlosschleife');
});

test('Text, HTML und Markdown umwandeln', () => {
  const html = C.textToHtml('# Titel\n\nErster <Absatz> & so\nmit Umbruch\n\n* * *\n\n> Zitat');
  assert.equal(html, '<h2>Titel</h2><p>Erster &lt;Absatz&gt; &amp; so<br>mit Umbruch</p><hr class="scene"><blockquote>Zitat</blockquote>');
  assert.equal(C.htmlToText(html), 'Titel\n\nErster <Absatz> & so\nmit Umbruch\n\n* * *\n\nZitat');
  assert.equal(C.htmlToMarkdown('<p>Ein <em>kursives</em> und <strong>fettes</strong> Wort</p><h3>Unter</h3>'), 'Ein *kursives* und **fettes** Wort\n\n### Unter');
});

test('Prüfsumme ist stabil und unterscheidet Inhalte', () => {
  assert.equal(C.hash('abc'), C.hash('abc'));
  assert.notEqual(C.hash('abc'), C.hash('abd'));
  assert.equal(C.splitChunks('abcdef', 4).join(''), 'abcdef');
});

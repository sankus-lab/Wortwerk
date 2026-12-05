/* Wortwerk – Kernfunktionen ohne DOM-Abhängigkeit (im Browser und in Node testbar). */
(function (root) {
  'use strict';

  const SCHEMA = 1;
  const FILE_FORMAT = 'wortwerk-projekt';
  const INLINE_LIMIT = 180000; // Zeichen pro Datenbank-Dokument, unter der Grenze des Speichers
  const CHUNK = 100000;

  function uid(prefix) {
    let r = '';
    try {
      const a = new Uint32Array(2);
      (root.crypto || require('crypto').webcrypto).getRandomValues(a);
      r = a[0].toString(36) + a[1].toString(36);
    } catch (e) {
      r = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
    return (prefix || '') + Date.now().toString(36) + r.slice(0, 8);
  }

  /* FNV-1a, 32 Bit: Integritätsprüfsumme für gespeicherte Texte. */
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function decodeEntities(s) {
    return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
  }

  /* HTML des Editors -> reiner Text mit Leerzeilen zwischen Absätzen. */
  function htmlToText(html) {
    return decodeEntities(String(html || '')
      .replace(/<hr[^>]*>/gi, '\n\n* * *\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h1|h2|h3|blockquote|div|li)>/gi, '\n\n')
      .replace(/<[^>]+>/g, ''))
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* Reiner Text -> Editor-HTML (Absätze, Szenentrenner). */
  function textToHtml(text) {
    const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
    return blocks.map(b => b.trim()).filter(Boolean).map(b => {
      if (/^(\*\s*){3}$|^#{3}$|^~{3}$/.test(b)) return '<hr class="scene">';
      const h = b.match(/^(#{1,3})\s+(.*)$/);
      if (h && !b.includes('\n')) return '<h' + Math.min(3, h[1].length + 1) + '>' + escapeHtml(h[2]) + '</h' + Math.min(3, h[1].length + 1) + '>';
      if (/^>\s?/.test(b)) return '<blockquote>' + escapeHtml(b.replace(/^>\s?/gm, '')).replace(/\n/g, '<br>') + '</blockquote>';
      return '<p>' + escapeHtml(b).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  /* Editor-HTML -> Markdown. */
  function htmlToMarkdown(html) {
    let s = String(html || '');
    s = s.replace(/<hr[^>]*>/gi, '\n\n* * *\n\n')
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
      .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n')
      .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (m, t) => '\n\n' + t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?p[^>]*>/gi, '\n').trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n')
      .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
      .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
      .replace(/<br\s*\/?>/gi, '  \n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '');
    return decodeEntities(s).replace(/\n{3,}/g, '\n\n').trim();
  }

  function countWords(text) {
    const m = String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
    return m ? m.length : 0;
  }

  /* Schweizer Typografie: deterministisch, ohne KI. Verändert keine Wörter, nur Zeichen. */
  function swissTypography(text, opts) {
    const o = Object.assign({ eszett: true, quotes: true, spaces: true, dashes: true, ellipsis: true }, opts || {});
    let s = String(text);
    const changes = [];
    const count = (re, label) => { const m = s.match(re); if (m) changes.push({ label, n: m.length }); };
    if (o.eszett) {
      count(/ß/g, 'ß → ss');
      s = s.replace(/ß/g, 'ss').replace(/ẞ/g, 'SS');
    }
    if (o.quotes) {
      count(/["„“”]/g, 'Anführungszeichen → «»');
      // Doppelte Anführungszeichen: öffnend nach Anfang/Leerraum/Klammer, sonst schliessend
      s = s.replace(/„/g, '«').replace(/(^|[\s(\[{—–\-])["“”]/g, '$1«').replace(/["“”]/g, '»');
      count(/(^|[\s(«])['‚‘]/g, 'Einfache Anführungszeichen → ‹›');
      s = s.replace(/(^|[\s(\[«—–])['‚‘](?=\S)/g, '$1‹');
      // schliessendes einfaches Zeichen nur, wenn vorher ein ‹ offen ist (Apostrophe bleiben)
      let out = '', open = 0;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '‹') open++;
        if ((c === "'" || c === '’') && open > 0 && !/[\p{L}]/u.test(s[i + 1] || '')) { out += '›'; open--; continue; }
        out += c;
      }
      s = out;
    }
    if (o.ellipsis) { count(/\.\.\./g, 'Auslassungspunkte'); s = s.replace(/\.\.\./g, '…'); }
    if (o.dashes) { count(/ - /g, 'Gedankenstrich'); s = s.replace(/ - /g, ' – '); }
    if (o.spaces) {
      count(/ {2,}/g, 'Doppelte Leerzeichen');
      s = s.replace(/ {2,}/g, ' ');
      count(/ +([,.;:!?»›])/g, 'Leerzeichen vor Satzzeichen');
      s = s.replace(/ +([,.;:!?»›])/g, '$1').replace(/([«‹]) +/g, '$1');
    }
    return { text: s, changes };
  }

  /* Suche über reinen Text. Liefert [{start,end}]; wirft keine Ausnahmen bei ungültigem Regex. */
  function findMatches(text, query, opts) {
    const o = Object.assign({ regex: false, caseSensitive: false, wholeWord: false }, opts || {});
    if (!query) return { matches: [], error: null };
    let src = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (o.wholeWord) src = '(?<![\\p{L}\\p{N}])(?:' + src + ')(?![\\p{L}\\p{N}])';
    let re;
    try { re = new RegExp(src, 'gu' + (o.caseSensitive ? '' : 'i')); } catch (e) { return { matches: [], error: 'Ungültiger regulärer Ausdruck' }; }
    const matches = [];
    let m, guard = 0;
    while ((m = re.exec(text)) && guard++ < 100000) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      matches.push({ start: m.index, end: m.index + m[0].length, groups: m.slice(1) });
    }
    return { matches, error: null, re };
  }

  function expandReplacement(rep, groups, regex) {
    if (!regex) return rep;
    return rep.replace(/\$(\d)/g, (s, n) => groups[n - 1] !== undefined ? groups[n - 1] : '');
  }

  function splitChunks(str, size) {
    const n = size || CHUNK, out = [];
    for (let i = 0; i < str.length; i += n) out.push(str.slice(i, i + n));
    return out.length ? out : [''];
  }

  /* ---------- Projektdatei (Export/Import) und Migrationen ---------- */

  const MIGRATIONS = {
    // 0 -> 1: frühe Dateien ohne Schemafeld, Kapitel mit "text" statt "html"
    0: p => {
      p.chapters = (p.chapters || []).map(c => ({
        id: c.id || uid('c'), title: c.title || 'Ohne Titel', status: c.status || 'entwurf',
        html: c.html != null ? c.html : textToHtml(c.text || ''), notes: c.notes || ''
      }));
      p.notes = p.notes || [];
      p.meta = p.meta || { title: p.title || 'Unbenanntes Buch', author: p.author || '', subtitle: '' };
      p.schema = 1;
      return p;
    }
  };

  function migrateProjectFile(p) {
    if (!p || typeof p !== 'object') throw new Error('Keine gültige Projektdatei');
    let v = typeof p.schema === 'number' ? p.schema : 0;
    if (v > SCHEMA) throw new Error('Diese Datei stammt aus einer neueren Wortwerk-Version (Schema ' + v + ').');
    while (v < SCHEMA) { p = MIGRATIONS[v](p); v = p.schema; }
    return p;
  }

  /* Kommentare: am Text verankert über Zitat und Umfeld, nie im Manuskript-HTML selbst. */
  function cleanComments(list) {
    return (Array.isArray(list) ? list : []).filter(k => k && typeof k.quote === 'string' && k.quote && typeof k.text === 'string').slice(0, 2000).map(k => ({
      id: String(k.id || uid('k')).slice(0, 40), quote: k.quote.slice(0, 2000), before: String(k.before || '').slice(-60), after: String(k.after || '').slice(0, 60),
      text: k.text.slice(0, 5000), ts: +k.ts || 0, quelle: k.quelle === 'lektorat' ? 'lektorat' : 'autor', rolle: k.rolle ? String(k.rolle).slice(0, 40) : undefined
    }));
  }

  function buildProjectFile(meta, chapters, notes, memory, assets) {
    const body = {
      format: FILE_FORMAT, schema: SCHEMA, exported: new Date().toISOString(),
      meta: { title: meta.title, subtitle: meta.subtitle || '', author: meta.author || '', goal: meta.goal || 0, created: meta.created || null, stil: meta.stil || null, satz: meta.satz || null, geburtsjahr: meta.geburtsjahr || null, cover: meta.cover || null },
      chapters: chapters.map(c => Object.assign({ id: c.id, title: c.title, status: c.status || 'entwurf', html: c.html || '', notes: c.notes || '' }, c.kommentare && c.kommentare.length ? { kommentare: cleanComments(c.kommentare) } : {})),
      notes: (notes || []).map(n => ({ id: n.id, text: n.text, ts: n.ts, done: !!n.done })),
      memory: (memory || []).map(e => { const c = Object.assign({}, e); delete c.type; delete c.k; delete c.pid; return c; }),
      assets: assets || []
    };
    body.checksum = hash(JSON.stringify(body.chapters) + JSON.stringify(body.meta));
    return body;
  }

  function parseProjectFile(text) {
    let p;
    try { p = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist kein gültiges Wortwerk-Projekt (JSON fehlerhaft).'); }
    if (p && p.format && p.format !== FILE_FORMAT) throw new Error('Unbekanntes Dateiformat: ' + p.format);
    const warnings = [];
    if (p && p.checksum) {
      const sum = hash(JSON.stringify(p.chapters) + JSON.stringify(p.meta));
      if (sum !== p.checksum) warnings.push('Die Prüfsumme stimmt nicht: Die Datei wurde ausserhalb von Wortwerk verändert oder ist beschädigt. Bitte Inhalt prüfen.');
    }
    p = migrateProjectFile(p);
    if (!Array.isArray(p.chapters)) throw new Error('Die Datei enthält keine Kapitel.');
    return { project: p, warnings };
  }

  /* Rotierende Aufbewahrung: alle manuellen, letzte N automatische, je Tag eine Tagessicherung für D Tage. */
  function selectVersionsToPrune(versions, opts) {
    const o = Object.assign({ keepAuto: 30, keepDays: 14, now: Date.now() }, opts || {});
    const drop = [];
    const auto = versions.filter(v => v.kind === 'auto').sort((a, b) => b.ts - a.ts);
    auto.slice(o.keepAuto).forEach(v => drop.push(v));
    const daily = versions.filter(v => v.kind === 'daily');
    daily.forEach(v => { if (o.now - v.ts > o.keepDays * 864e5) drop.push(v); });
    return drop;
  }

  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const api = {
    cleanComments,
    SCHEMA, FILE_FORMAT, INLINE_LIMIT, CHUNK, uid, hash, escapeHtml, htmlToText, textToHtml, htmlToMarkdown,
    countWords, swissTypography, findMatches, expandReplacement, splitChunks, migrateProjectFile,
    buildProjectFile, parseProjectFile, selectVersionsToPrune, dayKey
  };
  root.WWCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

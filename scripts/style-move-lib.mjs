// SCRUM-236 / SCRUM-458: Hilfsfunktionen zum Umziehen von Komponenten-Styles in globale Stylesheets.
// Siehe angular/README.md, Abschnitt "Styles: global statt in der Komponente", und scripts/style-move.mjs.
//
// Kernidee: Angular (Emulated-Encapsulation) hängt an JEDEN Teil eines Selektors ein Attribut an
// (`ul a` → `ul[_ngcontent-x] a[_ngcontent-x]`, `:host` → `[_nghost-x]`). Global wird stattdessen einmal der
// Komponenten-Tag vorangestellt (`tk-x ul a`). Dadurch ändert sich die Spezifität ungleichmäßig: Regeln mit
// mehreren Teilen verlieren mehr. `findFlips` meldet Regelpaare, bei denen dadurch eine andere Regel gewinnt.

/** Teilt an Kommas/Kombinatoren auf oberster Ebene (nicht in Klammern, eckigen Klammern oder Anführungszeichen). */
export function splitTopLevel(text, isSeparator) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === '\\') { current += text[++i] ?? ''; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    const sep = depth === 0 ? isSeparator(text, i) : 0;
    if (sep) {
      parts.push(current);
      current = '';
      i += sep - 1;
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

export const splitList = (selector) => splitTopLevel(selector, (t, i) => (t[i] === ',' ? 1 : 0)).map((s) => s.trim()).filter(Boolean);

/** Zerlegt einen komplexen Selektor in Teile (Compounds) und Kombinatoren: ['ul', ' ', 'a']. */
export function splitCompounds(selector) {
  const tokens = [];
  const s = selector.trim().replace(/\s+/g, ' ').replace(/\s*([>+~])\s*/g, '$1');
  const raw = splitTopLevel(s, (t, i) => (t[i] === ' ' || t[i] === '>' || t[i] === '+' || t[i] === '~' ? 1 : 0));
  // splitTopLevel verliert die Kombinatoren; neu zählen.
  let pos = 0;
  raw.forEach((part, index) => {
    pos += part.length;
    tokens.push(part);
    if (index < raw.length - 1) {
      tokens.push(s[pos] === ' ' ? ' ' : s[pos]);
      pos += 1;
    }
  });
  return tokens;
}

/** Spezifität [a, b, c] eines komplexen Selektors (ohne Kommas). */
export function specificity(selector) {
  let a = 0, b = 0, c = 0;
  const add = ([x, y, z]) => { a += x; b += y; c += z; };
  const s = selector;
  for (let i = 0; i < s.length; ) {
    const ch = s[i];
    if (ch === ' ' || ch === '>' || ch === '+' || ch === '~' || ch === '*') { i++; continue; }
    if (ch === '#') { a++; i = skipIdent(s, i + 1); continue; }
    if (ch === '.') { b++; i = skipIdent(s, i + 1); continue; }
    if (ch === '[') { b++; i = skipBracket(s, i, '[', ']'); continue; }
    if (ch === ':') {
      const element = s[i + 1] === ':';
      const start = element ? i + 2 : i + 1;
      const end = skipIdent(s, start);
      const name = s.slice(start, end).toLowerCase();
      let args = null;
      let next = end;
      if (s[end] === '(') { next = skipBracket(s, end, '(', ')'); args = s.slice(end + 1, next - 1); }
      i = next;
      if (element || ['before', 'after', 'first-line', 'first-letter'].includes(name)) { c++; continue; }
      if (name === 'where') continue;
      if (['is', 'not', 'has', 'matches'].includes(name) && args !== null) {
        const max = splitList(args).map(specificity).sort(compareSpec).pop() ?? [0, 0, 0];
        add(max);
        continue;
      }
      if (['nth-child', 'nth-last-child'].includes(name) && args && / of /.test(args)) {
        b++;
        add(splitList(args.split(/ of /)[1]).map(specificity).sort(compareSpec).pop() ?? [0, 0, 0]);
        continue;
      }
      b++;
      continue;
    }
    // Typ-Selektor
    const end = skipIdent(s, i);
    if (end === i) { i++; continue; }
    c++;
    i = end;
  }
  return [a, b, c];
}

function skipIdent(s, i) {
  while (i < s.length && /[\w\-\\ -￿]/.test(s[i])) i += s[i] === '\\' ? 2 : 1;
  return i;
}

function skipBracket(s, i, open, close) {
  let depth = 0;
  let quote = null;
  for (; i < s.length; i++) {
    const ch = s[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === open) depth++;
    if (ch === close && --depth === 0) return i + 1;
  }
  return s.length;
}

export function compareSpec(x, y) {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const HOST_FN = /^:host\((.*)\)$/;

/** Zerlegt einen Compound mit :host / :host(...) / :host-context(...) am Anfang. */
function hostPart(compound) {
  if (compound.startsWith(':host-context(')) {
    const end = skipBracket(compound, ':host-context'.length, '(', ')');
    return { kind: 'context', arg: compound.slice(':host-context('.length, end - 1), rest: compound.slice(end) };
  }
  if (compound.startsWith(':host(')) {
    const end = skipBracket(compound, ':host'.length, '(', ')');
    return { kind: 'host', arg: compound.slice(':host('.length, end - 1), rest: compound.slice(end) };
  }
  if (compound.startsWith(':host') && !/^:host[\w-]/.test(compound)) return { kind: 'host', arg: '', rest: compound.slice(':host'.length) };
  return null;
}

/**
 * Wandelt einen Selektor (ohne Kommas) aus einer Komponenten-CSS in den globalen Selektor um.
 * `host` ist der Selektor des Komponenten-Elements (z. B. `tk-card` oder `.tk-button`).
 * Liefert { selectors: [...], before: Spezifität wie mit Emulated, isHost, warnings }.
 */
export function convertSelector(selector, host) {
  const warnings = [];
  const tokens = splitCompounds(selector);
  const before = [0, 0, 0];
  const addBefore = (spec) => { before[0] += spec[0]; before[1] += spec[1]; before[2] += spec[2]; };
  let deep = false;
  const out = [];
  let contextArg = null;
  let isHost = false;
  for (let i = 0; i < tokens.length; i += 2) {
    let compound = tokens[i];
    const combinator = i > 0 ? tokens[i - 1] : null;
    if (compound === '::ng-deep' || compound.startsWith('::ng-deep')) {
      warnings.push(`::ng-deep in „${selector}“ – Ergebnis prüfen`);
      deep = true;
      compound = compound.slice('::ng-deep'.length);
      if (!compound) continue;
    }
    const hp = hostPart(compound);
    if (hp) {
      if (hp.kind === 'context') {
        contextArg = hp.arg;
        warnings.push(`:host-context in „${selector}“ – Ergebnis prüfen`);
      }
      const inner = (hp.kind === 'host' ? hp.arg : '') + hp.rest;
      addBefore(specificity(inner));
      addBefore([0, 1, 0]);
      if (hp.kind === 'context') addBefore(specificity(hp.arg));
      out.push({ combinator, compound: `${host}${inner}`, host: true });
      isHost = i === tokens.length - 1;
      continue;
    }
    addBefore(specificity(compound));
    if (!deep) addBefore([0, 1, 0]); // [_ngcontent-x]
    out.push({ combinator, compound, host: false });
  }
  const join = (parts) => parts.map((p, index) => (index === 0 ? '' : p.combinator === ' ' ? ' ' : ` ${p.combinator} `) + p.compound).join('');
  let selectors;
  const startsWithHost = out[0]?.host;
  const startsGlobal = deep && !startsWithHost && tokens[0].startsWith('::ng-deep');
  if (startsGlobal) {
    selectors = [join(out)];
  } else if (startsWithHost) {
    selectors = [join(out)];
  } else {
    selectors = [join([{ combinator: null, compound: host, host: true }, ...out.map((p, index) => (index === 0 ? { ...p, combinator: ' ' } : p))])];
  }
  if (contextArg !== null) {
    // :host-context(X) passt, wenn ein Vorfahr (oder der Host selbst) X ist. Global nur „Vorfahr“, damit das Element vorn
    // bleibt (Wächtertest, SCRUM-461); trägt der Host selbst X, von Hand ergänzen (Warnung oben).
    selectors = selectors.map((s) => s.replace(host, `${host}:is(${contextArg} *)`));
  }
  if (/(^|[\s>+~])(html|body|:root)\b/.test(selector)) warnings.push(`„${selector}“ zielt auf html/body/:root – mit Emulated wirkungslos, prüfen`);
  return { selectors, before, isHost, warnings };
}

/** Rechtester Compound für die Frage „können zwei Regeln dasselbe Element treffen?“. */
function rightmost(selector) {
  const tokens = splitCompounds(selector);
  const last = tokens[tokens.length - 1];
  const tag = /^[a-z][\w-]*/i.exec(last)?.[0]?.toLowerCase() ?? null;
  const pseudoElement = /::?(before|after|backdrop|placeholder|marker|selection|first-line|first-letter|-webkit-[\w-]+|-moz-[\w-]+)\b/.exec(last)?.[1] ?? null;
  return { tag, pseudoElement };
}

function propsOverlap(a, b) {
  return a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
}

/**
 * Sucht Regelpaare derselben Datei, deren Gewinner sich durch den Umzug ändert (Spezifität vorher/nachher).
 * `rules`: [{ selector (alt), selectorNew, before, after, isHost, props: [...] }] in Quelltext-Reihenfolge.
 */
export function findFlips(rules) {
  const flips = [];
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      const x = rules[i];
      const y = rules[j];
      if (x.isHost !== y.isHost) continue;
      const rx = rightmost(x.selectorNew);
      const ry = rightmost(y.selectorNew);
      if (rx.pseudoElement !== ry.pseudoElement) continue;
      if (!x.isHost && rx.tag && ry.tag && rx.tag !== ry.tag) continue;
      const props = x.props.filter((p) => y.props.some((q) => propsOverlap(p, q)));
      if (!props.length) continue;
      const winnerBefore = compareSpec(x.before, y.before) > 0 ? 'x' : 'y';
      const winnerAfter = compareSpec(x.after, y.after) > 0 ? 'x' : 'y';
      if (winnerBefore !== winnerAfter) {
        flips.push({ first: x.selector, second: y.selector, props, winnerBefore: winnerBefore === 'x' ? x.selector : y.selector });
      }
    }
  }
  return flips;
}

// Inline-Styles `styles: …` in Template-Strings, einfachen oder doppelten Anführungszeichen (auch als Array).
// Der Inhalt ist ein JS-String-Literal: Escapes (`\'`, `\"`, `\\`, …) werden wie in JS aufgelöst.
const STYLES_ENTRY_SOURCE = String.raw`\bstyles:\s*(?:\[\s*)?(?:` + [
  String.raw`\x60((?:\\[\s\S]|[^\x60\\])*)\x60`,
  String.raw`'((?:\\[\s\S]|[^'\\])*)'`,
  String.raw`"((?:\\[\s\S]|[^"\\])*)"`,
].join('|') + String.raw`)\s*\]?`;

/** Ganzer Eintrag `styles: …` mit Komma und Zeilenende (für das Entfernen aus der Komponenten-Datei). */
const STYLES_LINE = new RegExp(String.raw`^\s*` + STYLES_ENTRY_SOURCE + String.raw`,?\n`, 'm');

/** Liefert den CSS-Text des Inline-Styles einer Komponenten-Datei oder null. */
export function findInlineStyles(text) {
  const m = new RegExp(STYLES_ENTRY_SOURCE).exec(text);
  if (!m) return null;
  const raw = m[1] ?? m[2] ?? m[3];
  return { css: raw.replace(/\\([\s\S])/g, (_, ch) => ({ n: '\n', t: '\t', r: '\r' })[ch] ?? ch) };
}

/** Entfernt den Eintrag `styles: …` samt Komma und Zeilenende aus dem Text der Komponenten-Datei. */
export function removeInlineStyles(text) {
  return text.replace(STYLES_LINE, '');
}

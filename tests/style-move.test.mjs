// SCRUM-458: Umzugswerkzeug für Komponenten-Styles (scripts/style-move-lib.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertSelector, findFlips, findInlineStyles, removeInlineStyles, specificity, splitList } from '../scripts/style-move-lib.mjs';

test('Spezifität wie im Browser', () => {
  assert.deepEqual(specificity('ul a.active'), [0, 1, 2]);
  assert.deepEqual(specificity("input[role='switch']:checked::after"), [0, 2, 2]);
  assert.deepEqual(specificity(':is(button, a).tk-button[data-size="sm"]'), [0, 2, 1]);
  assert.deepEqual(specificity(':where(.a) #b > p'), [1, 0, 1]);
  assert.deepEqual(specificity(':not(.a, #b) p'), [1, 0, 1]);
});

test(':host und Selektoren werden mit dem Komponenten-Element begonnen', () => {
  assert.deepEqual(convertSelector(':host', 'tk-card').selectors, ['tk-card']);
  assert.deepEqual(convertSelector(":host([data-tone='red'])", 'tk-chip').selectors, ["tk-chip[data-tone='red']"]);
  assert.deepEqual(convertSelector(":host([data-icon='more']) svg", 'tk-icon').selectors, ["tk-icon[data-icon='more'] svg"]);
  assert.deepEqual(convertSelector('li + li', 'tk-x').selectors, ['tk-x li + li']);
  assert.deepEqual(convertSelector('.a>.b', 'tk-x').selectors, ['tk-x .a > .b']);
  assert.deepEqual(convertSelector(':host ::ng-deep .y', 'tk-x').selectors, ['tk-x .y']);
  assert.deepEqual(convertSelector(':host-context(.dark) .x', 'tk-x').selectors, ['tk-x:is(.dark *) .x']);
  assert.deepEqual(splitList(':is(a, b) c, d'), [':is(a, b) c', 'd']);
});

test('Spezifität vorher entspricht der Emulated-Encapsulation (ein Attribut je Teil)', () => {
  assert.deepEqual(convertSelector(':host', 'tk-x').before, [0, 1, 0]);
  assert.deepEqual(convertSelector('ul a', 'tk-x').before, [0, 2, 2]);
  assert.deepEqual(convertSelector(":host([data-tone='red'])", 'tk-x').before, [0, 2, 0]);
  assert.deepEqual(convertSelector('dialog::backdrop', 'tk-x').before, [0, 1, 2]);
});

test('meldet Regelpaare, bei denen nach dem Umzug die andere Regel gewinnt (Seitenleiste: ul a vs. .danger)', () => {
  const rule = (selector, props) => {
    const c = convertSelector(selector, 'tk-sidebar');
    return { selector, selectorNew: c.selectors[0], before: c.before, after: specificity(c.selectors[0]), isHost: c.isHost, props };
  };
  const flips = findFlips([rule('ul a', ['color']), rule('.danger', ['color']), rule('.logo', ['width'])]);
  assert.equal(flips.length, 1);
  assert.equal(flips[0].winnerBefore, 'ul a');
  assert.deepEqual(findFlips([rule('ul a', ['color']), rule('ul a.active', ['color'])]), []);
  assert.equal(findFlips([rule('div span', ['margin-top']), rule('.x', ['margin'])]).length, 1, 'Kurz- und Langform überschneiden sich');
  assert.deepEqual(findFlips([rule('svg', ['fill']), rule('.x', ['fill'])]), [], 'gleiche Teilezahl: kein Wechsel');
  assert.deepEqual(findFlips([rule(':host', ['color']), rule('.x', ['color'])]), [], 'Host und Inneres treffen nie dasselbe Element');
});

test('Inline-styles in Template-Strings, einfachen und doppelten Anführungszeichen werden erkannt', () => {
  assert.equal(findInlineStyles('styles: [`b { color: blue }`]').css, 'b { color: blue }');
  assert.equal(findInlineStyles("  styles: 'tk-x { color: red; }',\n").css, 'tk-x { color: red; }');
  assert.equal(findInlineStyles('styles: "a[title=\\"x\\"] { color: red }"').css, 'a[title="x"] { color: red }');
  assert.equal(findInlineStyles("styles: ['a::after { content: \\'\\\\201C\\'; }']").css, "a::after { content: '\\201C'; }");
  assert.equal(findInlineStyles("templateUrl: 'x.html'"), null);
});

test('Inline-styles werden samt Eintrag aus der Komponente entfernt (auch bei Anführungszeichen)', () => {
  const ts = "@Component({\n  selector: 'tk-premium-gate',\n  styles: 'tk-premium-gate { display: block; }',\n  template: '',\n})";
  assert.equal(removeInlineStyles(ts), "@Component({\n  selector: 'tk-premium-gate',\n  template: '',\n})");
  const dq = '@Component({\n  styles: "a[t=\\"x\\"] { }",\n  template: "",\n})';
  assert.equal(removeInlineStyles(dq), '@Component({\n  template: "",\n})');
  const bt = '@Component({\n  styles: [`b { }`],\n  template: ``,\n})';
  assert.equal(removeInlineStyles(bt), '@Component({\n  template: ``,\n})');
});

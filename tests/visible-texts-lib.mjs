// Sammelt die sichtbaren Texte der App (SCRUM-339) für den Wächter-Test `visible-texts.test.mjs`.
// Vorlagen (.html und `template:` in .ts) liest der Angular-Compiler, den übrigen Code der TypeScript-Compiler –
// so zählen Kommentare, Klassennamen und Importpfade nicht mit, Texte in Ausdrücken ({{ a ? 'x' : 'y' }}) aber schon.
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const angularRequire = createRequire(new URL("../angular/package.json", import.meta.url));
const ts = angularRequire("typescript");
const ng = await import(pathToFileURL(angularRequire.resolve("@angular/compiler")).href);

/** Attribute und Eingaben, deren Wert niemand liest (Technik, Gestaltung, Verweise). */
const HIDDEN_ATTRIBUTE = /^(id|class|accept|type|name|for|href|src|routerLink|routerLinkActive|role|variant|size|icon|kind|tone|autocomplete|inputmode|enterkeyhint|pattern|value|step|min|max|rel|target|style|data-.*|aria-(labelledby|describedby|controls|live|current|haspopup|hidden|expanded|pressed|selected|checked|invalid|modal|sort|atomic|busy)|headingId|formControlName|d|viewBox|fill|stroke.*|transform|points)$/;

/**
 * Texte einer Vorlage: `{ text, line, button, closed }`. `button` = steht auf einem Knopf oder einem als Knopf gestalteten
 * Link; `closed` = steht zugeklappt hinter dem Info-Knopf oder in einem aufklappbaren Bereich.
 */
export function templateTexts(html, url = "vorlage.html", lineOffset = 0) {
  const parsed = ng.parseTemplate(html, url, { preserveWhitespaces: false });
  if (parsed.errors?.length) throw new Error(`${url}: ${parsed.errors[0]}`);
  const found = [];
  let closed = false;
  const add = (text, span, button) => {
    const clean = String(text).replace(/\s+/g, " ").trim();
    if (/\p{L}|\+/u.test(clean)) found.push({ text: clean, line: (span?.start?.line ?? 0) + 1 + lineOffset, button, closed });
  };
  // Literale in Ausdrücken; Vergleiche (`tab() === 'week'`) und Schlüssel (`map['x']`) sind keine Texte.
  const literals = (ast, span, button) => {
    const seen = new Set();
    const visit = (node) => {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      seen.add(node);
      if (node instanceof ng.Interpolation) {
        const text = node.strings.reduce((all, part, i) => all + part + (i < node.expressions.length ? "…" : ""), "");
        add(text, span, button);
        node.expressions.forEach(visit);
        return;
      }
      if (node instanceof ng.TemplateLiteral) {
        add(node.elements.map((part) => part.text).join("…"), span, button);
        node.expressions.forEach(visit);
        return;
      }
      if (node instanceof ng.LiteralPrimitive) {
        if (typeof node.value === "string") add(node.value, span, button);
        return;
      }
      if (node instanceof ng.KeyedRead) return visit(node.receiver);
      if (node instanceof ng.Binary && /^[=!]==?$/.test(node.operation)) return;
      for (const [key, value] of Object.entries(node)) {
        if (/span/i.test(key)) continue;
        if (Array.isArray(value)) value.forEach(visit);
        else if (value instanceof ng.AST) visit(value);
      }
    };
    visit(ast);
  };
  const walk = (node, button) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((entry) => walk(entry, button));
    if (node instanceof ng.TmplAstText) return add(node.value, node.sourceSpan, button);
    if (node instanceof ng.TmplAstBoundText) return literals(node.value, node.sourceSpan, button);
    if (node instanceof ng.TmplAstElement || node instanceof ng.TmplAstTemplate) {
      if (["svg", "tk-icon", "style"].includes(node.name)) return;
      const attributes = node.attributes ?? [];
      const isButton = button || node.name === "button" || attributes.some((entry) => entry.name === "tkButton");
      for (const entry of attributes) if (!HIDDEN_ATTRIBUTE.test(entry.name)) add(entry.value, entry.sourceSpan, isButton && /label$/.test(entry.name));
      for (const entry of node.inputs ?? []) if (!HIDDEN_ATTRIBUTE.test(entry.name)) literals(entry.value, entry.sourceSpan, false);
      const outer = closed;
      closed ||= ["tk-info", "tk-disclosure", "details"].includes(node.name);
      walk(node.children, isButton);
      closed = outer;
      return;
    }
    // Blöcke (@if, @for, @switch, @defer, @let) und <ng-content> mit Ersatzinhalt
    for (const key of ["branches", "cases", "groups", "children", "empty", "placeholder", "loading", "error"]) walk(node[key], button);
    if (node instanceof ng.TmplAstLetDeclaration) literals(node.value, node.sourceSpan, button);
  };
  walk(parsed.nodes, false);
  return found;
}

/** Texte einer .ts-Datei samt ihrer `template:`-Vorlagen. Meldungen nur für Entwickler (`console`, `throw new Error`) zählen nicht. */
export function codeTexts(code, url = "code.ts") {
  const source = ts.createSourceFile(url, code, ts.ScriptTarget.Latest, true);
  const found = [];
  const line = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line;
  const add = (node, text) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (/\p{L}/u.test(clean)) found.push({ text: clean, line: line(node) + 1, button: false, closed: false });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(source);
      if (name === "template" && ts.isStringLiteralLike(node.initializer)) {
        found.push(...templateTexts(node.initializer.text, url, line(node.initializer)));
        return;
      }
      if (["selector", "styles", "styleUrl", "templateUrl", "host"].includes(name)) return;
      return visit(node.initializer);
    }
    if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText(source))) return;
    if (ts.isNewExpression(node) && node.expression.getText(source) === "Error") return;
    if (ts.isElementAccessExpression(node)) return visit(node.expression);
    if (ts.isBinaryExpression(node) && /^[=!]==?$/.test(node.operatorToken.getText(source))) return;
    if (ts.isStringLiteralLike(node)) return add(node, node.text);
    if (ts.isTemplateExpression(node)) {
      add(node, node.head.text + node.templateSpans.map((span) => `…${span.literal.text}`).join(""));
      node.templateSpans.forEach((span) => visit(span.expression));
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Alle Texte unter `angular/src/app` (ohne Tests und Test-Attrappen). */
export async function visibleTexts(base = "angular/src/app") {
  const names = (await readdir(root + base, { recursive: true })).filter((name) => /\.(html|ts)$/.test(name) && !/\.spec\.ts$|(^|\/)testing\//.test(name)).sort();
  const all = await Promise.all(names.map(async (name) => {
    const content = await readFile(`${root}${base}/${name}`, "utf8");
    return (name.endsWith(".html") ? templateTexts : codeTexts)(content, name).map((entry) => ({ file: name, ...entry }));
  }));
  return all.flat();
}

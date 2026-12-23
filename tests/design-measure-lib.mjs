// Messungen im Browser zu den Design-Grundwerten (SCRUM-313). `measureDesign` läuft über page.evaluate in der Seite und
// liefert Klartext-Befunde: zu kleine Schrift, zu schwacher Kontrast, Karte in Karte, abgeschnittener oder überlappender Text.

/* global document, getComputedStyle, NodeFilter */
export function measureDesign({ checks }) {
  const found = new Map();
  const add = (kind, el, text) => {
    const name = el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + el.getAttribute('class').trim().split(/\s+/).join('.') : '');
    const host = el.closest(':is([class], [data-testid])')?.parentElement?.closest('*')?.tagName.toLowerCase();
    found.set(`${kind}: ${name} (in ${host}) ${text}`, true);
  };
  const parse = (value) => {
    const m = value.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [r, g, b, a];
    }
    const s = value.match(/^color\(srgb ([^)]+)\)$/); // color-mix()
    if (s) {
      const [r, g, b, a = 1] = s[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return [r * 255, g * 255, b * 255, a];
    }
    return null;
  };
  const over = (top, below) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);
  const luminance = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** Hintergrund hinter einem Element; null, wenn ein Verlauf oder Bild darunterliegt (dort ist kein Einzelwert messbar). */
  const backdrop = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return null;
      const color = parse(style.backgroundColor);
      if (color && color[3] > 0) layers.push(color);
      if (color && color[3] === 1) break;
      if (node.tagName === 'DIALOG' && !layers.length) continue;
    }
    if (!layers.length || layers.at(-1)[3] !== 1) layers.push(parse(getComputedStyle(document.body).backgroundColor));
    return layers.reverse().reduce((below, top) => over(top, below));
  };
  /** Nur für Vorleseprogramme: auf 1 px beschnitten (.tk-sr-only, Tabellenköpfe der Kartenansicht). */
  const clipped = (el) => {
    for (let node = el; node; node = node.parentElement) if (getComputedStyle(node).clip !== 'auto') return true;
    return false;
  };
  const visible = (el) => !clipped(el) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) && !el.closest('#tk-splash');
  const disabled = (el) => !!el.closest(':disabled, [aria-disabled="true"]') || !!el.closest('label')?.querySelector(':disabled');
  const floating = (el) => {
    for (let node = el; node; node = node.parentElement) if (/fixed|sticky/.test(getComputedStyle(node).position)) return true;
    return false;
  };

  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!node.textContent.trim() || !el || /^(SCRIPT|STYLE|OPTION|TITLE|DESC)$/i.test(el.tagName) || !visible(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (rects.length) texts.push({ el, text: node.textContent.trim().slice(0, 40), rects });
  }
  for (const field of document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]), select, textarea')) {
    if (visible(field)) texts.push({ el: field, text: `Feld ${field.name || field.id || ''}`, rects: [] });
  }

  if (checks.includes('schrift')) {
    for (const { el, text } of texts) {
      let size = parseFloat(getComputedStyle(el).fontSize);
      // Diagramme: Schrift wächst und schrumpft mit der Zeichnung.
      if (el.ownerSVGElement) size *= Math.hypot(el.getScreenCTM().a, el.getScreenCTM().b);
      if (size < 11.9) add('Schrift unter 12 px', el, `„${text}“ ${size.toFixed(1)} px`);
    }
  }

  if (checks.includes('ziffern')) {
    for (const { el, text } of texts) {
      if (/^[+−-]?\d+(,\d+)?( ?%)?$/.test(text.trim()) && !getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')) add('Zahl ohne gleich breite Ziffern', el, `„${text}“`);
    }
  }

  if (checks.includes('kontrast')) {
    for (const { el, text } of texts) {
      if (disabled(el)) continue;
      const below = backdrop(el);
      const style = getComputedStyle(el);
      const color = parse(el.ownerSVGElement ? style.fill : style.color);
      if (!below || !color) continue;
      for (let node = el; node; node = node.parentElement) color[3] *= Number(getComputedStyle(node).opacity);
      const ratio = contrast(over(color, below), below);
      if (ratio < 4.5) add('Kontrast unter 4,5', el, `„${text}“ ${ratio.toFixed(2)} (${style.color} auf ${below.slice(0, 3).map(Math.round)})`);
    }
    for (const el of document.querySelectorAll('button, a.tk-button, input, select, textarea, [role="switch"]')) {
      if (!visible(el) || disabled(el)) continue;
      // Beim Schalter ist das Element nur die Tippfläche, die sichtbare Bahn mit dem Rahmen ist ::before (SCRUM-314).
      const style = getComputedStyle(el, el.matches('[role="switch"]') ? '::before' : undefined);
      const around = el.parentElement && backdrop(el.parentElement);
      if (!around || style.appearance === 'auto' || parseFloat(style.borderTopWidth) === 0 || style.borderTopStyle === 'none') continue;
      const line = parse(style.borderTopColor);
      const fill = parse(style.backgroundColor);
      if (!line || (line[3] === 0 && (!fill || fill[3] === 0))) continue;
      const best = Math.max(contrast(over(line, around), around), fill ? contrast(over(fill, around), around) : 0);
      if (best < 3) add('Rahmen unter 3', el, `${best.toFixed(2)} (${style.borderTopColor})`);
    }
  }

  if (checks.includes('flaechen')) {
    const boxed = (el) => {
      const style = getComputedStyle(el);
      const sides = ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(style[`border${s}Width`]) > 0 && style[`border${s}Style`] !== 'none');
      const fill = parse(style.backgroundColor);
      const neutral = fill && fill[3] > 0 && Math.max(...fill.slice(0, 3)) - Math.min(...fill.slice(0, 3)) < 12;
      const radius = parseFloat(style.borderTopLeftRadius);
      return radius >= 8 && (sides || style.boxShadow !== 'none' || neutral);
    };
    const cards = [...document.querySelectorAll('main *')].filter((el) => visible(el) && getComputedStyle(el).boxShadow !== 'none' && parse(getComputedStyle(el).backgroundColor)?.[3] === 1 && !el.closest('button, a, label, input, [role="tablist"]'));
    for (const card of cards) {
      for (const el of card.querySelectorAll('*')) {
        const box = el.getBoundingClientRect();
        if (box.width < 120 || box.height < 40 || !visible(el) || el.closest('button, a, label, input, select, textarea, svg, dialog, [role="tablist"], [role="radiogroup"], [role="group"], .chip') || el.querySelector(':scope > input')) continue;
        if (boxed(el)) add('Karte in Karte', el, `${Math.round(box.width)}×${Math.round(box.height)}`);
      }
      const style = getComputedStyle(card);
      const inner = card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (document.documentElement.clientWidth === 390 && card.clientWidth > 300 && inner < 326) add('Karteninhalt unter 326 px', card, `${inner} px`);
    }
  }

  if (checks.includes('text')) {
    for (const { el, text, rects } of texts) {
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        if (/auto|scroll/.test(style.overflowX + style.overflowY)) break;
        const box = node.getBoundingClientRect();
        if (rects.some((r) => r.right > box.right + 1.5 || r.left < box.left - 1.5 || r.bottom > box.bottom + r.height / 3 || r.top < box.top - r.height / 3)) add('Text abgeschnitten', node, `„${text}“`);
        break;
      }
      const control = el.closest('button, a.tk-button, .badge, .chip, .pill, .tag, tk-chip');
      if (control && !el.closest('svg')) {
        const box = control.getBoundingClientRect();
        if (rects.some((r) => r.right > box.right + 1 || r.left < box.left - 1 || r.bottom > box.bottom + 3 || r.top < box.top - 3)) add('Text läuft aus dem Knopf/Schild', control, `„${text}“`);
      }
    }
    // Auswahlfelder schneiden den gewählten Text ohne Umbruch ab; ohne eigenen Pfeil braucht der des Browsers etwa 1em.
    const pen = document.createElement('canvas').getContext('2d');
    for (const select of document.querySelectorAll('select')) {
      const style = getComputedStyle(select);
      if (!select.offsetWidth || !select.selectedOptions.length) continue;
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (style.appearance === 'none' ? 0 : parseFloat(style.fontSize));
      const need = pen.measureText(select.selectedOptions[0].text).width;
      if (need > room + 1) add('Auswahl abgeschnitten', select, `„${select.selectedOptions[0].text}“ ${Math.round(need)} > ${Math.round(room)} px`);
    }
    // Überlappung: Zeilenkästen verschiedener Texte. Schwebende Leisten und Zeichnungen liegen absichtlich über anderem.
    const shown = (el, r) => {
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const box = node.getBoundingClientRect();
        if (getComputedStyle(node).overflowY !== 'visible' && (r.top >= box.bottom - 2 || r.bottom <= box.top + 2)) return false;
      }
      return true;
    };
    const boxes = texts.filter(({ el }) => !el.closest('svg, .pitch, .marker, dialog:not([open])') && !floating(el)).flatMap(({ el, text, rects }) => rects.filter((r) => shown(el, r)).map((r) => ({ el, text, r, trim: r.height * 0.22 })));
    boxes.sort((a, b) => a.r.top - b.r.top);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length && boxes[j].r.top < boxes[i].r.bottom; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.el === b.el || a.r.left >= b.r.right - 1 || b.r.left >= a.r.right - 1) continue;
        if (a.r.bottom - a.trim > b.r.top + b.trim && b.r.bottom - b.trim > a.r.top + a.trim) add('Texte überlappen', a.el, `„${a.text}“ und „${b.text}“`);
      }
    }
  }
  return [...found.keys()];
}

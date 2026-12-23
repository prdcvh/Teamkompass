const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function luminance(hex: string): number | null {
  const parts = HEX.exec(hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex);
  if (!parts) return null;
  const [r, g, b] = parts.slice(1).map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrastverhältnis zweier Hex-Farben nach WCAG (1 bis 21); `null`, wenn eine Angabe keine Hex-Farbe ist. */
export function contrastRatio(front: string, back: string): number | null {
  const a = luminance(front);
  const b = luminance(back);
  if (a === null || b === null) return null;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

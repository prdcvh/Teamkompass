/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Kleidungsgrafik: Farben (SCRUM-430)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/ui/clothing/clothing.css'), 'utf8');
  const fillOf = (selector: string) => css.match(new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*fill:\\s*([^;]+);`))?.[1].trim();

  it('Oberteil ist in Vereinsrot (Design-Token), nicht mehr in Blau', () => {
    expect(fillOf('tk-clothing .top')).toBe('var(--tk-red)');
    expect(fillOf('tk-clothing .top.thick')).toBe('var(--tk-red)');
  });

  it('Mütze und Handschuhe bleiben unverändert', () => {
    expect(fillOf('tk-clothing .hat')).toBe('var(--tk-red)');
  });
});

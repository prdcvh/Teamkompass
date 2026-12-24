import { NO_INITIALS, playerInitials } from './initials';

describe('playerInitials (SCRUM-488)', () => {
  it.each([
    ['Max Müller', 'MaMül'],
    ['Änne Öztürk', 'ÄnÖzt'],
    ['MAX MÜLLER', 'MaMül'],
    ['max müller', 'MaMül'],
    ['  Max \t  Müller  ', 'MaMül'],
    ['Max Müller'.normalize('NFD'), 'MaMül'],
  ])('„%s“ → „%s“ (Umlaute, Groß-/Kleinschreibung, Leerzeichen)', (name, expected) => {
    expect(playerInitials(name)).toBe(expected);
  });

  it.each([
    ['Jean-Luc Meyer-Schulz', 'JeMey'],
    ['Li-Na Wu', 'LiWu'],
    ['Anna Maria Schmidt', 'AnSch'],
    ["Liam O'Neil", 'LiOne'],
  ])('„%s“ → „%s“ (Bindestrich- und Doppelnamen)', (name, expected) => {
    expect(playerInitials(name)).toBe(expected);
  });

  it.each([
    ['Max von Müller', 'MaMül'],
    ['Jan van der Berg', 'JaBer'],
    ['Ana da Silva', 'AnSil'],
    ['Luis de la Cruz', 'LuCru'],
    ['Max Müller Jr.', 'MaMül'],
    ['Max (Maxi) Müller', 'MaMül'],
    ['Max Müller (TW)', 'MaMül'],
  ])('„%s“ → „%s“ (Zusätze)', (name, expected) => {
    expect(playerInitials(name)).toBe(expected);
  });

  it.each([
    ['Max', 'Ma'],
    ['Bo Li', 'BoLi'],
    ['A B', 'AB'],
    ['X', 'X'],
    ['Max M.', 'MaM'],
    ['Max 2', 'Ma'],
  ])('„%s“ → „%s“ (ein Name, sehr kurze Namen)', (name, expected) => {
    expect(playerInitials(name)).toBe(expected);
  });

  it.each(['', '   ', '7', '?!'])('„%s“ ohne Buchstaben → neutrales Zeichen', (name) => {
    expect(playerInitials(name)).toBe(NO_INITIALS);
  });
});

import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PlayerInitials } from '../player-initials/player-initials';
import { Status } from '../status/status';
import { Switch } from '../switch/switch';
import { ListRow } from './list-row';

@Component({
  imports: [ListRow, PlayerInitials, Status, Switch],
  template: `
    <a tkRow href="/x" note="Mittelfeld" [number]="8" value="2,1">Max Muster</a>
    <button tkRow icon="user" error="Nicht gespeichert" note="Sturm">Ben <tk-status label="Verletzt" /></button>
    <label tkRow>Darkmode <input tkSwitch /></label>
    <div tkRow [number]="0">Nur Anzeige</div>
    <button tkRow [danger]="true" [arrow]="false">Abmelden</button>
    <button tkRow note="#8 · ZM"><tk-player-initials name="Max Muster" />Max Muster<tk-status pill label="Fit" /></button>
  `,
})
class Host {}

describe('Listenzeile (SCRUM-314)', () => {
  async function rows(): Promise<HTMLElement[]> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[tkRow]')];
  }
  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim();

  it('liest sich als ein Satz: Nummer, Titel, Nebentext, Wert', async () => {
    expect(text((await rows())[0])).toBe('8 Max Muster Mittelfeld 2,1');
  });

  it('Links und Knöpfe haben einen Pfeil, Schalter- und Anzeigezeilen nicht', async () => {
    expect((await rows()).map((row) => !!row.querySelector('.arrow'))).toEqual([true, true, false, false, false, true]);
  });

  it('ein Fehler ersetzt den Nebentext, Status steht rechts neben dem Titel', async () => {
    const row = (await rows())[1];
    expect(row.querySelector('.note.error')?.textContent).toBe('Nicht gespeichert');
    expect(text(row.querySelector('.label')!)).toBe('Ben');
    expect(row.querySelector(':scope > tk-status')).not.toBeNull();
    expect(row.getAttribute('type')).toBe('button');
  });

  it('eine Beschriftungszeile schaltet ihren Schalter', async () => {
    const row = (await rows())[2];
    row.querySelector<HTMLElement>('.label')!.click();
    expect(row.querySelector('input')!.checked).toBe(true);
  });

  it('zeigt auch die Nummer 0 und markiert zerstörende Zeilen', async () => {
    const all = await rows();
    expect(all[3].querySelector('.lead')?.textContent).toBe('0');
    expect(all[4].dataset['tone']).toBe('danger');
  });

  it('Spielerzeile: Kürzel vorn (nicht vorgelesen), Status als Schild rechts (SCRUM-487)', async () => {
    const row = (await rows())[5];
    expect([...row.children].map((el) => el.tagName)).toEqual(['TK-PLAYER-INITIALS', 'SPAN', 'TK-STATUS', 'TK-ICON']);
    expect(row.firstElementChild!.getAttribute('aria-hidden')).toBe('true');
    expect(text(row.querySelector('.label')!)).toBe('Max Muster');
    expect(row.querySelector('tk-status')!.hasAttribute('data-pill')).toBe(true);
  });
});

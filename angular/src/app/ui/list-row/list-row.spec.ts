import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Status } from '../status/status';
import { Switch } from '../switch/switch';
import { ListRow } from './list-row';

@Component({
  imports: [ListRow, Status, Switch],
  template: `
    <a tkRow href="/x" note="Mittelfeld" [number]="8" value="2,1">Max Muster</a>
    <button tkRow icon="user" error="Nicht gespeichert" note="Sturm">Ben <tk-status label="Verletzt" /></button>
    <label tkRow>Darkmode <input tkSwitch /></label>
    <div tkRow [number]="0">Nur Anzeige</div>
    <button tkRow [danger]="true" [arrow]="false">Abmelden</button>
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
    expect((await rows()).map((row) => !!row.querySelector('.arrow'))).toEqual([true, true, false, false, false]);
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
});

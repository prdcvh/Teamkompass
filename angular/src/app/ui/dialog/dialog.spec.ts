import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Dialog } from './dialog';

// Bewegung, Ziehen, Tastatur und Rückfrage prüft tests/sheet-checks.mjs im echten Browser; hier geht es um den Vertrag
// mit dem Aufrufer: `open` gehört ihm, der Dialog meldet nur `closed`.
@Component({
  imports: [Dialog],
  template: `<tk-dialog title="Titel" [open]="open()" (closed)="onClosed()"><input type="file" /></tk-dialog>`,
})
class Host {
  readonly open = signal(false);
  accept = true;
  closes = 0;

  onClosed(): void {
    this.closes++;
    if (this.accept) this.open.set(false);
  }
}

/** jsdom kennt `showModal`/`close` je nach Version nicht; hier zählt nur das Attribut `open`. */
function fakeNativeDialog(dialog: HTMLDialogElement): void {
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => dialog.removeAttribute('open');
}

describe('Dialog: Vertrag mit dem Aufrufer (SCRUM-316)', () => {
  let fixture: ComponentFixture<Host>;
  let dialog: HTMLDialogElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    fakeNativeDialog(dialog);
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
  });

  it('öffnet und schließt mit `open` und bleibt offen, wenn der Aufrufer ablehnt', async () => {
    expect(dialog.open).toBe(true);
    fixture.componentInstance.accept = false;
    dialog.querySelector<HTMLButtonElement>('.close')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.closes).toBe(1);
    expect(dialog.open).toBe(true);
    fixture.componentInstance.accept = true;
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
  });

  it('bleibt offen, wenn nur die Dateiauswahl abgebrochen wird', () => {
    dialog.querySelector('input')!.dispatchEvent(new Event('cancel', { bubbles: true }));
    expect(fixture.componentInstance.closes).toBe(0);
  });

  it('meldet es, wenn der Browser den Dialog von sich aus schließt', async () => {
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
    await fixture.whenStable();
    expect(fixture.componentInstance.closes).toBe(1);
    expect(fixture.componentInstance.open()).toBe(false);

    fixture.componentInstance.accept = false;
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
    await fixture.whenStable();
    expect(dialog.open).toBe(true);
  });

  /** Drücken auf `from`, Loslassen auf `to`; der Browser meldet den Klick dann am gemeinsamen Elternelement. */
  function mouse(from: Element, to: Element): void {
    from.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    to.dispatchEvent(new Event('pointerup', { bubbles: true }));
    (from === to ? from : dialog).dispatchEvent(new Event('click', { bubbles: true }));
  }

  it('schließt neben dem Fenster nur, wenn dort gedrückt und losgelassen wird (SCRUM-529)', () => {
    fixture.componentInstance.accept = false;
    const field = dialog.querySelector('input')!;
    mouse(field, dialog);
    mouse(dialog, field);
    mouse(field, field);
    expect(fixture.componentInstance.closes).toBe(0);
    mouse(dialog, dialog);
    expect(fixture.componentInstance.closes).toBe(1);
  });

  it('schließt auch bei einem Klick ohne Drücken und vergisst ein altes Drücken (SCRUM-529)', async () => {
    fixture.componentInstance.accept = false;
    dialog.click();
    expect(fixture.componentInstance.closes).toBe(1);

    const field = dialog.querySelector('input')!;
    field.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    field.dispatchEvent(new Event('pointercancel', { bubbles: true }));
    dialog.click();
    expect(fixture.componentInstance.closes).toBe(2);

    // Gedrückt, aber nie ein Klick (z. B. außerhalb des Browsers losgelassen), dann neu geöffnet.
    field.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.componentInstance.open.set(false);
    await fixture.whenStable();
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    dialog.click();
    expect(fixture.componentInstance.closes).toBe(3);
  });
});

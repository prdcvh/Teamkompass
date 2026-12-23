import { UnsavedChanges } from './unsaved-changes';

function setup(content: string): { dialog: HTMLDialogElement; changes: UnsavedChanges; touch: () => void; type: (selector: string, value: string) => void } {
  document.body.innerHTML = `<dialog><div class="panel">${content}</div></dialog>`;
  const dialog = document.querySelector('dialog')!;
  const touch = (): void => void dialog.firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const type = (selector: string, value: string): void => {
    const field = dialog.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { dialog, changes: new UnsavedChanges(dialog), touch, type };
}

describe('Ungespeicherte Eingaben im Dialog (SCRUM-316)', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('erkennt geänderte Felder und vergisst zurückgenommene Änderungen', () => {
    const { changes, touch, type } = setup('<form><input name="a" value="alt"></form>');
    expect(changes.pending()).toBe(false);
    touch();
    type('input', 'neu');
    expect(changes.pending()).toBe(true);
    type('input', 'alt');
    expect(changes.pending()).toBe(false);
  });

  it('erkennt Eingaben ohne vorherige Berührung (automatisches Ausfüllen)', () => {
    const { changes, touch, type } = setup('<form><input name="a"></form>');
    type('input', 'x');
    touch();
    expect(changes.pending()).toBe(true);
  });

  it('erkennt Auswahl-Knöpfe und entfernte Zeilen im Formular', () => {
    const { dialog, changes, touch } = setup('<form><button type="button" aria-pressed="false">TW</button><input name="zeile"></form>');
    touch();
    dialog.querySelector('button')!.setAttribute('aria-pressed', 'true');
    expect(changes.pending()).toBe(true);
    changes.reset();
    touch();
    expect(changes.pending()).toBe(false);
    dialog.querySelector('input')!.remove();
    expect(changes.pending()).toBe(true);
  });

  it('zählt sofort wirkende Schalter, Suchfelder und Felder eines Dialogs darüber nicht', () => {
    const { dialog, changes, touch, type } = setup('<input type="checkbox"><input type="search"><dialog><form><textarea></textarea></form></dialog>');
    touch();
    dialog.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
    type('[type="search"]', 'Max');
    type('textarea', 'x');
    expect(changes.pending()).toBe(false);
  });

  it('fragt nicht mehr, wenn das Speichern das Formular durch ein Ergebnis ersetzt hat', () => {
    const { dialog, changes, touch, type } = setup('<form><input name="a"></form>');
    touch();
    type('input', 'x');
    dialog.querySelector('.panel')!.innerHTML = '<p>Code: ABC</p>';
    expect(changes.pending()).toBe(false);
  });
});

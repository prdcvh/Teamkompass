type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;

const CONTROLS = 'input, select, textarea, button[role="radio"], button[aria-pressed], button[aria-checked]';
const NEVER = ['search', 'hidden', 'submit', 'button', 'reset'];

/**
 * Merkt, ob im Dialog etwas eingegeben und noch nicht gespeichert wurde (SCRUM-316) – ohne dass die Dialoge etwas melden
 * müssen. Verglichen wird mit dem Stand vor der ersten Berührung; zurückgenommene Änderungen zählen deshalb nicht.
 * Speichern braucht keine Sonderregel: Danach schließt der Aufrufer selbst oder ersetzt das Formular durch ein Ergebnis.
 */
export class UnsavedChanges {
  private before: Map<Control, string> | null = null;
  private readonly edited = new Set<EventTarget>();

  constructor(private readonly dialog: HTMLDialogElement) {
    const remember = (): void => {
      // Schon ohne Berührung geändert (z. B. automatisch ausgefüllt): Der alte Wert ist unbekannt, es zählt `edited`.
      this.before ??= new Map(this.controls().filter((control) => !this.edited.has(control)).map((control) => [control, stateOf(control)]));
    };
    dialog.addEventListener('pointerdown', remember, { capture: true, passive: true });
    dialog.addEventListener('keydown', remember, { capture: true });
    dialog.addEventListener('input', (event) => event.target && this.edited.add(event.target));
  }

  /** Neu geöffnet: Der jetzige Stand gilt als gespeichert. */
  reset(): void {
    this.before = null;
    this.edited.clear();
  }

  pending(): boolean {
    const now = this.controls();
    const changed = now.some((control) => {
      const before = this.before?.get(control);
      return before === undefined ? this.edited.has(control) : before !== stateOf(control);
    });
    if (changed) return true;
    // Zeile aus einem offenen Formular entfernt (z. B. „Stufe entfernen“).
    return [...(this.before?.keys() ?? [])].some((control) => !control.isConnected) && this.sameForm(now);
  }

  private sameForm(now: Control[]): boolean {
    const forms = new Set(now.map((control) => control.form));
    return [...(this.before?.keys() ?? [])].some((control) => control.isConnected && forms.has(control.form) && control.form !== null);
  }

  private controls(): Control[] {
    return [...this.dialog.querySelectorAll<Control>(CONTROLS)].filter((control) => control.closest('dialog') === this.dialog && this.counts(control));
  }

  /** Schalter außerhalb eines Formulars (z. B. „Darkmode“ im Mehr-Menü) wirken sofort; Suchfelder speichern nichts. */
  private counts(control: Control): boolean {
    if (control instanceof HTMLInputElement && (NEVER.includes(control.type) || control.readOnly)) return false;
    const form = control.closest('form');
    if (form && this.dialog.contains(form)) return true;
    return !(control instanceof HTMLButtonElement) && !['checkbox', 'radio'].includes(control.type);
  }
}

function stateOf(control: Control): string {
  if (control instanceof HTMLButtonElement) return `${control.getAttribute('aria-checked')}/${control.getAttribute('aria-pressed')}`;
  if (control instanceof HTMLInputElement && ['checkbox', 'radio'].includes(control.type)) return String(control.checked);
  return control.value;
}

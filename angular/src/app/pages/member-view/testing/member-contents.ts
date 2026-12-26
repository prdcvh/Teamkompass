/**
 * Alles, was auf einer Seite steht, als Liste (SCRUM-328): jeder Text, dazu Beschriftungen für Vorlesegeräte und Links.
 * Vorher klappt sie auf, was sich aufklappen lässt, und blättert Umschalter durch. Auch Dialoge und Erklärungen hinter
 * „?“ zählen mit – was im Dokument steht, kann jemand lesen.
 */
export async function collectContents(root: HTMLElement, settle: () => Promise<void>): Promise<Set<string>> {
  const found = new Set<string>();
  // Mehrere Runden: Hinter dem ersten Aufklappen steht oft ein zweites („Vergangene Termine“ → „Ältere anzeigen“).
  for (let round = 0; round < 4; round++) {
    await settle();
    read(root, found);
    for (const button of openers(root)) button.click();
  }
  await settle();
  read(root, found);
  // Umschalter: einmal jede Stellung, z. B. Rangliste „Monat“.
  for (const tab of [...root.querySelectorAll<HTMLElement>('tk-segmented [role="tab"], tk-segmented [role="radio"], tk-segmented input')].reverse()) {
    tab.click();
    await settle();
    read(root, found);
  }
  return found;
}

function openers(root: HTMLElement): HTMLButtonElement[] {
  const closed = '[aria-expanded="false"]:not([aria-haspopup])';
  return [...root.querySelectorAll<HTMLButtonElement>(`button${closed}, button[data-testid="history-more"]`)].filter((button) => !button.closest('tk-page-head'));
}

const clean = (value: string | null) => (value ?? '').replace(/[\s\u00ad]+/g, (space) => (space.includes('\u00ad') ? '' : ' ')).trim();

function read(root: HTMLElement, found: Set<string>): void {
  const texts = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) add(found, clean(texts.currentNode.textContent));
  for (const element of root.querySelectorAll('*')) {
    for (const name of ['aria-label', 'placeholder', 'href']) add(found, clean(element.getAttribute(name)), `${name}: `);
    if (element instanceof HTMLInputElement && element.value && element.type === 'text') add(found, clean(element.value), 'Eingabe: ');
    if (element instanceof HTMLTextAreaElement && element.value) add(found, clean(element.value), 'Eingabe: ');
  }
}

function add(found: Set<string>, value: string, kind = ''): void {
  // Reine Satzzeichen („·“, „;“) sind Gestaltung, kein Inhalt.
  if (/[\p{L}\p{N}]/u.test(value)) found.add(kind + value);
}

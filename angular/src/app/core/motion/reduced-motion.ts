/** „Bewegung reduzieren“ am Gerät. Bei jedem Aufruf neu gelesen, damit eine Änderung sofort gilt. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

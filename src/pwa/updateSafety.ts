let blockerSequence = 0;
const activeBlockers = new Set<string>();
export function beginPwaUpdateBlocker(reason: string): () => void {
  const key = reason + ':' + (++blockerSequence);
  activeBlockers.add(key);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeBlockers.delete(key);
    if (activeBlockers.size === 0 && typeof window !== 'undefined') window.dispatchEvent(new Event('pwa-update-idle'));
  };
}
export function isPwaReloadSafe(): boolean {
  if (activeBlockers.size > 0 || typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const tag = active.tagName.toLowerCase();
    if (active.isContentEditable || ['input', 'textarea', 'select'].includes(tag)) return false;
  }
  return !document.querySelector('[data-pwa-update-blocker="true"]');
}
export function getPwaUpdateBlockerCount(): number { return activeBlockers.size; }

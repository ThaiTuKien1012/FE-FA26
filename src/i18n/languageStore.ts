import type { Language } from './translate';

export const LANGUAGE_KEY = 'paspm.language';
const SURFACE_KEY = 'paspm.surface';
/** Customer pages follow the chosen language; staff pages are always English. */
export type Surface = 'customer' | 'staff';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
type Events = Pick<Window, 'addEventListener' | 'removeEventListener'>;
/** Storage can be blocked, full, or missing: then the value lives in this tab only. */
const read = (storage: () => Storage, key: string) => { try { return storage().getItem(key); } catch { return null; } };
const write = (storage: () => Storage, key: string, value: string) => { try { storage().setItem(key, value); } catch { /* this tab only */ } };
const toLanguage = (value: string | null): Language => value === 'vi' ? 'vi' : 'en';

/** The first visit is English, whatever the browser prefers. */
export function createLanguageStore(storage: () => Storage, events?: Events) {
  let language = toLanguage(read(storage, LANGUAGE_KEY));
  const listeners = new Set<() => void>();
  const change = (next: Language) => {
    if (next === language) return;
    language = next;
    listeners.forEach(listener => listener());
  };
  const otherTab = (event: StorageEvent) => {
    if (event.key === LANGUAGE_KEY || event.key === null) change(toLanguage(event.newValue));
  };
  return {
    get: () => language,
    set(next: Language) { write(storage, LANGUAGE_KEY, next); change(next); },
    subscribe(listener: () => void) {
      if (!listeners.size) events?.addEventListener('storage', otherTab as EventListener);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) events?.removeEventListener('storage', otherTab as EventListener);
      };
    },
  };
}

/** Before the account is known, the last page of this browser decides; the first time, the address does. */
export function firstSurface(path: string, remembered: string | null): Surface {
  if (remembered === 'customer' || remembered === 'staff') return remembered;
  return path === '/' || /^\/(customer-home|storefront|product|cart|orders|login|register|activate|forgot-password)(\/|$)/.test(path) ? 'customer' : 'staff';
}

export function createSurfaceStore(storage: () => Storage, path: () => string) {
  let surface = firstSurface(path(), read(storage, SURFACE_KEY));
  const listeners = new Set<() => void>();
  return {
    get: () => surface,
    set(next: Surface) {
      write(storage, SURFACE_KEY, next);
      if (next === surface) return;
      surface = next;
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

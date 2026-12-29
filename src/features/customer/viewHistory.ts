type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type View = { id: number; time: number };
type HistoryData = { owner: string; stores: Record<string, View[]> };
const key = 'paspm.views.v1';
const off = 'paspm.suggestions.off';
const week = 7 * 86400000;

export class ViewHistory {
  private owner = 'guest';
  constructor(private local: StorageAccess, private tab: StorageAccess) {}
  private get storage() { return this.owner === 'guest' ? this.tab : this.local; }
  private data(storage = this.storage): HistoryData | null {
    try { return JSON.parse(storage.getItem(key) ?? 'null'); } catch { return null; }
  }
  private save(data: HistoryData | null, storage = this.storage) {
    try {
      if (data) storage.setItem(key, JSON.stringify(data));
      else storage.removeItem(key);
    } catch { /* A blocked browser store must not prevent shopping. */ }
  }
  clear() {
    this.save(null, this.tab);
    this.save(null, this.local);
    this.owner = 'guest';
  }
  account(id: string | null, directSignIn = false) {
    const owner = id === null ? 'guest' : 'user:' + id;
    if (owner === this.owner) return;
    const guest = this.owner === 'guest' && directSignIn ? this.data(this.tab) : null;
    this.save(null, this.tab);
    this.owner = owner;
    if (id === null || this.data(this.local)?.owner !== owner) this.save(null, this.local);
    if (id === null || guest?.owner !== 'guest' || !guest.stores || !this.enabled()) return;
    const stored = this.data(this.local);
    const stores: Record<string, View[]> = Object.create(null);
    for (const history of [guest, stored?.owner === owner ? stored : null]) {
      for (const [slug, entries] of Object.entries(history?.stores ?? {})) {
        if (!Array.isArray(entries)) continue;
        const seen = new Set<number>();
        stores[slug] = [...(stores[slug] ?? []), ...entries]
          .filter(v => v && Number.isSafeInteger(v.id) && v.id > 0 && Number.isFinite(v.time))
          .sort((a, b) => b.time - a.time)
          .filter(v => !seen.has(v.id) && seen.add(v.id))
          .slice(0, 10);
      }
    }
    this.save({ owner, stores }, this.local);
  }
  enabled() {
    try { return this.local.getItem(off) !== '1'; } catch { return false; }
  }
  toggle(enabled: boolean) {
    if (!enabled) { this.save(null, this.tab); this.save(null, this.local); }
    try { this.local.setItem(off, enabled ? '0' : '1'); } catch { /* Keep the in-memory choice. */ }
  }
  private current(now: number) {
    const data = this.data();
    const stores: Record<string,View[]> = Object.create(null);
    if (data?.owner === this.owner && data.stores) {
      for (const [slug, entries] of Object.entries(data.stores)) {
        if (!Array.isArray(entries)) continue;
        const valid = entries.filter(v => v && Number.isSafeInteger(v.id) && v.id > 0
          && v.time <= now && (this.owner === 'guest' || now - v.time <= week)).slice(0,10);
        if (valid.length) stores[slug] = valid;
      }
    }
    return { owner: this.owner, stores };
  }
  read(slug: string, now = Date.now()) {
    if (!this.enabled()) return [];
    const data = this.current(now);
    if (this.data()?.owner === this.owner) this.save(data);
    return (data.stores[slug] ?? []).map(v => v.id);
  }
  // SessionBoundary remounts the page when another tab signs in. That is not a new view.
  private openProduct?: string;
  leaveProduct() { this.openProduct = undefined; }
  open(slug: string, id: number) {
    const product = slug + '/' + id;
    if (product === this.openProduct) return;
    this.openProduct = product;
    this.add(slug, id);
  }
  add(slug: string, id: number, now = Date.now()) {
    if (!this.enabled()) return;
    const data = this.current(now);
    data.stores[slug] = [{ id, time: now }, ...(data.stores[slug] ?? []).filter(v => v.id !== id)].slice(0,10);
    this.save(data);
  }
}

export const views = (() => {
  try {
    const history = new ViewHistory(localStorage, sessionStorage);
    // The opt-out may arrive while this tab is on a detail page, even after a rapid re-enable.
    window.addEventListener('storage', event => {
      if (event.storageArea === localStorage && event.key === off && event.newValue === '1') {
        sessionStorage.removeItem(key);
      }
    });
    return history;
  } catch {
    const disabled = { getItem: () => null, setItem() {}, removeItem() {} };
    return new ViewHistory(disabled, disabled);
  }
})();

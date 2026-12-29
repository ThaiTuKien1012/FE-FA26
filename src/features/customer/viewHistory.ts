type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type View = { id: number; time: number };
type HistoryData = { owner: string; stores: Record<string, View[]> };
const key = 'paspm.views.v1';
const off = 'paspm.suggestions.off';
const week = 7 * 86400000;

export class ViewHistory {
  private owner: string;
  constructor(private storage: StorageAccess, private session: string) {
    this.owner = 'guest:' + session;
  }
  private data(): HistoryData | null {
    try { return JSON.parse(this.storage.getItem(key) ?? 'null'); } catch { return null; }
  }
  private save(data: HistoryData | null) {
    try {
      if (data) this.storage.setItem(key, JSON.stringify(data));
      else this.storage.removeItem(key);
    } catch { /* A blocked browser store must not prevent shopping. */ }
  }
  account(id: string | null) {
    const data = this.data();
    this.owner = id === null ? 'guest:' + this.session : 'user:' + id;
    if (!data || data.owner === this.owner) return;
    if (id !== null && data.owner === 'guest:' + this.session) this.save({ ...data, owner: this.owner });
    else if (id !== null || !data.owner?.startsWith('guest:')) this.save(null);
  }
  enabled() {
    try { return this.storage.getItem(off) !== '1'; } catch { return false; }
  }
  toggle(enabled: boolean) {
    if (!enabled) this.save(null);
    try { this.storage.setItem(off, enabled ? '0' : '1'); } catch { /* Keep the in-memory choice. */ }
  }
  private current(now: number) {
    const data = this.data();
    const stores: Record<string,View[]> = Object.create(null);
    if (data?.owner === this.owner && data.stores) {
      for (const [slug, entries] of Object.entries(data.stores)) {
        if (!Array.isArray(entries)) continue;
        const valid = entries.filter(v => v && Number.isSafeInteger(v.id) && v.id > 0
          && v.time <= now && now - v.time <= week).slice(0,10);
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
  add(slug: string, id: number, now = Date.now()) {
    if (!this.enabled()) return;
    const data = this.current(now);
    data.stores[slug] = [{ id, time: now }, ...(data.stores[slug] ?? []).filter(v => v.id !== id)].slice(0,10);
    this.save(data);
  }
}

export const views = (() => {
  try {
    const session = sessionStorage.getItem('paspm.guest') || crypto.randomUUID();
    sessionStorage.setItem('paspm.guest', session);
    return new ViewHistory(localStorage, session);
  } catch {
    return new ViewHistory({ getItem: () => null, setItem() {}, removeItem() {} }, '');
  }
})();

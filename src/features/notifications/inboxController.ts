import { inbox, InboxError, pageSize, type InboxPage, type NotificationItem } from './inbox';

export interface InboxState {
  open: boolean;
  unreadOnly: boolean;
  page: number;
  count: number | null;
  data: InboxPage | null;
  loadError: boolean;
  writing: boolean;
  writeError: boolean;
}

const initial: InboxState = {
  open: false, unreadOnly: false, page: 0, count: null, data: null,
  loadError: false, writing: false, writeError: false,
};

export function pollDelay(failures: number) {
  return 30_000 * 2 ** Math.min(failures, 4);
}

const timed = (controller: AbortController) => AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
const accessDenied = (error: unknown) => error instanceof InboxError && (error.status === 401 || error.status === 403);

// One controller per mounted identity. A replacement read supersedes the entire count/page pair.
export class InboxController {
  private state = initial;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private reading?: AbortController;
  private writing?: AbortController;
  private failures = 0;
  private active = false;
  private visible = false;
  private view = 0;

  constructor(private api = inbox) {}

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(change: Partial<InboxState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }

  private cancelRead() {
    clearTimeout(this.timer);
    this.reading?.abort();
    this.reading = undefined;
  }

  start(visible: boolean) {
    this.active = true;
    this.visibility(visible);
    return () => {
      this.active = false;
      this.visible = false;
      this.cancelRead();
      this.writing?.abort();
      this.writing = undefined;
      this.state = initial;
    };
  }

  visibility(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    this.cancelRead();
    // Defer the initial read so StrictMode's setup/cleanup probe cannot issue a second GET.
    if (visible && this.active) this.timer = setTimeout(() => void this.refresh(true), 0);
  }

  show(unreadOnly = false, page = 0) {
    if (!this.active || this.writing) return;
    this.view++;
    this.update({ open: true, unreadOnly, page, data: null, loadError: false, writeError: false });
    void this.refresh();
  }

  close() {
    if (!this.state.open) return;
    this.view++;
    this.cancelRead();
    this.update({ ...initial, count: this.state.count, writing: !!this.writing });
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.active && this.visible && !this.writing) {
      this.timer = setTimeout(() => void this.refresh(true), pollDelay(this.failures));
    }
  }

  async refresh(passive = false): Promise<void> {
    if (!this.active || !this.visible || this.writing) return;
    this.cancelRead();
    const controller = this.reading = new AbortController();
    const signal = timed(controller);
    const { open, page, unreadOnly } = this.state;
    const [counter, list] = await Promise.allSettled([
      this.api.unread(signal, passive),
      open ? this.api.list(page, unreadOnly, signal, passive) : null,
    ]);
    if (controller.signal.aborted) return;
    this.reading = undefined;

    const failed = counter.status === 'rejected' || list.status === 'rejected';
    const denied = [counter, list].some(result => result.status === 'rejected' && accessDenied(result.reason));
    const data = list.status === 'fulfilled' ? list.value : this.state.data;
    const count = counter.status === 'fulfilled' ? counter.value : this.state.count;
    this.failures = failed ? this.failures + 1 : 0;
    if (!denied && list.status === 'fulfilled' && data && !data.items.length && page > 0) {
      const last = Math.max(0, Math.ceil(data.totalElements / pageSize) - 1);
      if (last < page) {
        this.update({ page: last, data: null, count });
        return this.refresh(passive);
      }
    }
    this.update({ data: denied ? null : data, count: denied ? null : count, loadError: failed });
    this.schedule();
  }

  async mark(row?: NotificationItem, navigate?: (item: NotificationItem) => void) {
    if (!this.active || !this.visible || !this.state.open || this.state.writing) return;
    if (row?.isRead) { navigate?.(row); return; }
    this.cancelRead();
    const controller = this.writing = new AbortController();
    const view = this.view;
    this.update({ writing: true, writeError: false });
    let updated: NotificationItem | undefined;
    try {
      if (row) updated = await this.api.read(row.notificationId, timed(controller));
      else await this.api.readAll(timed(controller));
    } catch (error) {
      if (!controller.signal.aborted) {
        this.writing = undefined;
        // A denied write invalidates cached scope. Retry via GET, never replay the PATCH.
        if (accessDenied(error)) {
          this.update({ writing: false, data: null, count: null, loadError: this.state.open });
        } else {
          this.update({ writing: false, writeError: this.state.open });
        }
        this.schedule();
      }
      return;
    }
    if (controller.signal.aborted) return;
    this.writing = undefined;
    const { data, unreadOnly } = this.state;
    if (updated && data && view === this.view) {
      const items = unreadOnly ? data.items.filter(item => item.notificationId !== updated.notificationId)
        : data.items.map(item => item.notificationId === updated.notificationId ? updated : item);
      this.update({ data: { ...data, items } });
    }
    // Keep the controls locked until the server has reconciled this page and badge.
    if (updated && view === this.view) navigate?.(updated);
    await this.refresh();
    if (this.active && !this.writing) this.update({ writing: false });
  }
}

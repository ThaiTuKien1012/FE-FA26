/** Same-origin HTTPS (or localhost), modern browsers with Web Locks + BroadcastChannel.
 * Credentials live only in memory. localStorage contains coordination metadata, never tokens.
 * Web Locks serialize cookie rotation; the channel transfers credentials to waiting/new tabs.
 */
import { authRequestCode, authResponseCode } from '../features/auth/authMessages';
import { english, isPlainKey, type PlainKey, type Text } from '../i18n/translate';

export interface TokenCredentials {
  accessToken: string;
  expiresIn: number;
  tokenType: string;
  csrfToken: string;
}
interface Credentials extends TokenCredentials { expiresAt: number; refreshAt: number; }
interface Coordination { epoch: string; signedOut: boolean; retryAt?: number; }
export interface SessionState<U> {
  status: 'recovering' | 'authenticated' | 'anonymous' | 'offline';
  user: U | null;
  expiresAt: number | null;
  attention: boolean;
  busy: boolean;
  /** In English. The code says the same and is what the screen translates; an older tab sends only the text. */
  notice: string;
  noticeCode: PlainKey | null;
  noticeKind: 'message' | 'success';
}
export class SessionError extends Error {
  constructor(public status: number | null, public code: PlainKey, public text: Text = code) { super(english.of(text)); }
}
class StoreInactiveError extends SessionError {
  constructor() { super(403, 'auth.storeInactive'); }
}
async function isStoreInactive(response: Response) {
  return response.status === 403 && (await response.clone().json().catch(() => null))?.code === 'STORE_INACTIVE';
}
const META_KEY = 'paspm_session_coordination';
export const INACTIVITY_MS = 15 * 60 * 1000;
// Opt in only on the Vite development server. Production builds replace DEV
// with false and remove the fast-popup branches, even if the flag is supplied.
const DEV_TIMEOUT_TEST = import.meta.env?.DEV === true && import.meta.env.SESSION_DEV_SERVER === true && import.meta.env.VITE_SESSION_TIMEOUT_TEST === 'true';
const DEV_INACTIVITY_MS = 30000;
const DEV_PROMPT_MS = 60000;
const LOCK_NAME = 'paspm-auth-cookie';
const CHANNEL_NAME = 'paspm-auth-session';
const freshEpoch = () => crypto.randomUUID();
// Older tabs may still send informational messages for these silent actions.
const cleanSessionNotice = (notice: string) => [
  'Signed out.', 'Signing out...', 'Signing out…', 'Session recovery cancelled. Please sign in.'
].includes(notice.trim()) ? '' : notice;

export class AuthSession<U> {
  private credentials: Credentials | null = null;
  private state: SessionState<U> = { status: 'recovering', user: null, expiresAt: null, attention: false, busy: false, notice: '', noticeCode: null, noticeKind: 'message' };
  private listeners = new Set<() => void>();
  private refreshPromise: Promise<void> | null = null;
  private restorePromise: Promise<void> | null = null;
  private logoutPromise: Promise<{ confirmed: boolean }> | null = null;
  private channel: BroadcastChannel | null = null;
  private epoch = '';
  private lastActivity: number;
  private lastActivitySent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private activityCleanup: (() => void) | undefined;
  private syncWaiters = new Map<string, () => void>();

  constructor(private mapUser: (data: any) => U, private now: () => number = Date.now) {
    this.lastActivity = this.now();
    // Migrate legacy sessions through HttpOnly refresh cookies; never trust cached user/JWT.
    try { localStorage.removeItem('retailspace_auth_token'); localStorage.removeItem('retailspace_auth_user'); } catch { /* Storage may be disabled. */ }
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getToken = () => this.credentials?.accessToken ?? null;
  // Stable across rotation, changes on login/logout. Used to reject responses for another user.
  getSessionId = () => this.epoch;
  getCurrentUser = (): U | null => this.state.user;
  isInactive = () => this.now() - this.lastActivity >= (DEV_TIMEOUT_TEST ? DEV_INACTIVITY_MS : INACTIVITY_MS);
  private update(patch: Partial<SessionState<U>>) {
    this.state = { ...this.state, ...(patch.notice === undefined ? {} : { noticeCode: null }), ...patch };
    // React may replace subscriptions during a synchronous render. Notify only
    // the current snapshot so newly registered listeners cannot extend this cycle.
    [...this.listeners].forEach(listener => listener());
  }
  private meta(): Coordination {
    try { return JSON.parse(localStorage.getItem(META_KEY) || 'null') || { epoch: '', signedOut: false }; }
    catch { return { epoch: this.epoch, signedOut: false }; }
  }
  private writeMeta(value: Coordination) {
    // Without shared metadata/logout fencing, fail closed instead of racing cookie rotation.
    localStorage.setItem(META_KEY, JSON.stringify(value));
  }
  private start() {
    if (this.channel || typeof window === 'undefined') return;
    if (!navigator.locks || typeof BroadcastChannel === 'undefined') throw new SessionError(null, 'session.oldBrowser');
    this.channel = new BroadcastChannel(CHANNEL_NAME);
    this.epoch = this.meta().epoch;
    this.channel.onmessage = ({ data }) => {
      const meta = this.meta();
      if (data.type === 'sync') {
        if (this.credentials && this.state.user && !meta.signedOut && this.epoch === meta.epoch) {
          this.channel?.postMessage({ type: 'credentials', request: data.request, epoch: this.epoch, credentials: this.credentials, user: this.state.user, activity: this.lastActivity });
        }
      } else if (data.type === 'credentials' && !meta.signedOut && data.epoch === meta.epoch) {
        // A delayed broadcast must never replace newer credentials or resurrect local logout.
        if (!this.credentials || data.epoch !== this.epoch || data.credentials.expiresAt > this.credentials.expiresAt) {
          this.epoch = data.epoch;
          this.credentials = data.credentials;
          this.update({ user: data.user, expiresAt: data.credentials.expiresAt, ...(data.request ? {} : { status: 'authenticated' as const, attention: false, notice: '' }) });
          this.lastActivity = Math.max(this.lastActivity, Math.min(this.now(), data.activity || 0));
          this.schedule();
        }
        if (data.request) this.syncWaiters.get(data.request)?.();
      } else if (data.type === 'signed-out' && meta.signedOut) {
        if (data.epoch && data.epoch !== meta.epoch) return;
        // A duplicate or legacy message must not replace a warning, reset a
        // current toast, or resurrect a confirmation that was already dismissed.
        if (this.state.status === 'anonymous' && (this.epoch === meta.epoch || (typeof data.notice === 'string' && !cleanSessionNotice(data.notice)))) return;
        this.epoch = meta.epoch;
        const kind = data.noticeKind === 'success' ? 'success' : 'message';
        if (typeof data.notice !== 'string') this.clearLocal(english('session.otherTab'), kind, 'session.otherTab');
        else this.clearLocal(data.notice, kind, isPlainKey(data.noticeCode) ? data.noticeCode : null);
      } else if (data.type === 'activity' && data.epoch === this.epoch) {
        this.lastActivity = Math.max(this.lastActivity, Math.min(this.now(), data.at));
        this.schedule();
      }
    };
  }
  private async lock<T>(work: () => Promise<T>): Promise<T> {
    this.start();
    if (!globalThis.navigator?.locks) throw new SessionError(null, 'session.noLocks');
    // No expiring localStorage lease: suspended tabs could outlive one and reuse a token.
    return navigator.locks.request(LOCK_NAME, work);
  }
  private async syncPeers() {
    if (!this.channel) return;
    const request = freshEpoch();
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { this.syncWaiters.delete(request); resolve(); }, 100);
      this.syncWaiters.set(request, () => { clearTimeout(timer); this.syncWaiters.delete(request); resolve(); });
      this.channel!.postMessage({ type: 'sync', request });
    });
  }
  private csrf() {
    // Cookies are authoritative when another tab has just rotated them.
    const cookies = typeof document === 'undefined' ? '' : document.cookie;
    for (const name of ['__Host-PASPM-CSRF', 'PASPM-CSRF']) {
      const value = cookies.split(';').map(c => c.trim()).find(c => c.startsWith(name + '='));
      if (value) return decodeURIComponent(value.slice(name.length + 1));
    }
    return this.credentials?.csrfToken || '';
  }
  private async raw(path: string, init: RequestInit = {}) {
    try { return await fetch(path, { ...init, credentials: 'include', cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(20000) }); }
    catch { throw new SessionError(null, 'session.network'); }
  }
  private async tokenResponse(response: Response, startedAt: number): Promise<Credentials> {
    if (await isStoreInactive(response)) throw new StoreInactiveError();
    if (!response.ok) {
      const codes: Record<number, PlainKey> = {
        401: 'session.ended',
        403: 'session.csrf',
        429: 'session.limited'
      };
      throw new SessionError(response.status, codes[response.status] || 'session.unavailable');
    }
    const data = await response.json().catch(() => null);
    if (!data || typeof data.accessToken !== 'string' || !data.accessToken || data.tokenType !== 'Bearer' ||
        !Number.isFinite(data.expiresIn) || data.expiresIn <= 0 || typeof data.csrfToken !== 'string' || !data.csrfToken) {
      throw new SessionError(null, 'session.invalidCredentials');
    }
    const ttl = data.expiresIn * 1000;
    // Request start is conservative: network latency cannot extend the server's lifetime.
    return { accessToken: data.accessToken, expiresIn: data.expiresIn, tokenType: data.tokenType, csrfToken: data.csrfToken,
      expiresAt: startedAt + ttl, refreshAt: startedAt + ttl - Math.min(60000, Math.max(5000, ttl * 0.1)) };
  }
  private async validate(credentials: Credentials): Promise<U> {
    const response = await this.raw('/api/auth/me', { headers: { Authorization: `Bearer ${credentials.accessToken}` } });
    if (await isStoreInactive(response)) throw new StoreInactiveError();
    if (!response.ok) throw new SessionError(response.status, response.status === 401 || response.status === 403 ? 'session.gone' : 'session.accountFailed');
    return this.mapUser(await response.json());
  }
  // This hook runs only in the tab completing an interactive login, never during sync or refresh.
  protected onDirectSignIn(_user: U) {}
  private accept(credentials: Credentials, user: U, epoch: string, direct = false) {
    if (this.meta().signedOut || this.meta().epoch !== epoch) throw new SessionError(401, 'session.changed');
    this.credentials = credentials;
    this.epoch = epoch;
    if (direct) this.onDirectSignIn(user);
    this.update({ status: 'authenticated', user, expiresAt: credentials.expiresAt, notice: '', attention: false });
    this.channel?.postMessage({ type: 'credentials', epoch, credentials, user, activity: this.lastActivity });
    this.schedule();
  }
  async authenticate(path: '/api/auth/login' | '/api/auth/google', body: unknown): Promise<U> {
    this.dismissSuccessNotice();
    return this.lock(async () => {
      const before = this.meta().epoch;
      const startedAt = this.now();
      const response = await this.raw(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .catch(() => { throw new SessionError(null, 'auth.network'); });
      if (await isStoreInactive(response)) {
        if (this.meta().epoch === before) this.endWith('auth.storeInactive');
        throw new StoreInactiveError();
      }
      if (!response.ok) {
        throw new SessionError(response.status, await authResponseCode(path === '/api/auth/google' ? 'google' : 'login', response));
      }
      const credentials = await this.tokenResponse(response, startedAt);
      const user = await this.validate(credentials).catch(error => {
        if (error instanceof StoreInactiveError) {
          if (this.meta().epoch === before) this.endWith(error.code);
          throw error;
        }
        if (error instanceof SessionError) {
          throw new SessionError(error.status, authRequestCode('login', error.status));
        }
        throw new SessionError(null, 'auth.server');
      });
      if (this.meta().epoch !== before) throw new SessionError(401, 'session.cancelled');
      const epoch = freshEpoch();
      this.writeMeta({ epoch, signedOut: false });
      this.lastActivity = this.now();
      this.accept(credentials, user, epoch, true);
      return user;
    });
  }
  restore = (): Promise<void> => {
    if (this.restorePromise) return this.restorePromise;
    this.update({ status: 'recovering', notice: '' });
    let attemptEpoch = this.meta().epoch;
    this.restorePromise = this.lock(async () => {
      const meta = this.meta();
      if (meta.signedOut) { this.clearLocal(this.state.notice, this.state.noticeKind, this.state.noticeCode); return; }
      if (!meta.epoch) this.writeMeta({ epoch: freshEpoch(), signedOut: false });
      this.epoch = this.meta().epoch;
      attemptEpoch = this.epoch;
      await this.syncPeers();
      if (this.credentials && this.credentials.expiresAt > this.now()) {
        const user = await this.validate(this.credentials);
        this.accept(this.credentials, user, this.epoch);
      } else if (this.csrf()) {
        await this.rotate(this.epoch);
      } else this.clearLocal('');
    }).catch(error => {
      if (this.meta().epoch !== attemptEpoch || this.meta().signedOut) return;
      if (error instanceof SessionError && (error.status === 401 || error.status === 403)) this.endWith(error.code);
      else this.update({ status: 'offline', user: null, ...this.failure(error) });
    }).finally(() => { this.restorePromise = null; });
    return this.restorePromise;
  };
  private failure(error: unknown): { notice: string; noticeCode: PlainKey | null } {
    if (error instanceof Error && !(error instanceof SessionError)) return { notice: error.message, noticeCode: null };
    const noticeCode = error instanceof SessionError ? error.code : 'session.verifyFailed';
    return { notice: english(noticeCode), noticeCode };
  }
  private async rotate(epoch: string) {
    const meta = this.meta();
    if (meta.signedOut || meta.epoch !== epoch) throw new SessionError(401, 'session.changed');
    if ((meta.retryAt || 0) > this.now()) throw new SessionError(429, 'session.waitRetry');
    const startedAt = this.now();
    try {
      const response = await this.raw('/api/auth/refresh', { method: 'POST', headers: { 'X-CSRF-Token': this.csrf() } });
      const credentials = await this.tokenResponse(response, startedAt);
      const user = await this.validate(credentials);
      this.accept(credentials, user, epoch);
    } catch (error) {
      if (this.meta().epoch === epoch && !this.meta().signedOut) this.writeMeta({ ...meta, retryAt: this.now() + (error instanceof SessionError && error.status === 429 ? 15 * 60000 : 30000) });
      throw error;
    }
  }
  refresh = (explicit = false, rejectedToken?: string): Promise<void> => {
    if (this.refreshPromise) return this.refreshPromise;
    if (!explicit && this.state.attention) return Promise.reject(new SessionError(401, 'session.confirmStay'));
    const epoch = this.epoch;
    const originalToken = rejectedToken ?? this.getToken();
    if (explicit) this.lastActivity = this.now();
    this.update({ busy: true });
    this.refreshPromise = this.lock(async () => {
      if (this.meta().signedOut || this.meta().epoch !== epoch) throw new SessionError(401, 'session.changedShort');
      await this.syncPeers();
      if (this.getToken() !== originalToken && this.credentials && this.credentials.refreshAt > this.now()) {
        const user = await this.validate(this.credentials);
        this.accept(this.credentials, user, epoch);
      } else await this.rotate(epoch);
      if (explicit) this.lastActivity = this.now();
    }).catch(error => {
      if (this.meta().epoch === epoch && !this.meta().signedOut) {
        if ((error instanceof StoreInactiveError || (error instanceof SessionError && error.status === 401))) this.endWith((error as SessionError).code);
        else this.update({ attention: true, ...this.failure(error) });
      }
      throw error;
    }).finally(() => { this.refreshPromise = null; this.update({ busy: false }); this.schedule(); });
    return this.refreshPromise;
  };
  private clearLocal(notice: string, noticeKind: SessionState<U>['noticeKind'] = 'message', noticeCode: PlainKey | null = null) {
    notice = cleanSessionNotice(notice);
    this.credentials = null;
    clearTimeout(this.timer);
    this.update({ status: 'anonymous', user: null, expiresAt: null, attention: false, busy: false, notice, noticeCode: notice ? noticeCode : null, noticeKind });
  }
  dismissSuccessNotice = () => {
    if (this.state.noticeKind === 'success') this.update({ notice: '', noticeKind: 'message' });
  };
  dismissWarningNotice = () => {
    if (this.state.status === 'anonymous' && this.state.noticeKind === 'message' && this.state.notice) this.update({ notice: '' });
  };
  endLocal = (notice = '', noticeKind: SessionState<U>['noticeKind'] = 'message', noticeCode: PlainKey | null = null) => {
    notice = cleanSessionNotice(notice);
    this.epoch = freshEpoch();
    try { this.writeMeta({ epoch: this.epoch, signedOut: true }); } catch { /* Still clear memory. */ }
    this.clearLocal(notice, noticeKind, noticeCode);
    this.channel?.postMessage({ type: 'signed-out', epoch: this.epoch, notice, noticeCode, noticeKind });
  };
  /** Ends the session here with one of our own texts. */
  endWith(code: PlainKey, kind: SessionState<U>['noticeKind'] = 'message') { this.endLocal(english(code), kind, code); }
  logout = (all = false): Promise<{ confirmed: boolean }> => {
    if (this.logoutPromise) return this.logoutPromise;
    let credentials = this.credentials;
    // Fence pending refresh immediately, including across tabs and future page reloads.
    this.endLocal();
    const epoch = this.epoch;
    this.logoutPromise = this.lock(async () => {
      if (!credentials) throw new SessionError(401, 'session.noCredentials');
      // Logout is never intercepted/replayed. Renew beforehand only if its Bearer has expired.
      if (credentials.expiresAt <= this.now()) {
        const startedAt = this.now();
        credentials = await this.tokenResponse(await this.raw('/api/auth/refresh', { method: 'POST', headers: { 'X-CSRF-Token': this.csrf() } }), startedAt);
      }
      const response = await this.raw(all ? '/api/auth/logout-all' : '/api/auth/logout', {
        method: 'POST', headers: { Authorization: `Bearer ${credentials.accessToken}`, 'X-CSRF-Token': this.csrf() || credentials.csrfToken }
      });
      if (!response.ok) throw new SessionError(response.status, 'session.notRevoked');
      if (this.meta().epoch === epoch) this.endWith(all ? 'session.signedOutAll' : 'session.signedOut', 'success');
      return { confirmed: true };
    }).catch(() => {
      if (this.meta().epoch === epoch) this.endWith('session.signedOutLocally');
      return { confirmed: false };
    }).finally(() => { this.logoutPromise = null; });
    return this.logoutPromise;
  };
  /** Preserve Response semantics and caller-specific parsing. Never replay any write. */
  request = async (input: RequestInfo | URL, init: RequestInit = {}, mode: 'normal' | 'passive' = 'normal'): Promise<Response> => {
    const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
    signal?.throwIfAborted();
    const url = new URL(input instanceof Request ? input.url : String(input), typeof location === 'undefined' ? 'http://localhost' : location.origin);
    const origin = typeof location === 'undefined' ? 'http://localhost' : location.origin;
    const excluded = /^\/api\/auth\/(login|google$|refresh|logout(?:-all)?$|register|otp|activate|password-reset)/.test(url.pathname);
    if (url.origin !== origin || !url.pathname.startsWith('/api/') || excluded) return fetch(input, init);
    const epoch = this.epoch;
    // Background polling may use a valid token, but must never initiate session renewal.
    if (mode === 'passive' && (!this.credentials || this.credentials.expiresAt <= this.now() || this.state.attention)) {
      return new Response(null, { status: 401 });
    }
    if (mode === 'normal' && this.credentials && this.credentials.expiresAt <= this.now()) {
      this.checkActivity();
      if (!this.state.attention) {
        try { await this.refresh(); } catch (error) {
          return Response.json({ error: this.state.notice || 'Session recovery is required.' }, { status: error instanceof SessionError ? error.status || 503 : 503 });
        }
      } else return Response.json({ error: 'Please confirm Stay signed in before continuing.' }, { status: 401 });
    }
    if (epoch !== this.epoch) return Response.json({ error: 'The active session changed. Please reload before continuing.' }, { status: 401 });
    const token = this.getToken();
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const options = { ...init, headers, credentials: 'include' as RequestCredentials };
    signal?.throwIfAborted();
    const response = await fetch(input, options);
    if (await isStoreInactive(response)) {
      if (epoch === this.epoch) this.endWith('auth.storeInactive');
      return response;
    }
    const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const expiryFailure = response.status === 401 && token && (
      (this.credentials?.expiresAt ?? Infinity) <= this.now() ||
      /error="invalid_token"/i.test(response.headers.get('WWW-Authenticate') || '')
    );
    if (mode === 'passive' || !expiryFailure || epoch !== this.epoch || this.state.attention) return response;
    try { await this.refresh(false, token); } catch { return response; }
    // Even a 401 on a write may be emitted after side effects by a proxy/service: no replay.
    if (!['GET', 'HEAD'].includes(method)) return response;
    signal?.throwIfAborted();
    if (epoch !== this.epoch) return response;
    headers.set('Authorization', `Bearer ${this.getToken()}`);
    const retried = await fetch(input, { ...options, headers });
    const inactiveStore = await isStoreInactive(retried);
    if (epoch === this.epoch) {
      if (inactiveStore) this.endWith('auth.storeInactive');
      else if (retried.status === 401) this.endWith('session.gone');
    }
    return retried;
  };
  checkActivity = () => {
    if (!this.credentials || this.state.status !== 'authenticated' || this.state.attention || this.state.busy) return;
    if (DEV_TIMEOUT_TEST && this.isInactive()) {
      // Exercise the production dialog/actions without inventing a token expiry.
      if (this.now() - this.lastActivity >= DEV_PROMPT_MS) this.update({ attention: true, notice: '' });
      return;
    }
    if (this.now() < this.credentials.refreshAt) return;
    if (this.isInactive()) this.update({ attention: true, notice: '' });
    else if (typeof document === 'undefined' || document.visibilityState === 'visible') void this.refresh().catch(() => {});
  };
  private schedule() {
    clearTimeout(this.timer);
    if (!this.activityCleanup || !this.credentials || this.state.attention || this.state.status !== 'authenticated') return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const deadline = DEV_TIMEOUT_TEST
      ? (this.isInactive() ? this.lastActivity + DEV_PROMPT_MS : Math.min(this.credentials.refreshAt, this.lastActivity + DEV_INACTIVITY_MS))
      : this.credentials.refreshAt;
    this.timer = setTimeout(() => { this.checkActivity(); this.schedule(); }, Math.min(30000, Math.max(1000, deadline - this.now())));
  }
  startActivity = () => {
    this.activityCleanup?.();
    const activity = () => {
      // Evaluate sleep/wake inactivity BEFORE accepting new input; an open prompt is sticky.
      this.checkActivity();
      if (this.state.attention || this.now() - this.lastActivity < 1000) return;
      this.lastActivity = this.now();
      if (this.lastActivity - this.lastActivitySent >= (DEV_TIMEOUT_TEST ? 1000 : 10000)) {
        this.lastActivitySent = this.lastActivity;
        this.channel?.postMessage({ type: 'activity', epoch: this.epoch, at: this.lastActivity });
      }
      this.schedule();
    };
    const wake = () => {
      if (this.state.status !== 'authenticated') return;
      const meta = this.meta();
      // The storage fence can arrive before the logout result broadcast. Clear
      // access silently; the eventual result owns its success/error notification.
      if (meta.signedOut) { this.clearLocal(''); return; }
      if (meta.epoch !== this.epoch) { this.clearLocal(english('session.otherTabChanged'), 'message', 'session.otherTabChanged'); return; }
      this.checkActivity(); this.schedule();
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    events.forEach(event => window.addEventListener(event, activity, { passive: true }));
    window.addEventListener('focus', wake);
    window.addEventListener('pageshow', wake);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('storage', wake);
    this.activityCleanup = () => {
      clearTimeout(this.timer);
      events.forEach(event => window.removeEventListener(event, activity));
      window.removeEventListener('focus', wake); window.removeEventListener('pageshow', wake);
      document.removeEventListener('visibilitychange', wake); window.removeEventListener('storage', wake);
      this.activityCleanup = undefined;
    };
    this.schedule();
    return this.activityCleanup;
  };
  dispose() {
    this.activityCleanup?.();
    this.channel?.close(); this.channel = null;
    this.listeners.clear();
  }
}

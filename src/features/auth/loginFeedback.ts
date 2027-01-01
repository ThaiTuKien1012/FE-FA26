import type { PlainKey } from '../../i18n/translate';

export interface LoginFeedback {
  kind: 'error' | 'warning' | 'success';
  title: PlainKey;
  message: PlainKey;
}

// The session service already turns an HTTP status and code into a safe code of our own.
// Explain only those known outcomes for Login; never display unknown/raw errors.
export function loginErrorFeedback(code: unknown, provider: 'email' | 'google' = 'email'): LoginFeedback {
  if (code === 'auth.storeInactive') return { kind: 'error', title: 'login.storeTitle', message: 'login.store' };
  // This only describes a rejected request. A bare 403 does not establish a
  // locked account or a particular role restriction (it can reject Origin).
  if (code === 'auth.denied') return { kind: 'error', title: 'login.restrictedTitle', message: 'login.restricted' };
  if (code === 'auth.loginLimited') return { kind: 'warning', title: 'login.limitedTitle', message: 'login.limited' };
  if (code === 'auth.network') return { kind: 'warning', title: 'auth.connectionTitle', message: 'auth.connection' };
  if (provider === 'google') return code === 'auth.googleUnavailable'
    ? { kind: 'error', title: 'login.googleOffTitle', message: 'login.googleOff' }
    : { kind: 'error', title: 'login.googleFailedTitle', message: 'login.googleFailed' };
  if (code === 'auth.invalidCredentials') return { kind: 'error', title: 'login.invalidTitle', message: 'login.invalid' };
  return { kind: 'error', title: 'login.unavailableTitle', message: 'login.unavailable' };
}

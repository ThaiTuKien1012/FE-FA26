import { authCopy, authRequestMessage } from './authMessages';

export interface LoginFeedback {
  kind: 'error' | 'warning' | 'success';
  title: string;
  message: string;
}

export const loginCopy = {
  emailRequired: 'Please enter your email address.',
  passwordRequired: 'Please enter your password.',
  googleUnavailable: 'Please sign in with your email and password instead.',
  googleFailed: "Please try again or sign in with your email and password.",
} as const;

// The session service already translates HTTP status/code into safe messages.
// Translate only those known outcomes for Login; never display unknown/raw errors.
export function loginErrorFeedback(message: unknown, provider: 'email' | 'google' = 'email'): LoginFeedback {
  if (message === authCopy.storeInactive) return { kind: 'error', title: 'Store unavailable', message: 'Your store is inactive. Please contact your system administrator.' };
  // This only describes a rejected request. A bare 403 does not establish a
  // locked account or a particular role restriction (it can reject Origin).
  if (message === authRequestMessage('login', 403)) return { kind: 'error', title: 'Access restricted', message: "Please contact your administrator for assistance." };
  if (message === authRequestMessage('login', 429)) return { kind: 'warning', title: 'Too many sign-in attempts', message: 'Please wait a few minutes before trying again.' };
  if (message === authCopy.network) return { kind: 'warning', title: 'Connection problem', message: "Unable to connect. Please try again." };
  if (provider === 'google') return { kind: 'error', title: message === authCopy.googleUnavailable ? 'Google sign-in unavailable' : 'Google sign-in failed', message: message === authCopy.googleUnavailable ? loginCopy.googleUnavailable : loginCopy.googleFailed };
  if (message === authRequestMessage('login', 401)) return { kind: 'error', title: 'Invalid credentials', message: 'Incorrect email or password. Please try again.' };
  return { kind: 'error', title: 'Sign-in unavailable', message: "Please try again later." };
}

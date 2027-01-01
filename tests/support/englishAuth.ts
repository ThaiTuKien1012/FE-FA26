import { authRequestCode, authResponseCode, type AuthAction } from '../../src/features/auth/authMessages';
import { loginErrorFeedback as feedback } from '../../src/features/auth/loginFeedback';
import { english } from '../../src/i18n/translate';

/** The English wording the PO approved, kept here as it was before the pages had two languages. */
export const authCopy = {
  network: 'Unable to connect to the server. Please try again.',
  server: 'Something went wrong. Please try again later.',
  required: 'This field is required.',
  email: 'Please enter a valid email address.',
  otpFormat: 'Enter the 6-digit verification code.',
  passwordLength: 'Enter at least 12 characters.',
  passwordMismatch: 'Passwords do not match.',
  invalidLink: 'This verification link is invalid. Enter your email and verification code below.',
  registerCooldown: 'A verification code was sent to this email recently. Enter it below, or request a new one when the timer ends.',
  registerLimited: 'Too many attempts. If you already have a code, enter it below. Otherwise, wait and try again later.',
  verificationRequired: 'Your email verification has expired. Request a new code to continue.',
  resetRequested: "If an account exists for this email, we've sent a verification code.",
  googleUnavailable: 'Google sign-in is currently unavailable. Please use your email and password.',
  storeInactive: 'Your store is inactive. Contact your system administrator for help.',
} as const;
export const loginCopy = {
  emailRequired: 'Please enter your email address.',
  passwordRequired: 'Please enter your password.',
  googleUnavailable: 'Please sign in with your email and password instead.',
  googleFailed: "Please try again or sign in with your email and password.",
} as const;

export const authRequestMessage = (action: AuthAction, status: number | null, code?: string) => english(authRequestCode(action, status, code));
export const authResponseMessage = async (action: AuthAction, response: Response) => english(await authResponseCode(action, response));
export type { AuthAction };

/** What an English page shows for one rejected sign-in. */
export function shownFeedback(code: unknown, provider?: 'email' | 'google') {
  const { kind, title, message } = feedback(code, provider);
  return { kind, title: english(title), message: english(message) };
}

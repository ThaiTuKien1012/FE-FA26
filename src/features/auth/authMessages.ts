import type { PlainKey } from '../../i18n/translate';

export type AuthAction = 'login' | 'google' | 'verify' | 'resend' | 'reset-request' | 'activate' | 'register' | 'complete';

/** What to tell the person, as a code: the screen writes it in its own language. */
export function authRequestCode(requested: AuthAction, status: number | null, code?: string): PlainKey {
  if (status === null) return 'auth.network';
  if (status === 503 && requested === 'google') return 'auth.googleUnavailable';
  const action: AuthAction = requested === 'google' ? 'login' : requested; // every other Google sign-in answer reads like a sign-in answer
  if (status >= 500) return 'auth.server';
  if (status === 403 && code === 'STORE_INACTIVE') return 'auth.storeInactive';
  if (status === 401 && action === 'login') return 'auth.invalidCredentials';
  if (status === 429) {
    if (action === 'login') return 'auth.loginLimited';
    // Both answers keep the person on the code step: an earlier code may still be valid.
    if (action === 'register') return code === 'OTP_COOLDOWN' ? 'auth.registerCooldown' : 'auth.registerLimited';
    if (action === 'resend' || action === 'reset-request') return 'auth.codeCooldown';
    return 'auth.tooManyAttempts';
  }
  if (status === 400 && (action === 'verify' || action === 'activate')) {
    // F01 uses the same status for invalid, expired, consumed and exhausted challenges.
    return 'auth.codeRejected';
  }
  if (status === 400 && action === 'complete' && code === 'VERIFICATION_REQUIRED') return 'auth.verificationRequired';
  if (status === 409 && action === 'register') return 'auth.emailTaken';
  if (status === 403) return 'auth.denied';
  if (status === 400) return 'auth.checkInformation';
  return 'auth.incomplete';
}

export async function authResponseCode(action: AuthAction, response: Response): Promise<PlainKey> {
  const body = await response.json().catch(() => null);
  return authRequestCode(action, response.status, typeof body?.code === 'string' ? body.code : undefined);
}

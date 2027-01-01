import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { authService } from '../src/services/authService';
import { english, type PlainKey } from '../src/i18n/translate';
import { authCopy, authRequestMessage, authResponseMessage, type AuthAction } from './support/englishAuth';

const scenarios: [string, AuthAction, number | null, string | undefined, string][] = [
  ['login 401 is generic', 'login', 401, undefined, 'Invalid email or password.'],
  ['login 401 ignores an account-specific code', 'login', 401, 'STORE_INACTIVE', 'Invalid email or password.'],
  ['inactive Store 403', 'login', 403, 'STORE_INACTIVE', authCopy.storeInactive],
  ['ordinary 403', 'login', 403, undefined, 'Access denied.'],
  ['login 429', 'login', 429, undefined, 'Too many sign-in attempts. Please wait a few minutes and try again.'],
  ['verification 429', 'verify', 429, undefined, 'Too many attempts. Please wait and try again.'],
  ['resend 429', 'resend', 429, undefined, 'Please wait before requesting another code.'],
  ['reset request 429', 'reset-request', 429, undefined, 'Please wait before requesting another code.'],
  ['wrong, expired or exhausted OTP shares 400', 'verify', 400, undefined, 'This code could not be verified. Check it or request a new one.'],
  ['activation OTP failure shares 400', 'activate', 400, undefined, 'This code could not be verified. Check it or request a new one.'],
  ['invalid request 400', 'login', 400, undefined, 'Check the information you entered and try again.'],
  ['registration conflict 409', 'register', 409, undefined, 'This email is already registered.'],
  ['registration inside the code cooldown (REG-01)', 'register', 429, 'OTP_COOLDOWN', authCopy.registerCooldown],
  ['registration over the attempt limit does not claim that a code was sent', 'register', 429, undefined, authCopy.registerLimited],
  ['setup without a valid verification asks for a new code', 'complete', 400, 'VERIFICATION_REQUIRED', authCopy.verificationRequired],
  ['another setup error keeps the generic text', 'complete', 400, undefined, 'Check the information you entered and try again.'],
  ['unclassified status', 'verify', 404, undefined, 'The request could not be completed. Please try again.'],
  ['Google sign-in 503 says Google is unavailable (TC-F01-012)', 'google', 503, undefined, 'Google sign-in is currently unavailable. Please use your email and password.'],
  ['Google sign-in keeps the generic sign-in errors', 'google', 401, undefined, 'Invalid email or password.'],
  ['Google sign-in 500 stays the generic server error', 'google', 500, undefined, authCopy.server],
  ['a 503 outside Google sign-in stays the generic server error', 'login', 503, undefined, authCopy.server],
  ['500 failure', 'login', 500, undefined, authCopy.server],
  ['503 failure', 'resend', 503, undefined, authCopy.server],
  ['network failure', 'reset-request', null, undefined, authCopy.network],
];

for (const [name, action, status, code, text] of scenarios) {
  test(name, () => assert.equal(authRequestMessage(action, status, code), text));
}

test('auth responses ignore raw Backend text and handle empty or non-JSON responses', async () => {
  for (const body of ['{"error":"This account is disabled"}', '', '<html>private message</html>']) {
    assert.equal(await authResponseMessage('login', new Response(body, { status: 401 })), 'Invalid email or password.');
  }
});

// Every auth screen announces its one alert area to screen readers (role="alert" for errors, role="status" for notices).
test('each auth screen announces its error and notice areas', () => {
  for (const view of ['LoginView', 'RegisterView', 'ActivateView', 'ForgotPasswordView']) {
    let source = readFileSync(new URL(`../src/features/auth/components/${view}.tsx`, import.meta.url), 'utf8');
    if (source.includes('AuthFlowFeedback')) source += readFileSync(new URL('../src/features/auth/components/AuthFlowLayout.tsx', import.meta.url), 'utf8');
    if (source.includes('AuthToast')) source += readFileSync(new URL('../src/features/auth/components/AuthToast.tsx', import.meta.url), 'utf8');
    assert.match(source, /role="alert"|\? 'status' : 'alert'/, `${view} has an alert area`);
    assert.match(source, /role="status"|\? 'status'|\? 'status' :/, `${view} has a status area`);
  }
});

test('registration goes on to the code step for 202 and 429, and stops for 409 (REG-01)', async t => {
  const answer = async (status: number, body: object) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status }));
    const { continueToCode, code } = await authService.requestRegistration('person@example.invalid');
    return { continueToCode, message: english(code) };
  };
  assert.equal((await answer(202, { message: 'Verification email sent' })).continueToCode, true);
  assert.deepEqual(await answer(429, { error: 'Wait', code: 'OTP_COOLDOWN' }), { continueToCode: true, message: authCopy.registerCooldown });
  assert.deepEqual(await answer(409, { error: 'Email already exists' }), { continueToCode: false, message: 'This email is already registered.' });
});

/** A service answer with its code written the way an English page shows it. */
async function shown<T extends { code: PlainKey }>(answer: Promise<T>) {
  const { code, ...rest } = await answer;
  return { ...rest, message: english(code) };
}

test('the verification token goes from the code step to account setup, and a refused setup asks to verify again', async t => {
  const sent: unknown[] = [];
  let answer = new Response(JSON.stringify({ message: 'Account verified', verificationToken: 'fixture-token' }), { status: 200 });
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => { sent.push(JSON.parse(String(options.body))); return answer; });
  assert.deepEqual(await shown(authService.verifyOtp('Person@example.invalid ', '123456')), { success: true, message: 'Email verified.', verificationToken: 'fixture-token' });

  const setup = { email: 'Person@example.invalid', name: ' Person ', password: 'FixturePassword12', verificationToken: 'fixture-token' };
  answer = new Response(JSON.stringify({ message: 'Registration complete' }), { status: 200 });
  assert.deepEqual(await shown(authService.completeRegistration(setup)), { success: true, verificationRequired: false, message: 'Account registration completed successfully.' });
  assert.deepEqual(sent[1], { email: 'person@example.invalid', name: 'Person', password: 'FixturePassword12', verificationToken: 'fixture-token' });

  answer = new Response(JSON.stringify({ error: 'Raw backend text', code: 'VERIFICATION_REQUIRED' }), { status: 400 });
  assert.deepEqual(await shown(authService.completeRegistration(setup)), { success: false, verificationRequired: true, message: authCopy.verificationRequired });
  answer = new Response(JSON.stringify({ error: 'Raw backend text' }), { status: 400 });
  assert.equal((await authService.completeRegistration(setup)).verificationRequired, false);
});

test('registration does not ask to accept documents that do not exist', () => {
  const source = readFileSync(new URL('../src/features/auth/components/RegisterView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /reg-terms|Terms of Service|Privacy Policy|agreeTerms/);
});

test('reset confirmation copy is generic for eligible and ineligible accounts', () => {
  assert.equal(authCopy.resetRequested, "If an account exists for this email, we've sent a verification code.");
});

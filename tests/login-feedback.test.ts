import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authCopy, authRequestMessage } from '../src/features/auth/authMessages';
import { loginCopy, loginErrorFeedback } from '../src/features/auth/loginFeedback';

test('Login preserves the generic identity response for all 401 outcomes', () => {
  for (const code of [undefined, 'STORE_INACTIVE', 'ACCOUNT_DISABLED']) {
    assert.deepEqual(loginErrorFeedback(authRequestMessage('login', 401, code)), {
      kind: 'error', title: 'Invalid credentials', message: 'Incorrect email or password. Please try again.',
    });
  }
});

test('Login distinguishes a confirmed inactive Store from an ambiguous 403', () => {
  assert.equal(loginErrorFeedback(authRequestMessage('login', 403, 'STORE_INACTIVE')).title, 'Store unavailable');
  assert.deepEqual(loginErrorFeedback(authRequestMessage('login', 403)), { kind: 'error', title: 'Access restricted', message: "Please contact your administrator for assistance." });
  assert.notEqual(loginErrorFeedback(authRequestMessage('login', 401)).message, loginErrorFeedback(authRequestMessage('login', 403)).message);
});

test('access denial never invents a locked-account or role-specific reason', () => {
  for (const provider of ['email', 'google'] as const) {
    for (const code of [undefined, 'ACCOUNT_DISABLED', 'ACCOUNT_LOCKED', 'UNKNOWN_CODE']) {
      const feedback = loginErrorFeedback(authRequestMessage('login', 403, code), provider);
      assert.equal(feedback.title, 'Access restricted');
      assert.equal(feedback.message, "Please contact your administrator for assistance.");
    }
    assert.equal(loginErrorFeedback(authRequestMessage('login', 403, 'STORE_INACTIVE'), provider).title, 'Store unavailable');
  }
});

test('Login network and rate-limit feedback is actionable without blaming the user', () => {
  assert.deepEqual(loginErrorFeedback(authCopy.network), { kind: 'warning', title: 'Connection problem', message: "Unable to connect. Please try again." });
  assert.deepEqual(loginErrorFeedback(authRequestMessage('login', 429)), { kind: 'warning', title: 'Too many sign-in attempts', message: 'Please wait a few minutes before trying again.' });
});

test('Google unavailable and failed sign-in stay in provider-specific language', () => {
  assert.equal(loginErrorFeedback(authRequestMessage('google', 503), 'google').message, loginCopy.googleUnavailable);
  assert.equal(loginErrorFeedback(authRequestMessage('google', 401), 'google').message, loginCopy.googleFailed);
  assert.equal(loginErrorFeedback(authRequestMessage('google', 500), 'google').message, loginCopy.googleFailed);
  assert.equal(loginErrorFeedback(authRequestMessage('google', 429), 'google').title, 'Too many sign-in attempts');
  assert.equal(loginErrorFeedback(authCopy.network, 'google').title, 'Connection problem');
  assert.equal(loginErrorFeedback(authRequestMessage('google', 403, 'STORE_INACTIVE'), 'google').title, 'Store unavailable');
});

test('unknown errors and raw server data never reach Login feedback', () => {
  for (const error of [undefined, null, 'secret-token raw exception HTTP 401', new Error('private stack'), { code: 'ACCOUNT_DISABLED' }]) {
    assert.equal(loginErrorFeedback(error).message, "Please try again later.");
    assert.equal(loginErrorFeedback(error, 'google').message, loginCopy.googleFailed);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authRequestCode } from '../src/features/auth/authMessages';
import { loginCopy, shownFeedback } from './support/englishAuth';

test('Login preserves the generic identity response for all 401 outcomes', () => {
  for (const code of [undefined, 'STORE_INACTIVE', 'ACCOUNT_DISABLED']) {
    assert.deepEqual(shownFeedback(authRequestCode('login', 401, code)), {
      kind: 'error', title: 'Invalid credentials', message: 'Incorrect email or password. Please try again.',
    });
  }
});

test('Login distinguishes a confirmed inactive Store from an ambiguous 403', () => {
  assert.equal(shownFeedback(authRequestCode('login', 403, 'STORE_INACTIVE')).title, 'Store unavailable');
  assert.deepEqual(shownFeedback(authRequestCode('login', 403)), { kind: 'error', title: 'Access restricted', message: "Please contact your administrator for assistance." });
  assert.notEqual(shownFeedback(authRequestCode('login', 401)).message, shownFeedback(authRequestCode('login', 403)).message);
});

test('access denial never invents a locked-account or role-specific reason', () => {
  for (const provider of ['email', 'google'] as const) {
    for (const code of [undefined, 'ACCOUNT_DISABLED', 'ACCOUNT_LOCKED', 'UNKNOWN_CODE']) {
      const feedback = shownFeedback(authRequestCode('login', 403, code), provider);
      assert.equal(feedback.title, 'Access restricted');
      assert.equal(feedback.message, "Please contact your administrator for assistance.");
    }
    assert.equal(shownFeedback(authRequestCode('login', 403, 'STORE_INACTIVE'), provider).title, 'Store unavailable');
  }
});

test('Login network and rate-limit feedback is actionable without blaming the user', () => {
  assert.deepEqual(shownFeedback('auth.network'), { kind: 'warning', title: 'Connection problem', message: "Unable to connect. Please try again." });
  assert.deepEqual(shownFeedback(authRequestCode('login', 429)), { kind: 'warning', title: 'Too many sign-in attempts', message: 'Please wait a few minutes before trying again.' });
});

test('Google unavailable and failed sign-in stay in provider-specific language', () => {
  assert.equal(shownFeedback(authRequestCode('google', 503), 'google').message, loginCopy.googleUnavailable);
  assert.equal(shownFeedback(authRequestCode('google', 401), 'google').message, loginCopy.googleFailed);
  assert.equal(shownFeedback(authRequestCode('google', 500), 'google').message, loginCopy.googleFailed);
  assert.equal(shownFeedback(authRequestCode('google', 429), 'google').title, 'Too many sign-in attempts');
  assert.equal(shownFeedback('auth.network', 'google').title, 'Connection problem');
  assert.equal(shownFeedback(authRequestCode('google', 403, 'STORE_INACTIVE'), 'google').title, 'Store unavailable');
});

test('unknown errors and raw server data never reach Login feedback', () => {
  for (const error of [undefined, null, 'secret-token raw exception HTTP 401', new Error('private stack'), { code: 'ACCOUNT_DISABLED' }]) {
    assert.equal(shownFeedback(error).message, "Please try again later.");
    assert.equal(shownFeedback(error, 'google').message, loginCopy.googleFailed);
  }
});

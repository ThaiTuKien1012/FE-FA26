// node --import tsx tests/profile.browser.mjs with Vite serving locally
// All API requests are intercepted. Set PASPM_PROFILE_EVIDENCE to save screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { samplePngBase64 } from './image-fixtures.mjs';
import { storefrontFixture, STOREFRONT_SLUG } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN ?? 'http://127.0.0.1:3000';
const evidence = process.env.PASPM_PROFILE_EVIDENCE;
const profile = await mkdtemp(join(tmpdir(), 'paspm-profile-'));
const chrome = spawn(process.env.SESSION_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const pause = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));
const roles = [
  { code: 'SYSTEM_ADMIN', label: 'System Administrator', name: 'Morgan Shaw', store: null, scope: 'System-wide access' },
  { code: 'STORE_ADMIN', label: 'Store Administrator', name: 'Alex Harper', store: 1, scope: 'Pine Market' },
  { code: 'MERCHANDISER', label: 'Merchandiser', name: 'Sam Rivera', store: 1, scope: 'Pine Market' },
  { code: 'END_CUSTOMER', label: 'End Customer', name: 'Jamie Ellis', store: null, scope: 'No assigned store' },
];
const calls = [], errors = [];
const pending = new Map();
let ws, nextId = 0, role = roles[0], closing = false;
let avatar = false, avatarError = false, meMode = 'ok', googleError = false, passwordError = false, signedIn = false;

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('CDP timeout: ' + method));
    }, method === 'Page.captureScreenshot' ? 40000 : 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  const { pathname: path } = url;
  const { method } = request;
  if (!path.startsWith('/api/') || url.origin !== origin) {
    if (url.origin === origin && !path.startsWith('/videos/')) return call('Fetch.continueRequest', { requestId });
    return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  }
  calls.push({ path, method });
  const headers = [{ name: 'Content-Type', value: 'application/json' }];
  let status = 200, body;
  const storefront = storefrontFixture(path, method);
  if (path === '/api/auth/refresh' && !signedIn) {
    status = 401;
    body = { error: 'No fixture session.' };
  } else if (path === '/api/auth/login' || path === '/api/auth/refresh') {
    signedIn = true;
    body = { accessToken: 'fixture-token', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Strict' });
  } else if (path === '/api/auth/me') {
    await pause(meMode === 'hold' ? 700 : 0);
    if (meMode === 'error') status = 500;
    body = { userId: 12, name: role.name, email: 'reviewer@example.invalid', roleCode: role.code, storeId: role.store,
      status: 'ACTIVE', emailVerified: true, avatarUrl: avatar ? '/api/users/12/avatar' : null };
  } else if (path === '/api/store/profile') {
    assert.ok(role.store, 'Only assigned staff read the Store profile');
    body = { storeId: role.store, name: role.scope, status: 'ACTIVE' };
  } else if (path === '/api/users/12/avatar') {
    return call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: samplePngBase64 });
  } else if (path === '/api/users/me/avatar' && method === 'PUT') {
    await pause(200);
    status = avatarError ? 400 : 200;
    avatar = !avatarError;
    body = avatarError ? { error: 'Unable to upload fixture photo.' } : { avatarUrl: '/api/users/12/avatar' };
  } else if (path === '/api/auth/google/link' && method === 'POST') {
    assert.deepEqual(JSON.parse(request.postData), { idToken: 'fixture-google' });
    await pause(200);
    status = googleError ? 409 : 200;
    body = googleError ? { error: 'Unable to link fixture Google account.' } : { message: 'Identity linked' };
  } else if (path === '/api/auth/password/change' && method === 'POST') {
    assert.deepEqual(JSON.parse(request.postData), { currentPassword: 'OldFixturePassword12', newPassword: 'NewFixturePassword34' });
    await pause(200);
    status = passwordError ? 400 : 200;
    body = passwordError ? { error: 'Current password is incorrect.' } : { message: 'Password changed.' };
    if (!passwordError) signedIn = false;
  } else if (path === '/api/auth/logout' || path === '/api/auth/logout-all') {
    signedIn = false;
    body = { message: 'Logged out' };
    headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=; Max-Age=0; Path=/' });
  } else if (storefront) {
    ({ status, body } = storefront);
  } else {
    assert.equal(method, 'GET', 'Unexpected fixture write: ' + path);
    status = 404;
    body = { error: 'Read outside this fixture.' };
  }
  await call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: headers, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
  return result.result.value;
}

async function until(expression) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await evaluate(expression)) return;
    await pause();
  }
  throw new Error('UI timeout: ' + expression);
}

const has = text => until(`document.body?.innerText.includes(${JSON.stringify(text)})`);
const button = (text, scope = 'document') =>
  `[...${scope}.querySelectorAll('button')].find(button=>!button.disabled&&button.getClientRects().length&&button.textContent.trim()===${JSON.stringify(text)})`;

async function click(text, scope) {
  const expression = button(text, scope);
  await until('Boolean(' + expression + ')');
  await evaluate(expression + '.click()');
}

async function input(selector, value) {
  await evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
}

async function capture(name) {
  if (!evidence) return;
  const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, optimizeForSpeed: true });
  await writeFile(join(evidence, name + '.png'), Buffer.from(data, 'base64'));
}

const viewport = (width, height = 1080) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const navigate = path => call('Page.navigate', { url: origin + path });
const route = path => evaluate(`history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new Event('popstate'))`);
async function brand(full) {
  await until('!!document.querySelector(\'header img[src="/paspm.svg"], aside img[src="/paspm.svg"]\')?.naturalWidth');
  await has('PASPM');
  if (full) await has('Retail Intelligence');
  assert.equal(await evaluate(`(() => {
    const mark = document.querySelector('[data-brand-variant]');
    const [icon, text] = [...mark.children].map(child => child.getBoundingClientRect());
    const size = { homepage: 45, overlay: 43, compact: 41 }[mark.dataset.brandVariant];
    const actions = mark.closest('header')?.querySelector('.fm-header-actions')?.getBoundingClientRect();
    const bounds = mark.getBoundingClientRect();
    if (actions && bounds.right > actions.left && bounds.bottom > actions.top && actions.bottom > bounds.top) return false;
    return icon.height === size && text.height === size && icon.top === text.top &&
      text.left - icon.right >= 10 && text.left - icon.right <= 12;
  })()`), true, 'The logo icon matches the full two-line wordmark');
  assert.equal(await evaluate('document.querySelector(\'link[rel="icon"]\').getAttribute("href")'), '/paspm.svg');
  assert.equal(await evaluate('/RetailSpace|HUPM/.test(document.body.innerText)'), false);
}

async function openProfile() {
  await until('!!document.querySelector(\'button[aria-label="Account menu"]\')');
  await evaluate('document.querySelector(\'button[aria-label="Account menu"]\').click()');
  await click('Profile & Security');
  await until('location.pathname === "/profile" && document.querySelector(".profile-page h1")?.textContent === "Profile & Security"');
}

try {
  if (evidence) await mkdir(evidence, { recursive: true });
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const command = pending.get(message.id);
      if (!command) return;
      pending.delete(message.id);
      clearTimeout(command.timer);
      if (message.error) command.reject(new Error(message.error.message));
      else command.resolve(message.result);
    } else if (message.method === 'Fetch.requestPaused') {
      void fixture(message.params).catch(async error => {
        if (!closing && error.message !== 'Invalid InterceptionId.') errors.push(error.message);
        await call('Fetch.failRequest', { requestId: message.params.requestId, errorReason: 'Failed' }).catch(() => {});
      });
    }
  });
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.fixtureDocument = crypto.randomUUID();
    window.google = { accounts: { id: {
      initialize: options => { window.fixtureGoogleCallback = options.callback; },
      prompt: () => window.fixtureGoogleCallback({ credential: 'fixture-google' }),
      renderButton: () => {}
    } } };
  ` });
  await viewport(1440);
  for (const [path, heading, screenshot] of [
    ['/customer-home', 'Explore', 'guest-storefront'],
    ['/register', 'Create your account'],
    ['/forgot-password', 'Reset your password'],
    ['/login', 'Sign in to your account', 'auth-login'],
  ]) {
    await viewport(1440);
    await navigate(path);
    await has(heading);
    await brand(true);
    if (screenshot) {
      await capture(screenshot);
      for (const width of [390, 768, 1024]) {
        await viewport(width);
        await until('innerWidth === ' + width);
        await brand(true);
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, screenshot + ' ' + width);
        if (width === 390) await capture(screenshot + '-390');
      }
    }
  }

  for (const nextRole of roles) {
    role = nextRole;
    avatar = false;
    await viewport(1440);
    const previousDocument = await evaluate('window.fixtureDocument');
    await navigate('/login');
    await until(`!!window.fixtureDocument && window.fixtureDocument !== ${JSON.stringify(previousDocument)}`);
    await has('Sign in to your account');
    await input('input[type=email]', 'reviewer@example.invalid');
    await input('input[type=password]', 'OldFixturePassword12');
    await evaluate('document.querySelector("input[type=password]").form.requestSubmit()');
    await until('location.pathname !== "/login" && !!document.querySelector(\'button[aria-label="Account menu"]\')');
    if (role.code === 'END_CUSTOMER') await route('/customer-home?store=' + STOREFRONT_SLUG);
    const previous = await evaluate('location.pathname + location.search');
    await brand(true);
    await openProfile();
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".profile-header button")].map(button => button.textContent.trim())'), ['Refresh', 'Sign out']);
    await until(`document.querySelector(".profile-name")?.textContent === ${JSON.stringify(role.name)}`);
    await has(role.label);
    await has(role.scope);
    assert.equal(await evaluate('document.querySelector(".profile-status").textContent'), 'Active');
    assert.equal(await evaluate('document.querySelector(".profile-page").innerText.split("reviewer@example.invalid").length'), 2);
    assert.equal(await evaluate('document.querySelector(".profile-page").innerText.includes("Google account linked.")'), false);
    await capture('profile-' + role.code.toLowerCase().replaceAll('_', '-') + '-1440');

    for (const width of [390, 768, 1024, 1440]) {
      await viewport(width, width === 390 ? 1800 : 1080);
      await until('innerWidth === ' + width);
      await brand(true);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, role.label + ' ' + width);
      if (role.code === 'STORE_ADMIN' && width === 390) await capture('profile-store-admin-390');
    }
    await evaluate('history.back()');
    await until(`location.pathname + location.search === ${JSON.stringify(previous)} && !document.querySelector(".profile-page")`);
    await openProfile();
    await has(role.scope);

    if (role.code === 'STORE_ADMIN') {
      meMode = 'hold';
      await click('Refresh');
      await has('Loading account information…');
      assert.equal(await evaluate('!!document.querySelector(".profile-status")'), false);
      await has(role.scope);
      meMode = 'error';
      await click('Refresh');
      await has('Unable to load account information.');
      assert.equal(await evaluate('!!document.querySelector(".profile-status")'), false);
      meMode = 'ok';
      await click('Refresh');
      await has(role.scope);

      const selectPhoto = '(() => { const field = document.querySelector(".profile-page input[type=file]"); const files = new DataTransfer(); files.items.add(new File([Uint8Array.from(atob(' +
        JSON.stringify(samplePngBase64) + '), c => c.charCodeAt(0))], "fixture.png", {type:"image/png"})); field.files=files.files; field.dispatchEvent(new Event("change", {bubbles:true})); })()';
      avatarError = true;
      await evaluate(selectPhoto);
      await has('Unable to upload fixture photo.');
      avatarError = false;
      await evaluate(selectPhoto);
      await until('document.querySelector(".profile-avatar img")?.naturalWidth > 0');

      googleError = true;
      await click('Link Google account');
      await has('Unable to link fixture Google account.');
      googleError = false;
      await click('Link Google account');
      await has('Google account linked.');

      await click('Show passwords');
      assert.equal(await evaluate('document.querySelector(".profile-current-password input").type'), 'text');
      await click('Hide passwords');
      await input('input[autocomplete=current-password]', 'OldFixturePassword12');
      await input('input[aria-describedby=profile-password-requirements]', 'Aa1' + 'ế'.repeat(25));
      await has('Too long');
      await input('input[aria-describedby=profile-password-requirements]', 'NewFixturePassword34');
      await input('.profile-new-passwords label:last-child input', 'MismatchedPassword12');
      await has('The new passwords do not match.');
      assert.equal(await evaluate('document.querySelector(".profile-password-form button[type=submit]").disabled'), true);
      await input('.profile-new-passwords label:last-child input', 'NewFixturePassword34');
      await has('Meets requirements');
      passwordError = true;
      await click('Change password');
      await has('Current password is incorrect.');
      passwordError = false;
      await click('Change password');
      await has('Password changed. Please sign in again.');
    } else if (role.code === 'END_CUSTOMER') {
      const logoutCount = calls.filter(call => call.path === '/api/auth/logout-all').length;
      await click('Sign out all devices');
      await has('Sign out all devices?');
      await click('Cancel', 'document.querySelector("dialog")');
      assert.equal(calls.filter(call => call.path === '/api/auth/logout-all').length, logoutCount);
      await click('Sign out all devices');
      await click('Sign out all devices', 'document.querySelector("dialog")');
      await has('Sign in to your account');
      await until('location.pathname === "/login"');
      assert.equal(calls.filter(call => call.path === '/api/auth/logout-all').length, logoutCount + 1);
    } else {
      await click('Sign out', 'document.querySelector(".profile-page")');
      await has('Sign in to your account');
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS', roles: roles.map(({ label }) => label), viewports: [390, 768, 1024, 1440], interceptedRequests: calls.length, evidence }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ error: error.message, fixtureErrors: errors, recentCalls: calls.slice(-8) }, null, 2));
  if (ws?.readyState === WebSocket.OPEN) await capture('fixture-failure').catch(() => {});
  throw error;
} finally {
  closing = true;
  if (ws?.readyState === WebSocket.OPEN) {
    await Promise.race([call('Browser.close').catch(() => {}), pause(500)]);
    ws.close();
  }
  if (chrome.exitCode === null) await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), pause(1000)]);
  if (chrome.exitCode === null) chrome.kill();
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
}

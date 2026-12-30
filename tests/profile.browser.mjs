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
  { code: 'END_CUSTOMER', label: 'Customer', name: 'Jamie Ellis', store: null, scope: 'No assigned store' },
];
const calls = [], errors = [];
const pending = new Map();
let ws, nextId = 0, role = roles[0], closing = false;
let avatar = false, avatarError = false, meMode = 'ok', googleError = false, passwordError = false, signedIn = false;
let avatarStatus = 200, issuedToken = 0, holdAvatar = false, storeUnavailable = false;
const avatarPath = () => '/api/users/' + (12 + roles.indexOf(role)) + '/avatar';
const avatarReads = () => calls.filter(call => /^\/api\/users\/\d+\/avatar$/.test(call.path)).length;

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
    body = { accessToken: 'fixture-token-' + ++issuedToken, expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Strict' });
  } else if (path === '/api/auth/me') {
    await pause(meMode === 'hold' ? 700 : 0);
    if (meMode === 'error') status = 500;
    body = { userId: 12 + roles.indexOf(role), name: role.name, email: 'reviewer@example.invalid', roleCode: role.code, storeId: role.store,
      status: meMode === 'inactive' ? 'INACTIVE' : 'ACTIVE', emailVerified: true, avatarUrl: avatar ? avatarPath() : null };
    if (meMode === 'expire') {
      meMode = 'ok';
      status = 401;
      headers.push({ name: 'WWW-Authenticate', value: 'Bearer error="invalid_token"' });
    }
  } else if (path === '/api/store/profile') {
    assert.ok(role.store, 'Only assigned staff read the Store profile');
    if (storeUnavailable) status = 503;
    body = { storeId: role.store, name: role.scope, status: 'ACTIVE' };
  } else if (/^\/api\/users\/\d+\/avatar$/.test(path)) {
    assert.equal(path, avatarPath());
    assert.equal(url.search, '');
    assert.equal(Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'authorization')?.[1], 'Bearer fixture-token-' + issuedToken);
    while (holdAvatar && !closing) await pause();
    return call('Fetch.fulfillRequest', { requestId, responseCode: avatarStatus, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: avatarStatus === 200 ? samplePngBase64 : '' });
  } else if (path === '/api/users/me/avatar' && method === 'PUT') {
    await pause(200);
    status = avatarError ? 400 : 200;
    if (!avatarError) avatar = true;
    body = avatarError ? { error: 'Unable to upload fixture photo.' } : { avatarUrl: avatarPath() };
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
  // The customer header shows the name alone; other pages keep the tagline.
  const customer = await evaluate('!!document.querySelector(\'[data-brand-variant="customer"]\')');
  if (full && !customer) await has('Retail Intelligence');
  if (customer) assert.equal(await evaluate('document.querySelector(".customer-header").innerText.includes("Retail Intelligence")'), false);
  assert.equal(await evaluate(`(() => {
    const mark = document.querySelector('[data-brand-variant]');
    const [icon, text] = [...mark.children].map(child => child.getBoundingClientRect());
    const size = { homepage: 45, overlay: 43, compact: 41, customer: 40 }[mark.dataset.brandVariant];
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
    [`/customer-home?store=${STOREFRONT_SLUG}`, 'Explore', 'guest-storefront'],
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

  for (const [index, nextRole] of [roles[0], roles[0], roles[0], roles[0], roles[2], roles[1], roles[3]].entries()) {
    role = nextRole;
    avatar = role !== roles[2];
    avatarStatus = index === 2 ? 404 : 200;
    holdAvatar = index === 3;
    const beforeAvatarReads = avatarReads();
    await viewport(1440);
    const previousDocument = await evaluate('window.fixtureDocument');
    await navigate('/login');
    await until(`!!window.fixtureDocument && window.fixtureDocument !== ${JSON.stringify(previousDocument)}`);
    await has('Sign in to your account');
    await input('input[type=email]', 'reviewer@example.invalid');
    await input('input[type=password]', 'OldFixturePassword12');
    await evaluate('document.querySelector("input[type=password]").form.requestSubmit()');
    await until('location.pathname !== "/login" && !!document.querySelector(\'button[aria-label="Account menu"]\')');
    const accountButton = 'document.querySelector(\'button[aria-label="Account menu"]\')';
    if (holdAvatar) {
      const deadline = Date.now() + 5000;
      while (avatarReads() === beforeAvatarReads && Date.now() < deadline) await pause();
      assert.equal(avatarReads(), beforeAvatarReads + 1);
      await evaluate('document.querySelector(\'[data-purpose="user-profile-badge"] button[aria-label="Sign out"]\').click()');
      await until('location.pathname === "/customer-home" && !!document.querySelector(".customer-sign-in") && !document.querySelector(\'button[aria-label="Account menu"]\')');
      await has('Signed out successfully.');
      holdAvatar = false;
      continue;
    } else if (avatar && avatarStatus === 200) {
      await until(`${accountButton}.querySelector('img')?.naturalWidth > 0`);
      assert.equal(avatarReads(), beforeAvatarReads + 1, 'One shared avatar fetch after login');
      assert.equal(await evaluate('[localStorage, sessionStorage].some(storage => Object.values(storage).some(value => value.includes("blob:") || value.includes("fixture-token-")))'), false);
    } else {
      assert.equal(await evaluate(`${accountButton}.querySelector('img')`), null);
    }
    if (role.code === 'END_CUSTOMER') await route('/customer-home?store=' + STOREFRONT_SLUG);
    const previous = await evaluate('location.pathname + location.search');
    await brand(true);
    if (role !== roles[3]) {
      await until('!!document.querySelector(\'button[aria-label="Open Profile & Security"]\')');
      if (role === roles[2]) {
        await call('Page.bringToFront');
        await evaluate('document.querySelector(\'button[aria-label="Open Profile & Security"]\').focus()');
        await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      } else {
        await evaluate('document.querySelector(\'button[aria-label="Open Profile & Security"] p\').click()');
      }
      await until('location.pathname === "/profile"');
    } else await openProfile();
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".profile-header button")].map(button => button.textContent.trim())'), ['Refresh', 'Sign out']);
    await until(`document.querySelector(".profile-name")?.textContent === ${JSON.stringify(role.name)}`);
    await has(role.label);
    await has('Verified email');
    await has('Email address');
    await has('Change photo');
    assert.equal(await evaluate('!!document.querySelector(".profile-account h2")'), false);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".profile-security h3")].map(node => node.textContent)'), ['Email and password', 'Google account', 'Device sessions']);
    if (role.store) await has(role.scope);
    else assert.equal(await evaluate('!!document.querySelector(".profile-facts")'), false);
    assert.equal(avatarReads(), beforeAvatarReads + Number(avatar), 'Opening Profile shares the existing avatar request');
    await has('Account type');
    await has('Account status');
    assert.equal(await evaluate('document.querySelector(".profile-active-status").textContent'), 'Active');
    if (role.code === 'END_CUSTOMER') {
      assert.equal(await evaluate('!!document.querySelector(".customer-header") && !document.querySelector("aside")'), true, 'Customers get the customer header, not the staff shell');
      assert.equal(await evaluate('document.querySelector(\'select[aria-label="Current store"]\').value'), STOREFRONT_SLUG);
      await evaluate(`${accountButton}.click()`);
      assert.equal(await evaluate('document.querySelector(\'[aria-label="Account actions"]\').innerText.includes("Customer")'), true);
      await evaluate(`${accountButton}.click()`);
      assert.equal(await evaluate('/Retail Loyalty Customer|End.Customer|Storefront Kiosk/.test(document.body.innerText)'), false);
    }
    assert.equal(await evaluate('document.querySelector(".profile-page").innerText.split("reviewer@example.invalid").length'), 2);
    assert.equal(await evaluate('!!document.querySelector(".profile-security .profile-positive")'), false);
    await capture('profile-' + role.code.toLowerCase().replaceAll('_', '-') + '-1440');

    for (const width of [390, 768, 1024, 1440]) {
      await viewport(width, width === 390 ? 1800 : 1080);
      await until('innerWidth === ' + width);
      await brand(true);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, role.label + ' ' + width);
      assert.equal(await evaluate(`(() => {
        const [identity, details] = [...document.querySelector('.profile-account-layout').children].map(panel => panel.getBoundingClientRect());
        return innerWidth <= 540
          ? identity.bottom < details.top && identity.width === details.width
          : identity.right < details.left && Math.abs(identity.width / (identity.width + details.width) - 0.38) < 0.001;
      })()`), true, 'Account columns at ' + width);
      assert.equal(await evaluate(`(() => {
        const [left, right] = [...document.querySelector('.profile-settings').children].map(card => card.getBoundingClientRect());
        return innerWidth >= 1100
          ? left.top === right.top && left.bottom === right.bottom && Math.abs(left.width / (left.width + right.width) - 0.6) < 0.001
          : left.bottom < right.top && left.width === right.width;
      })()`), true, 'Security and password card layout at ' + width);
      if (role.code === 'STORE_ADMIN' && width === 390) {
        await capture('profile-store-admin-390');
        assert.equal(await evaluate(`(() => {
          const name = document.querySelector('.profile-name');
          const email = document.querySelector('.profile-email > span:first-child');
          const original = [name.textContent, email.textContent];
          name.textContent = 'LongAccountName'.repeat(12);
          email.textContent = 'longaddress'.repeat(12) + '@example.invalid';
          const fits = [name, email].every(node => node.scrollWidth <= node.clientWidth);
          [name.textContent, email.textContent] = original;
          return fits;
        })()`), true, 'Long names and addresses wrap inside the mobile card');
      }
    }
    if (role.code === 'END_CUSTOMER') await click('Continue shopping');
    else await evaluate('history.back()');
    await until(`location.pathname + location.search === ${JSON.stringify(previous)} && !document.querySelector(".profile-page")`);
    await openProfile();
    await until('!!document.querySelector(".profile-name")');

    if (role.code === 'STORE_ADMIN') {
      const measure = () => evaluate(`['main h1', 'main h1 + p'].map(selector => {
        const node = document.querySelector(selector), style = getComputedStyle(node), rect = node.getBoundingClientRect();
        return [style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing, style.color, style.marginTop, rect.x, rect.y];
      })`);
      const profileType = await measure();
      for (const [path, heading, file] of [
        ['/store/inventory', 'Product Management', 'f02-1440'],
        ['/store/dashboard', 'Store Dashboard', 'f11-1440'],
      ]) {
        await route(path);
        await until(`document.querySelector('main h1')?.textContent === ${JSON.stringify(heading)}`);
        assert.deepEqual((await measure())[0], profileType[0], heading + ' title matches Profile');
        await capture(file);
      }
      await openProfile();
      await has(role.scope);
      const reopen = async mode => {
        await route(previous);
        await until('!document.querySelector(".profile-page")');
        meMode = mode;
        await openProfile();
      };
      const beforeReload = avatarReads();
      await call('Page.reload');
      await has(role.scope);
      await until('document.querySelector(".profile-avatar img")?.naturalWidth > 0');
      assert.equal(avatarReads(), beforeReload + 1, 'Reload restores the session and loads its avatar once');
      const beforeRotation = await evaluate('document.querySelector(".profile-avatar img").src');
      const beforeRefreshToken = issuedToken;
      await reopen('expire');
      await has(role.scope);
      assert.equal(issuedToken, beforeRefreshToken + 1, 'Expired access token rotated');
      assert.equal(await evaluate('document.querySelector(".profile-avatar img").src'), beforeRotation);
      assert.equal(avatarReads(), beforeReload + 1);
      meMode = 'hold';
      await click('Refresh', 'document.querySelector(".profile-header")');
      await has('Loading your information…');
      assert.equal(await evaluate('!!document.querySelector(".profile-name")'), false);
      await has(role.scope);
      meMode = 'error';
      await click('Refresh', 'document.querySelector(".profile-header")');
      await has('We couldn’t load your personal information.');
      assert.equal(await evaluate('!!document.querySelector(".profile-name")'), false);
      meMode = 'ok';
      await click('Retry');
      await has(role.scope);
      storeUnavailable = true;
      await reopen('inactive');
      await has('Inactive');
      assert.equal(await evaluate('!!document.querySelector(".profile-active-status")'), false);
      await has('Store name unavailable');
      assert.equal(await evaluate('document.querySelector(".profile-facts").innerText.includes("Store ID")'), false);
      storeUnavailable = false;
      meMode = 'ok';
      await click('Retry');
      await has(role.scope);

      const selectPhoto = '(() => { const field = document.querySelector(".profile-page input[type=file]"); const files = new DataTransfer(); files.items.add(new File([Uint8Array.from(atob(' +
        JSON.stringify(samplePngBase64) + '), c => c.charCodeAt(0))], "fixture.png", {type:"image/png"})); field.files=files.files; field.dispatchEvent(new Event("change", {bubbles:true})); })()';
      avatarError = true;
      await evaluate(selectPhoto);
      await has('Unable to upload fixture photo.');
      avatarError = false;
      await evaluate(selectPhoto);
      await until(`document.querySelector(".profile-avatar img")?.naturalWidth > 0 && document.querySelector(".profile-avatar img").src !== ${JSON.stringify(beforeRotation)}`);
      const displayed = await evaluate(`[...document.querySelectorAll('.profile-avatar img, [data-purpose="user-profile-badge"] img, button[aria-label="Account menu"] img')].map(img => img.src)`);
      assert.equal(displayed.length, 3);
      assert.equal(new Set(displayed).size, 1);
      assert.equal(avatarReads(), beforeReload + 2, 'Upload reloads the stable URL exactly once');

      googleError = true;
      await click('Link account');
      await has('Unable to link fixture Google account.');
      googleError = false;
      await click('Link account');
      await has('Linked');

      await evaluate('document.querySelector(\'button[aria-label="Show current password"]\').click()');
      assert.equal(await evaluate('document.querySelector("#profile-current-password").type'), 'text');
      assert.equal(await evaluate('document.querySelector("#profile-new-password").type'), 'password');
      await evaluate('document.querySelector(\'button[aria-label="Hide current password"]\').click()');
      await input('input[autocomplete=current-password]', 'OldFixturePassword12');
      await input('#profile-new-password', 'Aa1' + 'ế'.repeat(25));
      await has('This password is too long.');
      await input('#profile-new-password', 'NewFixturePassword34');
      await input('#profile-confirm-password', 'MismatchedPassword12');
      await has('Passwords do not match.');
      assert.equal(await evaluate('document.querySelector(".profile-password-form button[type=submit]").disabled'), true);
      await input('#profile-confirm-password', 'NewFixturePassword34');
      assert.equal(await evaluate('document.querySelectorAll("#profile-password-requirements [data-met=true]").length'), 4);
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
      await until('location.pathname === "/customer-home" && !!document.querySelector(".customer-sign-in")');
      await has('Signed out from all devices.');
      assert.equal(calls.filter(call => call.path === '/api/auth/logout-all').length, logoutCount + 1);
    } else {
      if (role.code === 'SYSTEM_ADMIN') await click('Sign out', 'document.querySelector(".profile-header")');
      else await evaluate('document.querySelector(\'[data-purpose="user-profile-badge"] button[aria-label="Sign out"]\').click()');
      await until('location.pathname === "/customer-home" && !!document.querySelector(".customer-sign-in")');
      await has('Signed out successfully.');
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

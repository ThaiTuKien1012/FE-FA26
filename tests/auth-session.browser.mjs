// Fixture-only browser tests. ALL /api traffic is intercepted, including unknown endpoints.
// Start Vite, then npm run test:session:browser (optional PASPM_TEST_ORIGIN / SESSION_TEST_CHROME).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { storefrontFixture } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-session-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-session-preview-'));
const chrome = spawn(process.env.SESSION_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
class CDP {
  id = 0; pending = new Map(); listeners = new Map(); closed = false;
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const pending = this.pending.get(data.id); if (!pending) return;
        this.pending.delete(data.id); data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
      } else for (const listener of this.listeners.get(data.method) || []) void listener(data.params);
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      this.pending.forEach(pending => pending.reject(new Error('Browser connection closed')));
      this.pending.clear();
    });
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(name, listener) { this.listeners.set(name, [...this.listeners.get(name) || [], listener]); }
  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(error => { throw new Error(error.message + ' while evaluating: ' + expression.slice(0, 180)); });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
}
const calls = [], unexpected = [], errors = [], checks = [], pages = [];
let port, browser, first, closing = false;
const state = { serial: 0, csrf: '', refresh: '', refreshStatus: 200, network: false, holdRefresh: false, holdLogout: false, logoutStatus: 200, ttl: 3600, role: 'MERCHANDISER', loginStatus: 200, loginNetwork: false, holdLogin: false, googleStatus: 200, inactiveLogin: false };
const actorDestinations = [
  ['SYSTEM_ADMIN', '/admin/overview', 'Mining Overview'],
  ['STORE_ADMIN', '/store/profile', 'My Store'],
  ['MERCHANDISER', '/store/profile', 'My Store'],
  ['END_CUSTOMER', '/customer-home', null],
];
function user() { return { userId: 12, email: 'fixture@example.invalid', name: 'Session Fixture', roleCode: state.role, storeId: 1, status: 'ACTIVE', emailVerified: true, avatarUrl: null }; }
// Import the exact URL used by the app: Vite can append an HMR timestamp.
// Importing the bare path after an edit could instantiate a second, unrelated service.
const session = "(await (window.fixtureService ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(page, expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(50); }
  throw new Error('UI timeout: ' + label);
}
// The home page of a guest or shopper, with no account dialog over it (sign-in opens as a dialog on this page).
// Without a Store it is the Store directory; a Store home always names its Store in the address.
const guestHome = "location.pathname === '/customer-home' && !document.querySelector('dialog[open]') && !!document.querySelector('#directory-title') && !!document.querySelector('.customer-directory-card')";
const storeHome = "location.pathname + location.search === '/customer-home?store=fixture-store' && !document.querySelector('dialog[open]') && [...document.querySelectorAll('#fm-main button')].some(b => b.innerText.trim() === 'View products')";
const closeLogin = page => page.evaluate("document.querySelector('dialog[open] [aria-label=\"Close sign in\"]').click()");
const has = (page, text) => until(page, `document.body.innerText.includes(${JSON.stringify(text)})`, text);
async function noLegacyNotice(page) {
  assert.equal(await page.evaluate("!!document.querySelector('[data-session-notice]') || document.body?.innerText.includes('Session recovery cancelled. Please sign in.')"), false);
  assert.equal(await page.evaluate("[...document.querySelectorAll('[role=status],[role=alert]')].some(e=>['Signed out.','Signing out...','Signing out…'].includes(e.textContent.trim()))"), false);
  assert.equal(['Signed out.', 'Signing out...', 'Signing out…'].includes(await page.evaluate(`(async()=>${session}.getSnapshot().notice)()`)), false);
}
async function logoutMessage(page, message) {
  await page.evaluate(`(()=>{const channel=new BroadcastChannel('paspm-auth-session');channel.postMessage(${JSON.stringify(message)});channel.close()})()`);
  await sleep(120);
  await noLegacyNotice(page);
}
async function click(page, text) {
  const query = `[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&!b.disabled&&b.innerText.trim()===${JSON.stringify(text)})`;
  await until(page, `Boolean(${query})`, 'click ' + text); await page.evaluate(query + '.click()');
}
async function input(page, selector, value) {
  await page.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
async function capture(page, name) {
  if (!artifacts) return;
  const shot = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64'));
}
async function fixture(page, { requestId, request }) {
  const url = new URL(request.url);
  // Background video decoding is unrelated to session UI and can exhaust a
  // headless renderer after repeated Login mounts. Keep these fixtures deterministic.
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) {
    return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  }
  const path = url.pathname, method = request.method;
  calls.push({ path, method });
  let code = 200, body, headers = [{ name: 'Content-Type', value: 'application/json' }];
  const header = name => Object.entries(request.headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  try {
    const storefront = storefrontFixture(path, method);
    if (path === '/api/auth/login') {
      while (state.holdLogin) await sleep(20);
      assert.deepEqual(Object.keys(JSON.parse(request.postData)).sort(), ['email', 'password'], 'Login keeps its existing API payload');
      if (state.loginNetwork) return page.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
    }
    if (state.network) return page.call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    if (storefront) { code = storefront.status; body = storefront.body; }
    else if (path === '/api/auth/register' && method === 'POST') {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid' });
      if (state.registerCooldown) { code = 429; body = { error: 'Controlled raw cooldown error', code: 'OTP_COOLDOWN' }; }
      else { code = 202; body = { message: 'Verification email sent' }; }
    } else if (path === '/api/auth/otp/verify' && method === 'POST') {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid', otp: '123456' });
      body = { message: 'Account verified', verificationToken: 'fixture-verification-token' };
    } else if (path === '/api/auth/register/complete' && method === 'POST') {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid', name: 'Registration Fixture', password: 'FixturePassword12', verificationToken: 'fixture-verification-token' });
      if (state.verificationRequired) { code = 400; body = { error: 'Controlled raw verification error', code: 'VERIFICATION_REQUIRED' }; }
      else body = { message: 'Registration complete' };
    }
    else if (path === '/api/auth/password-reset/request' && method === 'POST') {
      code = 202; body = { message: 'Controlled backend success payload' };
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid' });
    } else if (path === '/api/auth/password-reset/confirm' && method === 'POST') {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid', otp: '123456', password: 'FixturePassword12' });
      if (state.allowReset) body = { message: 'Password reset' };
      else { code = 400; body = { error: 'Controlled raw OTP error' }; }
    } else if (path === '/api/auth/otp/resend' && method === 'POST' && process.argv.includes('--login-modal')) {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid', purpose: 'ADMIN_INVITE' });
      body = { message: 'Verification code sent' };
    } else if (path === '/api/auth/activate' && method === 'POST' && process.argv.includes('--login-modal')) {
      assert.deepEqual(JSON.parse(request.postData), { email: 'fixture@example.invalid', otp: '123456', password: 'FixturePassword12' });
      body = { message: 'Account activated' };
    } else if ((path === '/api/auth/login' && (state.rejectLogin || state.loginStatus !== 200)) || (path === '/api/auth/google' && state.googleStatus !== 200)) {
      code = path === '/api/auth/google' ? state.googleStatus : state.rejectLogin ? 401 : state.loginStatus;
      body = { error: 'Controlled account-specific backend text', ...(state.inactiveLogin ? { code: 'STORE_INACTIVE' } : {}) };
    } else if (['/api/auth/login', '/api/auth/google', '/api/auth/refresh'].includes(path)) {
      if (path.endsWith('/refresh')) {
        while (state.holdRefresh) await sleep(20);
        assert.equal(header('X-CSRF-Token'), state.csrf, 'CSRF must match the latest rotation');
        if (state.refreshStatus !== 200) { code = state.refreshStatus; body = { error: 'Controlled session failure' }; }
      }
      if (code === 200) {
        state.serial++; state.csrf = 'fixture-csrf-' + state.serial; state.refresh = 'fixture-refresh-' + state.serial;
        body = { accessToken: 'fixture-access-' + state.serial, expiresIn: state.ttl, tokenType: 'Bearer', csrfToken: state.csrf };
        headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=' + state.csrf + '; Path=/; SameSite=Strict' }, { name: 'Set-Cookie', value: 'PASPM-REFRESH=' + state.refresh + '; HttpOnly; Path=/; SameSite=Strict' });
      }
    } else if (path === '/api/auth/me') {
      assert.match(header('Authorization') || '', /^Bearer fixture-access-/); body = user();
    } else if (path === '/api/auth/logout' || path === '/api/auth/logout-all') {
      while (state.holdLogout) await sleep(20);
      assert.match(header('Authorization') || '', /^Bearer fixture-access-/);
      assert.equal(header('X-CSRF-Token'), state.csrf); code = state.logoutStatus;
      body = { message: 'Logged out' };
      if (code === 200) headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=; Max-Age=0; Path=/' }, { name: 'Set-Cookie', value: 'PASPM-REFRESH=; Max-Age=0; HttpOnly; Path=/' });
    } else if (path === '/api/store/profile') {
      body = { storeId: 1, name: 'Fixture Store', slug: 'fixture-store', status: 'ACTIVE', address: null, phone: null, iconUrl: null, bannerUrl: null, version: 1 };
    } else if (path === '/api/store/orders' && method === 'GET') {
      body = [];
    } else if (path === '/api/utility/config') {
      body = { config: { alpha: 0.6, beta: 0.4, lambda: 0.1, salesWindowDays: 30, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaPolicy: { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaValid: true };
    } else if (path === '/api/products') body = { content: [], page: 0, pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, totalPages: 0 };
    else if (path === '/api/categories') body = [];
    else if (path === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
    else if (path === '/api/system/utility/lambda-policy') body = { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' };
    else if (path === '/api/system/mining/stores' || path === '/api/system/stores') body = { items: [], page: 0, pageSize: 20, totalElements: 0 };
    else { unexpected.push(path); code = 599; body = { error: 'Unconfigured fixture endpoint' }; }
  } catch (error) { errors.push(error.message); code = 599; body = { error: 'Fixture assertion failed' }; }
  await page.call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: headers, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); }); return new CDP(ws);
}
async function newPage(targetId) {
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = await connect(targets.find(target => target.id === targetId || !targetId && target.type === 'page').webSocketDebuggerUrl); pages.push(page);
  page.on('Fetch.requestPaused', request => fixture(page, request).catch(error => {
    // Navigation can cancel an intercepted resource before CDP fulfills/fails it.
    // Unknown API routes and assertion errors are recorded separately by fixture().
    if (!closing && !page.closed && error.message !== 'Invalid InterceptionId.') errors.push(error.message);
  }));
  page.on('Runtime.exceptionThrown', event => errors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.fixtureDocumentId=crypto.randomUUID();window.fixtureOffset=0;const originalNow=Date.now;Date.now=()=>originalNow()+window.fixtureOffset;
    window.fixtureGoogleMode='success';
    window.google=window.fixtureGoogleSdk={accounts:{id:{
      initialize:({callback})=>{window.googleCallback=callback},
      prompt:notice=>{window.googleMoment=notice;if(window.fixtureGoogleMode==='hold')return;if(window.fixtureGoogleMode==='cancel')return notice({isDismissedMoment:()=>true});if(window.fixtureGoogleMode==='throw')throw new Error('private SDK exception');window.googleCallback(window.fixtureGoogleMode==='empty'?{}:{credential:'fixture-google-only'})},
      cancel:()=>window.googleMoment?.({isDismissedMoment:()=>true})
    }}};` });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  return page;
}
async function navigate(page, path) { await page.call('Page.navigate', { url: origin + path }); }
async function reload(page) {
  const previous = await page.evaluate('window.fixtureDocumentId');
  await page.call('Page.reload');
  await until(page, `window.fixtureDocumentId&&window.fixtureDocumentId!==${JSON.stringify(previous)}&&performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')`, 'new document loaded');
}
async function authenticated(page) {
  if (process.argv.includes('--production')) { await until(page, "location.pathname === '/store/profile' && !!document.querySelector('[data-my-store]')", 'My Store after production sign-in'); return; }
  await until(page, "performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')", 'session module loaded');
  await until(page, `(async()=>${session}.getSnapshot().status==='authenticated')()`, 'authenticated');
}
async function emailLogin(page) {
  if (await page.evaluate("location.pathname === '/customer-home'")) await click(page, 'Sign in');
  await has(page, 'Sign in to your account');
  await input(page, 'input[type=email]', 'fixture@example.invalid'); await input(page, 'input[type=password]', 'FixturePassword12');
  await page.evaluate("document.querySelector('input[type=password]').form.requestSubmit()");
  await authenticated(page);
}
async function idle(page) {
  await page.evaluate(`(async()=>{window.fixtureOffset+=3541000;${session}.checkActivity();})()`);
  await has(page, 'Are you still there?');
}

async function guestAfterLogout(page, notice) {
  await until(page, `(${guestHome}) && !location.search && !document.querySelector('[aria-label="Account menu"]') && !!document.querySelector('.customer-sign-in')`, 'guest Storefront after sign-out');
  await has(page, notice);
  assert.equal(await page.evaluate("document.querySelectorAll('[data-session-toast]').length"), 1);
  assert.equal(await page.evaluate(`(async()=>${session}.getToken())()`), null);
}

async function checkLogoutDestinations(page) {
  const activeSidebar = "Array.from(document.querySelectorAll('nav[aria-label=\"Main Navigation\"] [aria-current=\"page\"]'), item => item.textContent.trim())";
  for (const [role, path, activeLabel] of actorDestinations) {
    state.role = role;
    const activeItems = activeLabel ? [activeLabel] : [];
    const workspace = `location.pathname === ${JSON.stringify(path)} && !!document.querySelector('[aria-label="Account menu"]')
      && JSON.stringify(${activeSidebar}) === ${JSON.stringify(JSON.stringify(activeItems))}`;
    await emailLogin(page);
    await until(page, workspace, role + ' workspace after login');
    await navigate(page, '/'); await authenticated(page);
    await until(page, workspace, role + ' workspace at root');
    await reload(page); await authenticated(page);
    await until(page, workspace, role + ' restored workspace');
    if (activeLabel) {
      const otherItem = role === 'SYSTEM_ADMIN' ? 'Mining Settings' : 'Store Orders';
      await click(page, otherItem);
      await until(page, `JSON.stringify(${activeSidebar}) === ${JSON.stringify(JSON.stringify([otherItem]))}`, role + ' sidebar follows navigation');
      await page.evaluate('history.back()');
      await until(page, workspace, role + ' sidebar follows Back');
    }

    const openAccount = () => page.evaluate("document.querySelector('button[aria-label=\"Account menu\"]').click()");
    await openAccount();
    await click(page, 'Profile & Security');
    await until(page, "location.pathname === '/profile' && !!document.querySelector('.profile-page')", role + ' opens Profile');
    await page.evaluate(`history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate'))`);
    await until(page, workspace, role + ' workspace before sign-out');
    await openAccount();
    await click(page, 'Sign out');
    await guestAfterLogout(page, 'Signed out successfully.');
    await page.evaluate('history.back()');
    await until(page, "location.pathname === '/login' && !!document.querySelector('#identifier')", role + ' Back to older Profile requires login');
    assert.equal(await page.evaluate("!!document.querySelector('.profile-page, [aria-label=\"Account menu\"], [data-session-toast]')"), false);
    assert.equal(await page.evaluate(`(async()=>${session}.getToken())()`), null);

    await emailLogin(page);
    await until(page, workspace, role + ' signs in again after Back');
    await openAccount();
    await click(page, 'Profile & Security');
    await click(page, 'Sign out all devices');
    await has(page, 'Sign out all devices?');
    await page.evaluate("[...document.querySelectorAll('dialog button')].find(b=>b.innerText==='Sign out all devices').click()");
    await guestAfterLogout(page, 'Signed out from all devices.');
    await emailLogin(page);
    await until(page, workspace, role + ' signs in from Guest Storefront');
    assert.equal(await page.evaluate("!!document.querySelector('[data-session-toast]')"), false);

    await idle(page);
    await click(page, 'Sign out');
    await guestAfterLogout(page, 'Signed out successfully.');
  }
  checks.push('All four roles: default workspace and refresh, active sidebar and Back, sign-out and sign-out-all, one success toast on Guest Storefront, protected Back and sign-in again');
}

async function checkLoginModal(page) {
  const openLogin = async () => {
    await navigate(page, '/login');
    await until(page, "document.querySelector('dialog.login-modal[open] h1')?.textContent==='Sign in to your account'", 'Login dialog is open');
  };
  const inspect = async (name, title, steps) => {
    await until(page,`document.querySelector('dialog.login-modal[open] h1')?.textContent===${JSON.stringify(title)}`,'Open '+title);
    for (const width of [1440, 820, 390]) {
    await page.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    const layout = await page.evaluate(`(()=>{
      const dialog=document.querySelector('dialog.login-modal[open]');
      const rect=selector=>dialog.querySelector(selector)?.getBoundingClientRect();
      const heading=dialog.querySelector('h1');
      const brand=rect('.login-modal-brand [data-brand-variant]');
      const close=rect('.login-modal-close');
      const bounds=dialog.getBoundingClientRect();
      return {
        blur:getComputedStyle(dialog,'::backdrop').backdropFilter,
        background:getComputedStyle(dialog,'::backdrop').backgroundColor,
        dialogBlur:getComputedStyle(dialog).filter,
        aligned:[brand.left,rect('.login-subtitle').left,rect('form')?.left??rect('h1').left].every(left=>Math.abs(left-rect('h1').left)<1),
        headerAligned:Math.abs((brand.top+brand.bottom-close.top-close.bottom)/2)<1&&close.left>brand.right,
        logoWidth:rect('.login-modal-brand img').width,
        headingSize:getComputedStyle(heading).fontSize,
        headingWeight:getComputedStyle(heading).fontWeight,
        fits:bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight,
        backgroundVisible:!!document.querySelector('#directory-main'),
        locked:document.body.style.overflow==='hidden',
        steps:dialog.querySelectorAll('.auth-flow-steps li').length,
        hasBack:!!dialog.querySelector('.login-back')
      };
    })()`);
    assert.deepEqual([layout.blur,layout.background,layout.dialogBlur],['blur(6px)','rgba(12, 24, 20, 0.35)','none']);
    assert.equal(layout.headingSize,width===390?'24px':'28px');
    assert.equal(layout.headingWeight,'650');
    assert.ok(layout.logoWidth>35&&layout.logoWidth<37);
    assert.equal(layout.steps,steps);
    assert.equal(layout.hasBack,steps>0);
    assert.ok(layout.aligned&&layout.headerAligned&&layout.fits&&layout.backgroundVisible&&layout.locked,JSON.stringify(layout));
    await capture(page,name+'-'+width);
    }
  };
  await openLogin();
  await inspect('login-modal','Sign in to your account',0);
  await page.evaluate("document.querySelector('[aria-label=\"Show password\"]').click()");
  assert.equal(await page.evaluate("document.getElementById('passcode').type"),'text');
  await page.evaluate("document.querySelector('[aria-label=\"Hide password\"]').click()");
  assert.equal(await page.evaluate("document.getElementById('passcode').type"),'password');
  await page.evaluate("document.querySelector('[aria-label=\"Close sign in\"]').click()");
  await until(page,"location.pathname==='/customer-home'&&!document.querySelector('dialog[open]')&&document.body.style.overflow!=='hidden'",'Close sign in restores home scroll');
  await openLogin();
  await click(page,'Forgot password?');
  await inspect('forgot-password','Reset your password',2);
  await page.evaluate("document.querySelector('.login-back').click()");
  await has(page,'Sign in to your account');
  await click(page,'Forgot password?');
  await input(page,'#reset-email','fixture@example.invalid');
  await click(page,'Send verification code');
  await inspect('forgot-password-code','Create a new password',2);
  await input(page,'#reset-code','123456');
  await input(page,'#reset-password','FixturePassword12');
  await input(page,'#reset-confirm','FixturePassword12');
  await click(page,'Reset password');
  await has(page,'Unable to verify this code. Try again or request a new code.');
  state.allowReset=true;
  await click(page,'Reset password');
  await inspect('forgot-password-success','Password updated',2);
  await click(page,'Sign in');
  await has(page,'Sign in to your account');

  await click(page,'Create an account');
  await inspect('create-account','Create your account',3);
  await input(page,'#reg-email','fixture@example.invalid');
  state.registerCooldown=true; // REG-01: a recent code does not block the person
  await click(page,'Send verification code');
  await has(page,'A verification code was sent to this email recently.');
  state.registerCooldown=false;
  await inspect('register-code','Verify your email',3);
  await input(page,'#reg-otp','123456');
  await click(page,'Verify code');
  await inspect('register-password','Complete your account',3);
  await input(page,'#reg-name','Registration Fixture');
  await input(page,'#reg-password','FixturePassword12');
  await input(page,'#reg-confirm','FixturePassword12');
  state.verificationRequired=true; // the setup time ran out: verify again without losing the name and password
  await page.evaluate("document.querySelector('#reg-password').form.requestSubmit()");
  await has(page,'Your email verification has expired.');
  state.verificationRequired=false;
  await input(page,'#reg-otp','123456');
  await click(page,'Verify code');
  await until(page,"document.querySelector('#reg-name')?.value==='Registration Fixture'",'Account setup keeps the name');
  await page.evaluate("document.querySelector('#reg-password').form.requestSubmit()");
  await inspect('register-success','Account created',3);
  await click(page,'Back to sign in');
  await has(page,'Sign in to your account');

  await click(page,'Activate your account');
  await inspect('activate-account','Activate your account',2);
  await page.evaluate("document.querySelector('[aria-label=\"Close account dialog\"]').click()");
  await until(page,"!document.querySelector('dialog[open]')",'Close account dialog');
  await openLogin();
  await click(page,'Activate your account');
  await input(page,'#act-email','fixture@example.invalid');
  await click(page,'Resend code');
  await until(page,"[...document.querySelectorAll('dialog button')].some(b=>b.disabled&&b.textContent.includes('Resend in'))",'Activation resend starts cooldown');
  await input(page,'#act-otp','123456');
  await click(page,'Continue');
  await inspect('activate-password','Set your password',2);
  await input(page,'#act-password','FixturePassword12');
  await input(page,'#act-confirm','FixturePassword12');
  await click(page,'Activate account');
  await inspect('activate-success','Account activated',2);
  await has(page,'Sign in to your account');

  await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until(page,"!document.querySelector('dialog[open]')",'Escape closes Login');
  await openLogin();
  state.holdLogin=true;
  await input(page,'#identifier','fixture@example.invalid');
  await input(page,'#passcode','FixturePassword12');
  await page.evaluate("document.querySelector('#passcode').form.requestSubmit()");
  await until(page,"document.querySelector('dialog .login-modal-close')?.disabled&&document.querySelector('[data-login-email-form]').getAttribute('aria-busy')==='true'",'Pending sign-in keeps dialog open');
  state.holdLogin=false;
  await authenticated(page);
  await until(page, "location.pathname === '/store/profile' && !!document.querySelector('[data-my-store]')", 'My Store after Merchandiser signs in');
  checks.push('Shared presentation at 1440, 820 and 390px in all Auth Flow steps, including password reset validation and success, registration OTP/completion, activation resend/cooldown and success, native close/back/Escape and fixture sign-in');
}

async function checkSessionNotices(page) {
  const openLogin = async () => {
    await navigate(page, '/login');
    await until(page,"!!document.querySelector('dialog[open] #identifier')",'Login dialog is open');
  };
  const noWarning = async current => {
    await noLegacyNotice(current);
    assert.equal(await current.evaluate("!!document.querySelector('[data-session-warning]')"),false);
  };
  const oneWarning = async (current, text) => {
    try { await has(current,text); }
    catch (error) {
      const result=await current.evaluate(`(async()=>({path:location.pathname,status:${session}.getSnapshot().status,notice:${session}.getSnapshot().notice,attention:${session}.getSnapshot().attention,toasts:[...document.querySelectorAll('.auth-toast')].map(el=>el.textContent)}))()`);
      throw new Error(error.message+' '+JSON.stringify(result));
    }
    await noLegacyNotice(current);
    assert.equal(await current.evaluate("document.querySelectorAll('[data-session-warning]').length"),1);
  };
  const dismissWarning = async current => {
    await current.evaluate("document.querySelector('[data-session-warning] button').click()");
    await noWarning(current);
  };
  await page.call('Network.setCookie',{name:'PASPM-CSRF',value:'fixture-recovery-csrf',url:origin});
  state.network=true;
  await navigate(page,'/customer-home');
  await until(page,"document.body?.innerText.includes('Unable to verify your session')",'Offline session recovery');
  await until(page,"document.querySelector('main [role=status]')?.textContent.includes('Could not reach the server.')",'Recovery keeps its existing inline status');
  await noWarning(page);
  state.network=false;
  await click(page,'Go to sign in');
  await until(page,"!!document.querySelector('#directory-main')",'Recovery cancellation returns to Customer Home');
  await noWarning(page);
  await logoutMessage(page,{type:'signed-out',notice:'Session recovery cancelled. Please sign in.'});
  await reload(page);
  await until(page,"!!document.querySelector('#directory-main')",'Customer Home reload after cancellation');
  await noWarning(page);
  await openLogin();
  await noWarning(page);
  await page.evaluate("document.querySelector('[aria-label=\"Close sign in\"]').click()");
  await until(page,"!document.querySelector('dialog[open]')",'Close Login after silent cancellation');
  await noWarning(page);

  await openLogin();
  state.loginStatus=401;
  await input(page,'#identifier','fixture@example.invalid');
  await input(page,'#passcode','FixturePassword12');
  await page.evaluate("document.querySelector('[data-login-email-form]').requestSubmit()");
  await has(page,'Incorrect email or password. Please try again.');
  assert.equal(await page.evaluate("document.querySelectorAll('[data-login-toast]').length"),1);
  await noWarning(page);
  state.loginStatus=200;
  state.googleStatus=403;
  state.inactiveLogin=true;
  await click(page,'Continue with Google');
  await oneWarning(page,'Your store is inactive. Please contact your system administrator.');
  assert.equal(await page.evaluate("document.querySelectorAll('dialog[open] #login-google-feedback').length===1 && !document.querySelector('[data-login-toast]')"),true);
  await dismissWarning(page);
  await click(page,'Continue with Google');
  await oneWarning(page,'Your store is inactive. Please contact your system administrator.');
  await page.evaluate("document.querySelector('[aria-label=\"Close sign in\"]').click()");
  await until(page,"!document.querySelector('dialog[open]')",'Close Login with a warning');
  await oneWarning(page,'Your store is inactive. Please contact your system administrator.');
  assert.equal(await page.evaluate("!document.querySelector('[data-session-warning]').closest('dialog')"),true);
  await dismissWarning(page);
  await openLogin();
  await noWarning(page);
  state.googleStatus=200;
  state.inactiveLogin=false;

  await emailLogin(page);
  const target=await browser.call('Target.createTarget',{url:'about:blank'});
  const peer=await newPage(target.targetId);
  const refreshCount=calls.filter(call=>call.path==='/api/auth/refresh').length;
  await navigate(peer,'/f03/configuration');
  await authenticated(peer);
  assert.ok(calls.filter(call=>call.path==='/api/auth/refresh').length<=refreshCount+1,'The peer signs in with at most one coordinated rotation');
  const peerToken=await peer.evaluate(`(async()=>${session}.getToken())()`);
  await until(page,`(async()=>${session}.getToken()===${JSON.stringify(peerToken)})()`,'Both tabs use the same access token');
  await page.call('Page.bringToFront');
  await idle(page);
  state.refreshStatus=503;
  await click(page,'Stay signed in');
  await until(page,"document.querySelector('dialog[open] [role=alert]')?.textContent.includes('The session service is unavailable.')",'Refresh keeps its existing inline dialog warning');
  await noWarning(page);
  state.refreshStatus=200;
  await page.evaluate('window.fixtureOffset+=31000');
  await click(page,'Stay signed in');
  await until(page,"!document.querySelector('dialog[open]')",'Stay signed in succeeds');
  await authenticated(page);
  await idle(page);
  state.refreshStatus=401;
  await click(page,'Stay signed in');
  await oneWarning(page,'Your session has ended');
  await peer.call('Page.bringToFront');
  await until(peer,`(async()=>${session}.getSnapshot().status==='anonymous')()`,'Peer ends its session');
  await noLegacyNotice(peer);
  const ended=await page.evaluate(`(async()=>({epoch:${session}.getSessionId(),notice:${session}.getSnapshot().notice}))()`);
  await dismissWarning(page);
  await logoutMessage(page,{type:'signed-out',...ended});
  await noWarning(page);
  await reload(page);
  await until(page,"location.pathname==='/login' && !!document.querySelector('#identifier')",'Login reload after expiry');
  await noWarning(page);
  state.refreshStatus=200;

  await emailLogin(page);
  await page.evaluate(`(async()=>${session}.logout())()`);
  await has(page,'Signed out successfully.');
  assert.equal(await page.evaluate("document.querySelectorAll('[data-session-toast]').length"),1);
  await noWarning(page);
  await page.evaluate("document.querySelector('[aria-label=\"Dismiss sign-out notification\"]').click()");
  await emailLogin(page);
  state.network=true;
  await page.evaluate(`(async()=>${session}.logout())()`);
  state.network=false;
  await oneWarning(page,'Server-side revocation was not confirmed');
  await dismissWarning(page);
  checks.push('Silent recovery cancellation across navigation/reload, single dismissible warning across Login and Customer Home, email/Google feedback, peer sign-in, Stay signed in, expiry, sign-out success and unconfirmed revocation');

  for (const [role, route] of actorDestinations) {
    state.role=role;
    await openLogin();
    await emailLogin(page);
    await until(page,`location.pathname===${JSON.stringify(route)}&&!document.querySelector('dialog[open]')`,role+' enters its workspace');
    await noWarning(page);
    state.refreshStatus=401;
    await page.evaluate(`(async()=>{await ${session}.refresh(true).catch(()=>{})})()`);
    await oneWarning(page,'Your session has ended');
    await dismissWarning(page);
    state.refreshStatus=200;
    await openLogin();
    await noWarning(page);
  }
  checks.push('No legacy notice and exactly one dismissible expiry AuthToast for System Admin, Store Admin, Merchandiser and End-Customer; guest stays clean');
}
try {
  const end = Date.now() + 15000;
  while (!existsSync(join(profile, 'DevToolsActivePort')) && Date.now() < end) await sleep(100);
  assert.ok(existsSync(join(profile, 'DevToolsActivePort')), 'Chrome started');
  const [portText, browserPath] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/); port = Number(portText);
  browser = await connect('ws://127.0.0.1:' + port + browserPath); first = await newPage();
  if (process.argv.includes('--login-modal')) {
    await checkLoginModal(first);
  } else if (process.argv.includes('--session-notices')) {
    await checkSessionNotices(first);
  } else if (process.argv.includes('--logout-destination')) {
    await navigate(first, '/customer-home');
    await until(first, guestHome, 'fresh guest Storefront');
    await checkLogoutDestinations(first);
  } else {
  if (!process.argv.includes('--production')) {
    await navigate(first, '/');
    await until(first, guestHome, 'fresh guest opens the existing home');
    assert.equal(await first.evaluate("!!document.querySelector('#identifier')"), false);
    await reload(first);
    await until(first, guestHome, 'guest home survives refresh');
    await navigate(first, '/customer-home?store=fixture-store');
    await until(first, storeHome, 'guest opens a Store home');
    await input(first, 'input[type=search]', 'no-fixture-match');
    await has(first, 'No products found');
    await input(first, 'input[type=search]', 'Fixture oat milk');
    await until(first, "document.querySelectorAll('#fm-products .fm-product').length === 1", 'guest searches products');
    await click(first, 'Clear filters');
    await first.evaluate(`(()=>{const e=document.querySelector('select[aria-label="Filter by category"]');e.value='Dairy';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    assert.equal(await first.evaluate(`document.querySelector('select[aria-label="Filter by category"]').value`), 'Dairy');
    await first.evaluate("(()=>{const e=document.querySelector('select[aria-label=\"Choose store\"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'fixture-store');e.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await until(first, "document.querySelector('select[aria-label=\"Choose store\"]').value==='fixture-store' && document.querySelectorAll('#fm-products .fm-product').length===1", 'guest filters by store and category');
    const guestCalls = calls.length;
    await first.evaluate("document.querySelector('#fm-products .fm-add-cart:not(:disabled)').click()");
    await until(first, "location.pathname==='/login' && new URLSearchParams(location.search).get('returnStore')==='fixture-store'", 'guest purchase requires sign-in and keeps Store');
    assert.equal(calls.slice(guestCalls).some(call => call.path.includes('/cart')), false, 'Guest never sends a cart read or write');
    await closeLogin(first);
    await until(first, storeHome, 'back to the Store home after purchase sign-in');
    for (const width of [320, 390, 768, 1024, 1280, 1440]) {
      await first.call('Emulation.setDeviceMetricsOverride', { width, height: 950, deviceScaleFactor: 1, mobile: width < 500 });
      await click(first, 'Sign in'); await has(first, 'Sign in to your account');
      // Let the existing entrance animation settle before measuring.
      await sleep(350);
      assert.equal(await first.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, 'Login fits ' + width);
      assert.equal(await first.evaluate("(()=>{const r=document.querySelector('.login-modal-close').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.width>=36&&r.height>=36})()"), true, 'Close button fits at ' + width);
      await capture(first, 'login-close-' + width);
      await closeLogin(first);
      await until(first, storeHome, 'Login back to the Store home');
      assert.equal(await first.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, 'Home fits ' + width);
    }
    await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await checkLogoutDestinations(first);
    state.role = 'MERCHANDISER';
    await navigate(first, '/f03/configuration');
    await until(first, "location.pathname === '/login' && !!document.querySelector('#identifier')", 'protected URL requires login');
    checks.push('Fresh isolated guest root and refresh; guest search/category/Store filters; guest add requires Login without cart API calls; Home → Login → Home at 320/390/768/1024/1280/1440px; four-role login/root/reload/sign-out; protected URL still requires login');
    const saveEvidence = async name => {
      if (!process.env.PASPM_UX_EVIDENCE) return;
      const screenshot = await first.call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(process.env.PASPM_UX_EVIDENCE, name + '.png'), Buffer.from(screenshot.data, 'base64'));
    };
    const assertBackLinks = async () => assert.equal(await first.evaluate(`[...document.querySelectorAll('.auth-flow-card a[href]')].map(a=>[a.textContent,a.getAttribute('href')]).join() === 'Back to sign in,/login'`), true);
    await navigate(first, '/login'); await has(first, 'Sign in to your account');
    assert.equal(await first.evaluate("!document.querySelector('.login-card input[type=checkbox],.login-card [role=alert]') && document.querySelector('.login-primary').innerText==='Sign in' && !document.querySelector('.login-primary svg')"), true, 'Default Login has no early errors, checkbox or primary arrow');
    assert.equal(await first.evaluate("getComputedStyle(document.querySelector('.login-card')).backgroundColor==='rgb(255, 255, 255)' && getComputedStyle(document.querySelector('.login-card h1')).textAlign==='center' && document.querySelector('#identifier').getBoundingClientRect().height>=44 && document.querySelector('#identifier').getBoundingClientRect().height<=48"), true);
    await first.evaluate("document.querySelector('.login-modal-close').focus()");
    await first.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await first.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await first.evaluate("document.activeElement.id"), 'identifier', 'Close button tabs to Email');
    await first.evaluate("document.querySelector('.login-primary').focus()");
    assert.equal(await first.evaluate("getComputedStyle(document.activeElement).outlineWidth==='2px'"), true, 'Keyboard focus indicator');
    const primaryBounds = await first.evaluate("(()=>{const r=document.querySelector('.login-primary').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await first.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...primaryBounds });
    assert.equal(await first.evaluate("getComputedStyle(document.querySelector('.login-primary')).backgroundImage.includes('rgb(21, 51, 39)')"), true, 'Primary hover state');
    await first.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...primaryBounds, button: 'left', clickCount: 1 });
    assert.equal(await first.evaluate("getComputedStyle(document.querySelector('.login-primary')).boxShadow.includes('inset')"), true, 'Primary active state');
    await first.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...primaryBounds, button: 'left', clickCount: 1 });
    await first.evaluate("document.querySelector('.login-primary').click()");
    await until(first, "document.querySelector('#identifier-error')?.textContent==='Please enter your email address.' && document.querySelector('#passcode-error')?.textContent==='Please enter your password.'", 'required field feedback');
    assert.equal(await first.evaluate("document.activeElement.id"), 'identifier', 'First invalid field is focused');
    assert.equal(await first.evaluate("document.querySelector('#identifier').getAttribute('aria-invalid')"), 'true', 'First invalid field is marked invalid');
    await until(first, "getComputedStyle(document.querySelector('#identifier')).backgroundColor==='rgb(255, 248, 246)'", 'First invalid field has error styling after transition');
    assert.equal(await first.evaluate("getComputedStyle(document.querySelector('#identifier')).backgroundColor"), 'rgb(255, 248, 246)', 'First invalid field has error styling');
    await capture(first, 'login-field-validation');
    await input(first, '#identifier', 'invalid'); await first.evaluate("document.querySelector('.login-primary').click()");
    await until(first, "document.querySelector('#identifier-error')?.textContent==='Please enter a valid email address.' && document.querySelector('#identifier').getAttribute('aria-describedby')==='identifier-error'", 'invalid email feedback');
    await input(first, '#identifier', 'fixture@example.invalid'); await input(first, '#passcode', 'FixturePassword12');
    state.rejectLogin = true;
    await first.evaluate("document.querySelector('.login-primary').click()");
    await until(first, "document.querySelector('#login-email-feedback strong')?.textContent==='Invalid credentials' && document.querySelector('#login-email-feedback p')?.textContent==='Incorrect email or password. Please try again.'", 'generic login error');
    assert.ok(!(await first.evaluate('document.body.innerText')).includes('Controlled account-specific backend text'));
    await saveEvidence('after-login-error');
    state.rejectLogin = false;
    await first.evaluate("document.querySelector('#toggle-password-btn').click()");
    assert.equal(await first.evaluate("document.querySelector('#passcode').type==='text' && document.querySelector('#toggle-password-btn').getAttribute('aria-label')==='Hide password'"), true);
    await first.evaluate("document.querySelector('#toggle-password-btn').click()");
    assert.equal(await first.evaluate("document.querySelector('#passcode').type==='password' && document.querySelector('#passcode').autocomplete==='current-password' && document.querySelector('#identifier').autocomplete==='username'"), true);

    const submitLoginError = async () => {
      await navigate(first, '/login'); await has(first, 'Sign in to your account');
      await input(first, '#identifier', 'fixture@example.invalid'); await input(first, '#passcode', 'FixturePassword12');
      await first.evaluate("document.querySelector('[data-login-email-form]').requestSubmit()");
    };
    for (const [status, inactive, title, message, kind] of [
      [401, false, 'Invalid credentials', 'Incorrect email or password. Please try again.', 'error'],
      [403, false, 'Access restricted', "Please contact your administrator for assistance.", 'error'],
      [403, true, 'Store unavailable', 'Your store is inactive. Please contact your system administrator.', 'error'],
      [500, false, 'Sign-in unavailable', "Please try again later.", 'error'],
      [503, false, 'Sign-in unavailable', "Please try again later.", 'error'],
      [429, false, 'Too many sign-in attempts', 'Please wait a few minutes before trying again.', 'warning'],
    ]) {
      state.loginStatus = status; state.inactiveLogin = inactive;
      await submitLoginError();
      await until(first, `document.querySelector('#login-email-feedback strong')?.textContent===${JSON.stringify(title)} && document.querySelector('#login-email-feedback p')?.textContent===${JSON.stringify(message)}`, 'email feedback ' + status + '/' + inactive);
      assert.equal(await first.evaluate(`document.querySelector('#login-email-feedback').classList.contains('login-error-toast-${kind}')`), true);
      assert.equal(await first.evaluate("getComputedStyle(document.querySelector('#login-email-feedback')).position==='fixed' && !document.querySelector('.login-card [role=alert]')"), true, 'Email feedback uses a toast outside the card');
      assert.equal(await first.evaluate("document.querySelector('#login-email-feedback .auth-toast-progress').getAnimations()[0].effect.getTiming().duration"), 6000, 'Progress and auto-dismiss use the same six-second timeline');
      assert.equal(await first.evaluate("[...document.querySelectorAll('[role=alert],[data-session-notice]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).display!=='none').length"), 1, 'No duplicate session feedback');
      if (!inactive) assert.equal(await first.evaluate("document.querySelector('#identifier').value==='fixture@example.invalid' && document.querySelector('#passcode').value==='FixturePassword12'"), true, 'Failed sign-in keeps entered credentials');
      await capture(first, 'email-error-' + status + (inactive ? '-inactive' : ''));
      if (status === 401) {
        await first.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await first.evaluate("document.querySelector('#login-email-feedback').scrollIntoView({block:'nearest'})");
        assert.equal(await first.evaluate("(()=>{const r=document.querySelector('#login-email-feedback').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth})()"), true, 'Mobile email feedback remains visible');
        await capture(first, 'login-error-mobile');
        await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      }
    }
    state.inactiveLogin = false; state.loginStatus = 200; state.loginNetwork = true;
    await submitLoginError(); await has(first, "Unable to connect. Please try again.");
    assert.equal(await first.evaluate("document.querySelector('#login-email-feedback strong').textContent"), 'Connection problem');
    state.loginNetwork = false;
    state.loginStatus = 401; state.holdLogin = true;
    const beforeLogin = calls.filter(c=>c.path==='/api/auth/login').length;
    await submitLoginError(); await has(first, 'Signing in...');
    await first.evaluate("document.querySelector('[data-login-email-form]').requestSubmit();document.querySelector('.login-google').click()");
    await sleep(150);
    assert.equal(calls.filter(c=>c.path==='/api/auth/login').length, beforeLogin + 1, 'Duplicate submit is blocked');
    assert.equal(await first.evaluate("document.querySelector('.login-primary').disabled && document.querySelector('.login-google').disabled && document.querySelectorAll('.login-primary svg').length===1"), true);
    await capture(first, 'login-loading');
    state.holdLogin = false; await has(first, 'Incorrect email or password. Please try again.');
    state.loginStatus = 200;
    checks.push('Login 401 privacy, ambiguous 403 and confirmed STORE_INACTIVE, 500/503, network, 429, fixed toast placement and no duplicate session notice; input values retained for ordinary errors; password visibility/autofill; loading blocks duplicate and conflicting authentication');

    await navigate(first, '/login'); await has(first, 'Sign in to your account');
    await first.evaluate('delete window.google');
    await click(first, 'Continue with Google'); await has(first, 'Please sign in with your email and password instead.');
    assert.equal(await first.evaluate("!!document.querySelector('#login-google-feedback') && !document.querySelector('#login-email-feedback')"), true);
    await first.evaluate("window.google=window.fixtureGoogleSdk;window.fixtureGoogleMode='hold'");
    await click(first, 'Continue with Google'); await has(first, 'Cancel Google sign-in');
    assert.equal(await first.evaluate("document.querySelector('.login-primary').disabled && document.querySelector('.login-google').disabled"), true);
    await click(first, 'Cancel Google sign-in');
    assert.equal(await first.evaluate("!document.querySelector('.login-google').disabled && !document.querySelector('.login-primary').disabled"), true);
    await first.evaluate("window.fixtureGoogleMode='cancel'"); await click(first, 'Continue with Google');
    await until(first, "!document.querySelector('.login-google').disabled", 'SDK cancellation restores controls');
    await first.evaluate("window.fixtureGoogleMode='empty'"); await click(first, 'Continue with Google'); await has(first, "Please try again or sign in with your email and password.");
    for (const [status, inactive, expected] of [[401,false,"Please try again or sign in with your email and password."],[503,false,'Please sign in with your email and password instead.'],[429,false,'Please wait a few minutes before trying again.'],[403,true,'Your store is inactive. Please contact your system administrator.']]) {
      state.googleStatus = status; state.inactiveLogin = inactive;
      await navigate(first, '/login'); await has(first, 'Sign in to your account');
      await click(first, 'Continue with Google');
      await until(first, `document.querySelector('#login-google-feedback p')?.textContent===${JSON.stringify(expected)}`, 'Google-specific feedback ' + status);
      assert.equal(await first.evaluate("!document.querySelector('#login-email-feedback') && getComputedStyle(document.querySelector('#login-google-feedback')).position==='fixed' && !document.querySelector('.login-card [role=alert]')"), true);
      assert.equal(await first.evaluate("document.body.innerText.includes('Controlled account-specific backend text')"), false);
      await capture(first, 'google-error-' + status);
      if (inactive) {
        await first.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await first.evaluate("document.querySelector('#login-google-feedback').scrollIntoView({block:'nearest'})");
        assert.equal(await first.evaluate("(()=>{const r=document.querySelector('#login-google-feedback').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth})()"), true, 'Mobile Google feedback remains visible');
        await capture(first, 'google-error-mobile');
        await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      }
    }
    state.googleStatus = 200; state.inactiveLogin = false;
    checks.push('Google SDK unavailable, missing credential, explicit cancellation, SDK dismissal, 401/503/429/STORE_INACTIVE feedback in one toast outside the card');
    checks.push('Solid card and 44–48px fields; no Remember me/primary arrow/early alert; keyboard order/focus, password visibility, hover/active/disabled; mobile email/Google errors visible without overflow; 320/390/768/1024/1280/1440px');
    await navigate(first, '/login'); await has(first, 'Sign in to your account');
    await click(first, 'Forgot password?'); await has(first, 'Reset your password'); await assertBackLinks();
    await input(first, '#reset-email', 'fixture@example.invalid'); await click(first, 'Send verification code');
    await has(first, "If an account exists for this email, we've sent a verification code.");
    assert.ok(!(await first.evaluate('document.body.innerText')).includes('Controlled backend success payload'));
    await assertBackLinks(); await saveEvidence('after-password-reset');
    await input(first, '#reset-code', '123456');
    await input(first, '#reset-password', 'FixturePassword12');
    await input(first, '#reset-confirm', 'FixturePassword12');
    await click(first, 'Reset password');
    await has(first, 'Unable to verify this code. Try again or request a new code.');
    assert.equal(await first.evaluate("!!document.querySelector('.auth-flow-card .auth-flow-otp-error') && !document.querySelector('.auth-toast-error')"), true, 'OTP failure stays inline without a duplicate error toast');
    assert.ok(!(await first.evaluate('document.body.innerText')).includes('Controlled raw OTP error'));
    await first.evaluate("document.querySelector('a[href=\"/login\"]').click()");
    await has(first, 'Sign in to your account');
    await click(first, 'Forgot password?'); await has(first, 'Reset your password');
    await assertBackLinks();
    await first.evaluate("document.querySelector('.auth-flow-card a[href=\"/login\"]').click()");
    await has(first, 'Sign in to your account');
    await first.evaluate("document.querySelector('a[href=\"/customer-home\"]').click()");
    await until(first, guestHome, 'back to guest home');
    await navigate(first, '/activate?email=fixture@example.invalid&code=invalid');
    await has(first, 'This verification link is invalid.'); await assertBackLinks();
    await saveEvidence('after-invalid-verification-link');
    checks.push('generic login error, inline field/OTP validation, private reset success; auth flows return to Login, then Login returns to guest home');
    await navigate(first, '/login'); await has(first, 'Sign in to your account');
    await click(first, 'Activate your account');
    await until(first, "location.pathname==='/activate' && !!document.querySelector('.auth-flow-card a[href=\"/login\"]')", 'Login invitation links to Activate Account');
    await assertBackLinks();
    await first.evaluate("document.querySelector('.auth-flow-card a[href=\"/login\"]').click()");
    await has(first, 'Sign in to your account');
    await click(first, 'Create an account'); await has(first, 'Create your account'); await assertBackLinks();
    await input(first, '#reg-email', 'fixture@example.invalid'); await click(first, 'Send verification code');
    await has(first, 'Verify your email'); await input(first, '#reg-otp', '123456'); await click(first, 'Verify code');
    await has(first, 'Complete your account');
    await input(first, '#reg-name', 'Registration Fixture'); await input(first, '#reg-password', 'FixturePassword12'); await input(first, '#reg-confirm', 'FixturePassword12');
    // Registration must return to Login even when login would succeed.
    state.rejectLogin = false;
    const loginRequestsBeforeRegistration = calls.filter(c => c.path === '/api/auth/login').length;
    await first.evaluate("document.querySelector('#reg-password').form.requestSubmit()");
    await has(first, 'Your account has been created successfully.');
    assert.equal(await first.evaluate("location.pathname"), '/register', 'Success stays visible until the user returns to sign in');
    await click(first, 'Back to sign in');
    await until(first, "location.pathname==='/login' && !!document.querySelector('#identifier')", 'successful registration returns to Login');
    state.rejectLogin = false;
    await has(first, 'Account created. Sign in to continue.');
    assert.equal(await first.evaluate("document.querySelector('#identifier').value"), 'fixture@example.invalid');
    assert.equal(calls.filter(c => c.path === '/api/auth/login').length, loginRequestsBeforeRegistration, 'Registration does not automatically sign in');
    checks.push('Register OTP and completion return to Login with success notice and email, without automatic sign-in');
  }
  await navigate(first, '/login'); await emailLogin(first);
  await until(first, "location.pathname === '/store/profile' && !!document.querySelector('[data-my-store]')", 'Merchandiser defaults to My Store');
  if (!process.argv.includes('--production')) {
    await navigate(first, '/f03/configuration');
    await has(first, 'Weight Settings');
  }
  assert.equal(await first.evaluate("localStorage.getItem('retailspace_auth_token')"), null);
  assert.equal(await first.evaluate("document.cookie.includes('PASPM-REFRESH')"), false);
  checks.push('email login, /me validation, memory-only credentials and HttpOnly refresh cookie');

  if (process.argv.includes('--production')) {
    // Exercise the actual dist bundle (built with the flag=true), without source
    // module imports or test hooks in application code. Only the browser clock moves.
    await first.evaluate("window.fixtureOffset+=61000;window.dispatchEvent(new Event('focus'))");
    await sleep(100);
    assert.equal(await first.evaluate("!!document.querySelector('dialog')"), false);
    assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, 0);
    await first.evaluate("window.fixtureOffset+=3480000;window.dispatchEvent(new Event('focus'))");
    await has(first, 'Are you still there?');
    await click(first, 'Stay signed in'); await until(first, "!document.querySelector('dialog')", 'production refresh');
    assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, 1);
    checks.push('actual production bundle ignores test flag=true at 61s; original expiry-driven popup and real request pipeline remain intact');
  } else if (process.argv.includes('--fast')) {
    const expiry = await first.evaluate(`(async()=>${session}.getSnapshot().expiresAt)()`);
    await input(first, 'input[aria-label="Expiry or Stock Importance"]', '0.4');
    await sleep(31000);
    assert.equal(await first.evaluate(`(async()=>${session}.isInactive())()`), true, 'start Vite with VITE_SESSION_TIMEOUT_TEST=true for --fast');
    assert.equal(await first.evaluate("!!document.querySelector('dialog')"), false);
    console.log('FAST checkpoint: inactive after 30 seconds; no premature popup.');
    await first.evaluate("window.dispatchEvent(new Event('pointerdown'))");
    assert.equal(await first.evaluate(`(async()=>${session}.isInactive())()`), false);
    await sleep(31000);
    assert.equal(await first.evaluate("!!document.querySelector('dialog')"), false, 'human activity resets the fast deadline');
    console.log('FAST checkpoint: activity reset the deadline; background checks did not extend it.');
    await sleep(29000); await has(first, 'Are you still there?');
    assert.equal(await first.evaluate(`(async()=>${session}.getSnapshot().expiresAt)()`), expiry, 'fast popup never rewrites the actual access expiry');
    assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, 0);
    const beforeRefresh = calls.filter(c => c.path.endsWith('/refresh')).length;
    state.holdRefresh = true;
    await first.evaluate("(()=>{const b=[...document.querySelectorAll('dialog button')].find(b=>b.innerText==='Stay signed in');b.click();b.click()})()");
    const sentAt = Date.now();
    while (calls.filter(c => c.path.endsWith('/refresh')).length === beforeRefresh && Date.now() - sentAt < 5000) await sleep(20);
    assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, beforeRefresh + 1);
    assert.equal(await first.evaluate("document.querySelector('dialog').open"), true, 'dialog waits for backend confirmation');
    state.holdRefresh = false;
    await until(first, "!document.querySelector('dialog')", 'successful refresh closes the fast prompt');
    assert.equal(await first.evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"), '0.4');
    await sleep(1200); assert.equal(await first.evaluate("!!document.querySelector('dialog')"), false);
    checks.push('DEV real timers: 30s inactive, 60s prompt after last activity; unchanged expiry; single refresh; confirmed close; draft preserved; no immediate repeat');

    await first.evaluate(`(async()=>{window.fixtureOffset+=60000;${session}.checkActivity()})()`); await has(first, 'Are you still there?');
    state.network = true; await click(first, 'Stay signed in'); await has(first, 'Could not reach the server');
    assert.equal(await first.evaluate("document.querySelector('dialog').open"), true);
    state.network = false; await first.evaluate('window.fixtureOffset+=30000');
    await click(first, 'Stay signed in'); await until(first, "!document.querySelector('dialog')", 'retry after network failure');
    const target = await browser.call('Target.createTarget', { url: 'about:blank' });
    const peer = await newPage(target.targetId); await navigate(peer, '/f03/configuration'); await authenticated(peer);
    const beforeRace = calls.filter(c => c.path.endsWith('/refresh')).length;
    await Promise.all([first.evaluate(`(async()=>${session}.refresh(true))()`), peer.evaluate(`(async()=>${session}.refresh(true))()`)]);
    assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, beforeRace + 1);
    await browser.call('Target.closeTarget', { targetId: target.targetId }); peer.ws.close();
    await first.call('Page.bringToFront');
    await first.evaluate(`(async()=>{window.fixtureOffset+=60000;${session}.checkActivity()})()`); await has(first, 'Are you still there?');
    await click(first, 'Sign out'); await has(first, 'Signed out successfully.');
    checks.push('DEV network failure keeps prompt/draft; recovery works; cross-tab refresh coordination and existing logout preserved');
  } else {
  await input(first, 'input[aria-label="Expiry or Stock Importance"]', '0.4');
  const beforeIdle = calls.length; await idle(first);
  assert.equal(calls.length, beforeIdle, 'inactive users never refresh automatically');
  assert.equal(await first.evaluate("document.activeElement?.innerText"), 'Stay signed in');
  await first.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.deepEqual(await first.evaluate(`(async()=>({open:document.querySelector('dialog')?.open,status:${session}.getSnapshot().status,attention:${session}.getSnapshot().attention}))()`), { open: true, status: 'authenticated', attention: true });
  await first.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await first.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await first.evaluate("!!document.activeElement.closest('dialog')"), true);
  await first.evaluate("window.dispatchEvent(new Event('pointermove'));window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'))");
  assert.equal(await first.evaluate("document.querySelector('dialog').open"), true);
  for (const width of [1440, 1024, 820, 390]) {
    await first.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 });
    const bounds = await first.evaluate("(()=>{const r=document.querySelector('dialog').getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,bottom:r.bottom,height:innerHeight}})()");
    assert.ok(bounds.left >= 0 && bounds.right <= bounds.width && bounds.bottom <= bounds.height, 'Dialog fits width ' + width);
    await capture(first, 'inactivity-' + width);
  }
  const rotations = calls.filter(c => c.path.endsWith('/refresh')).length;
  await click(first, 'Stay signed in'); await until(first, "!document.querySelector('dialog')", 'prompt closed');
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, rotations + 1);
  assert.equal(await first.evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"), '0.4');
  checks.push('inactivity only near expiry, sticky dialog, Escape/focus containment, 1440/1024/820/390px, refresh preserves unsaved draft');

  await reload(first); await authenticated(first); await has(first, 'Weight Settings');
  checks.push('browser reload recovers via cookies and validates /me before protected UI');
  const secondTarget = await browser.call('Target.createTarget', { url: 'about:blank' });
  const second = await newPage(secondTarget.targetId); const beforeSecond = calls.filter(c => c.path.endsWith('/refresh')).length;
  await navigate(second, '/f03/configuration'); await authenticated(second);
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, beforeSecond, 'new tab receives peer credentials without rotation');
  const beforeRace = calls.filter(c => c.path.endsWith('/refresh')).length;
  await Promise.all([first.evaluate(`(async()=>${session}.refresh(true))()`), second.evaluate(`(async()=>${session}.refresh(true))()`)]);
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, beforeRace + 1, 'Web Locks prevent simultaneous rotation');
  state.holdLogout = true;
  await first.evaluate(`(async()=>{void ${session}.logout(true)})()`);
  await has(first, 'Sign in to your account'); await has(second, 'Sign in to your account');
  await sleep(1200);
  for (const page of [first, second]) {
    await noLegacyNotice(page);
    assert.equal(await page.evaluate(`(async()=>${session}.getSnapshot().notice)()`), '');
    assert.equal(await page.evaluate("!!document.querySelector('[data-session-toast]')"), false, 'pending logout must not claim success');
  }
  await logoutMessage(first, { type: 'signed-out', notice: 'Signing out...' });
  state.holdLogout = false;
  await has(first, 'Signed out from all devices.'); await has(second, 'Signed out from all devices.');
  await logoutMessage(first, { type: 'signed-out', notice: 'Signed out.' });
  await noLegacyNotice(second);
  assert.equal(await first.evaluate("document.querySelectorAll('[data-session-toast]').length"), 1);
  assert.equal(await second.evaluate("document.querySelectorAll('[data-session-toast]').length"), 1);
  await browser.call('Target.closeTarget', { targetId: secondTarget.targetId }); second.ws.close();
  checks.push('two real tabs: peer recovery, single coordinated rotation, logout-all propagation');
  checks.push('slow logout-all: both Login pages remain free of pending banners and success toasts until backend confirmation');

  await emailLogin(first); await first.evaluate(`(async()=>${session}.request('/api/auth/me'))()`);
  await first.evaluate(`(async()=>{window.fixtureOffset+=3541000;window.dispatchEvent(new Event('focus'));})()`); await has(first, 'Are you still there?');
  state.refreshStatus = 403;
  await click(first, 'Stay signed in'); await has(first, 'Session verification failed (CSRF)');
  state.refreshStatus = 429; await first.evaluate('window.fixtureOffset+=30000');
  await click(first, 'Stay signed in'); await has(first, 'Too many session requests');
  const beforeRateRetry = calls.filter(c => c.path.endsWith('/refresh')).length;
  await click(first, 'Stay signed in'); await has(first, 'Please wait before retrying');
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, beforeRateRetry);
  state.refreshStatus = 200; await first.evaluate('window.fixtureOffset+=900000');
  await click(first, 'Stay signed in'); await until(first, "!document.querySelector('dialog')", 'recover after rate limit');
  checks.push('CSRF 403, rate limit 429 and shared backoff preserve the session UI without retry loops');

  await first.evaluate(`(async()=>${session}.endLocal())()`); await has(first, 'Sign in to your account');
  await click(first, 'Continue with Google'); await authenticated(first);
  assert.ok(calls.some(c => c.path === '/api/auth/google'));
  await first.evaluate(`(async()=>${session}.endLocal())()`); await emailLogin(first);
  await first.evaluate("history.pushState({},'', '/profile');window.dispatchEvent(new Event('popstate'))");
  await has(first, 'Profile & Security'); await click(first, 'Sign out all devices');
  await has(first, 'Sign out all devices?'); await click(first, 'Cancel');
  assert.equal(await first.evaluate("!!document.querySelector('dialog')"), false);
  await click(first, 'Sign out all devices');
  await first.evaluate("[...document.querySelectorAll('dialog button')].find(b=>b.innerText==='Sign out all devices').click()");
  await has(first, 'Signed out from all devices.');
  checks.push('Google credential pipeline and Profile logout-all confirmation/cancel/submit');

  await first.call('Page.bringToFront');
  await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(100); // Allow the resize event to settle before measuring the Login form.
  const storefrontBounds = "(()=>{const r=document.querySelector('#directory-main').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()";
  await emailLogin(first);
  await first.evaluate("document.querySelector('button[aria-label=\"Account menu\"]').click()"); await click(first, 'Sign out');
  await guestAfterLogout(first, 'Signed out successfully.');
  await logoutMessage(first, { type: 'signed-out', notice: 'Signed out.' });
  assert.equal(await first.evaluate(`(async()=>${session}.getSnapshot().notice)()`), 'Signed out successfully.');
  assert.equal(await first.evaluate("document.querySelectorAll('[data-session-toast]').length"), 1);
  assert.equal(await first.evaluate("(()=>{const r=document.querySelector('[data-session-toast]').getBoundingClientRect();return r.width<400&&r.left>innerWidth/2&&Math.abs(document.documentElement.clientWidth-r.right-16)<1&&r.top===84})()"), true);
  await capture(first, 'logout-storefront-toast');
  const storefrontLayout = await first.evaluate(storefrontBounds);
  await sleep(3000);
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), true, 'Success is still visible halfway through six seconds');
  const successProgress = await first.evaluate("(()=>{const e=document.querySelector('[data-session-toast] .auth-toast-progress'),a=e.getAnimations()[0];return {duration:a.effect.getTiming().duration,time:a.currentTime,scale:parseFloat(getComputedStyle(e).transform.split('(')[1])}})()");
  assert.equal(successProgress.duration, 6000);
  assert.ok(Math.abs(successProgress.scale - (1 - successProgress.time / 6000)) < 0.01, 'Success progress follows its dismissal clock');
  await until(first, "!document.querySelector('[data-session-toast]')", 'six-second success expiry');
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false);
  assert.deepEqual(await first.evaluate(storefrontBounds), storefrontLayout, 'dismissing the toast does not shift the Storefront layout');
  assert.equal(await first.evaluate(`(async()=>${session}.getSnapshot().notice)()`), '', 'auto-dismiss clears the session notice');

  await emailLogin(first); await first.evaluate(`(async()=>${session}.logout())()`); await has(first, 'Signed out successfully.');
  await first.evaluate("document.querySelector('button[aria-label=\"Dismiss sign-out notification\"]').click()");
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false);
  const completedEpoch = await first.evaluate(`(async()=>${session}.getSessionId())()`);
  await logoutMessage(first, { type: 'signed-out', epoch: completedEpoch, notice: 'Signed out successfully.', noticeKind: 'success' });
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false, 'duplicate completion cannot restore a dismissed toast');
  await emailLogin(first); await first.evaluate(`(async()=>${session}.logout())()`); await has(first, 'Signed out successfully.');
  await emailLogin(first); assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false);
  await first.evaluate(`(async()=>${session}.logout())()`); await has(first, 'Signed out successfully.');
  await first.evaluate("history.pushState({},'', '/forgot-password');window.dispatchEvent(new Event('popstate'))");
  await until(first, "!document.querySelector('[data-session-toast]')", 'navigation clears success');
  await first.evaluate("history.pushState({},'', '/login');window.dispatchEvent(new Event('popstate'))"); await has(first, 'Sign in to your account');
  checks.push('one compact top-right logout toast on Storefront; stable layout; six-second progress and auto-dismiss; manual close; navigation and repeated login/logout clear stale success');

  await emailLogin(first); await idle(first); await click(first, 'Sign out');
  await guestAfterLogout(first, 'Signed out successfully.');
  await noLegacyNotice(first); await reload(first); await until(first, guestHome, 'signed-out Storefront survives reload'); await noLegacyNotice(first);
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false);
  await emailLogin(first);
  await first.evaluate("localStorage.setItem('paspm_session_coordination',JSON.stringify({epoch:'legacy-tab-logout',signedOut:true}))");
  await logoutMessage(first, { type: 'signed-out', notice: 'Signed out.' });
  await has(first, 'Sign in to your account');
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false, 'legacy message cannot invent backend success');
  checks.push('legacy tab messages never enter state/DOM; duplicate messages do not resurrect toast; inactivity logout and Storefront reload stay clean');

  await emailLogin(first); state.network = true;
  await first.evaluate(`(async()=>${session}.logout())()`); await has(first, 'Server-side revocation was not confirmed');
  await logoutMessage(first, { type: 'signed-out', notice: 'Signed out.' });
  await logoutMessage(first, { type: 'signed-out', epoch: 'stale-logout', notice: 'Signed out successfully.', noticeKind: 'success' });
  await sleep(3300);
  assert.equal(await first.evaluate("!!document.querySelector('[data-session-toast]')"), false);
  await has(first, 'Server-side revocation was not confirmed');
  await reload(first); await has(first, 'Sign in to your account');
  assert.equal(await first.evaluate(`(async()=>${session}.getToken())()`), null);
  state.network = false;
  await emailLogin(first); await idle(first); state.refreshStatus = 401;
  await click(first, 'Stay signed in'); await has(first, 'Your session has ended');
  checks.push('network-failed logout clears local session and blocks reload resurrection; invalid refresh redirects to sign-in');
  }

  }
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, artifacts }, null, 2));
} catch (error) {
  try { if (first) await capture(first, 'failure'); } catch { /* Browser may have exited. */ }
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, artifacts }, null, 2)); process.exitCode = 1;
} finally {
  closing = true;
  state.holdLogin = false;
  state.holdLogout = false; state.holdRefresh = false;
  if (browser) { try { await browser.call('Browser.close'); } catch { /* Already closed. */ } browser.ws.close(); }
  pages.forEach(page => page.ws.close());
  if (chrome.exitCode === null) await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-session-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* Only this test's temporary profile. */ }
  }
}

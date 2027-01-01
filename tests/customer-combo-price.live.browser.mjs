/*
 * The price a customer reads on a combo must equal what the real cart adds for one combo put into an empty cart.
 *
 * Needs a disposable Team Demo Grocery with an active campaign of these fictional combos, and an isolated customer:
 * 1 complete with a combo offer, 2 complete with one product promotion, 3 one of three products sold out (combo offer and
 * product promotion), 4 all sold out, 5 a combo offer but one product no longer sold, 6 one of two products no longer sold,
 * 7 complete with a combo offer and a product promotion. Never run it against a shared cart.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const { PASPM_TEST_ORIGIN, PASPM_TEST_EMAIL, SEED_ACCOUNT_PASSWORD, PASPM_COMBO_PICTURES: pictures } = process.env;
const { origin, hostname } = new URL(PASPM_TEST_ORIGIN);
assert.equal(hostname, '127.0.0.1');
const slug = 'team-demo-grocery';
const api = `${origin}/api/storefront/${slug}`;
const kinds = { 1: 'complete', 2: 'complete', 3: 'available', 4: 'none', 5: 'unknown', 6: 'available', 7: 'complete' };
const words = {
  en: { available: 'Price of available products', none: 'Combo out of stock', unknown: 'See the price in your cart', complete: 'Combo total', detail: 'Combined price' },
  vi: { available: 'Giá các sản phẩm còn hàng', none: 'Combo đã hết hàng', unknown: 'Xem giá trong giỏ hàng', complete: 'Tổng combo', detail: 'Giá combo' },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const errors = [];
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    return page;
  };
  const page = await open();
  const amount = text => Number(text.replace(/\D/g, ''));
  const read = async box => ({
    kind: await box.getAttribute('data-combo-price'),
    label: (await box.locator('span, strong').first().textContent()).trim(),
    total: await box.locator('span + strong').count() ? amount(await box.locator('span + strong').textContent()) : null,
  });

  await page.goto(`${origin}/login?returnStore=${slug}&returnHome=1`);
  await page.locator('#identifier').fill(PASPM_TEST_EMAIL);
  await page.locator('#passcode').fill(SEED_ACCOUNT_PASSWORD);
  await page.locator('button.login-primary[type=submit]').click();
  await page.getByLabel('Account menu').first().waitFor();

  // 1. What the real cart adds, by pressing the real button. The cart is emptied with the page's own request headers.
  const cart = {};
  const empty = (headers, version) => page.evaluate(async ([url, sent, next]) => {
    const response = await fetch(url, { method: 'DELETE', headers: { ...sent, 'if-match': next } });
    if (!response.ok) throw new Error(`empty cart: ${response.status}`);
    return (await response.json()).items.length;
  }, [`${api}/cart`, headers, version]);
  for (const combo of Object.keys(kinds)) {
    await page.goto(`${origin}/storefront?store=${slug}&bundle=${combo}`, { waitUntil: 'networkidle' });
    await page.getByLabel('Account menu').first().waitFor();
    const add = page.locator('.customer-combo-add');
    if (kinds[combo] === 'none') { assert(await add.isDisabled(), 'nothing can be added'); cart[combo] = null; continue; }
    const answered = page.waitForResponse(response => response.url() === `${api}/cart/bundles`);
    await add.click({ timeout: 5000 });
    const response = await answered;
    assert.equal(response.status(), 200);
    const body = await response.json();
    cart[combo] = Number(body.cart.subtotal);
    const sent = await response.request().allHeaders();
    const headers = Object.fromEntries(Object.entries(sent).filter(([name]) => name === 'authorization' || name.startsWith('x-')));
    assert.equal(await empty(headers, `"${body.cart.version}"`), 0, 'the next combo starts from an empty cart');
  }
  console.log('the cart adds', JSON.stringify(cart));

  // 2. Every place that shows a price, in both languages. A guest sees the same prices, and uses none of the 30 session refreshes.
  const look = async (language, width) => {
    const t = words[language];
    const guest = await open();
    await guest.setViewportSize({ width, height: 800 });
    await guest.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: {} }));
    await guest.addInitScript(value => localStorage.setItem('paspm.language', value), language);
    const expectPrice = (shown, combo, where, complete) => {
      const kind = kinds[combo];
      assert.equal(shown.kind, kind, `${where} ${combo}`);
      assert.equal(shown.label, kind === 'complete' ? complete : t[kind], `${where} ${combo}`);
      assert.equal(shown.total, ['complete', 'available'].includes(kind) ? cart[combo] : null, `${where} ${combo} equals the cart`);
    };
    const cards = async (scope, where) => {
      const blocks = await scope.locator('[data-combo]').evaluateAll(nodes => nodes.map(node => node.dataset.combo));
      assert(blocks.length, where);
      for (const combo of blocks) expectPrice(await read(scope.locator(`[data-combo="${combo}"] [data-combo-price]`)), combo, where, t.complete);
      return blocks;
    };
    await guest.goto(`${origin}/customer-home?store=${slug}`, { waitUntil: 'networkidle' });
    assert.equal(await guest.evaluate(() => document.documentElement.lang), language);
    const onHome = await cards(guest.locator('[data-module=BUNDLE]'), 'home');
    assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth), width);
    if (pictures) await guest.locator('[data-module=BUNDLE]').screenshot({ path: `${pictures}/combo-home-${language}-${width}.png` });
    const inDetail = new Set();
    for (const combo of Object.keys(kinds)) {
      await guest.goto(`${origin}/storefront?store=${slug}&bundle=${combo}`, { waitUntil: 'networkidle' });
      expectPrice(await read(guest.locator('.customer-combo-info [data-combo-price]')), combo, 'detail', t.detail);
      const price = guest.locator('.customer-combo-info [data-combo-price] span + strong');
      if (await price.count()) {
        assert(await price.evaluate(el => el.getBoundingClientRect().height < 1.9 * parseFloat(getComputedStyle(el).fontSize)), `price of combo ${combo} on one line`);
        assert(await price.evaluate(el => el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).display === 'inline'), `price of combo ${combo} inside its card`);
      }
      for (const other of await cards(guest.locator('.customer-combo-more'), 'more combos')) inDetail.add(other);
      assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth), width);
      if (pictures && ['2', '3', '5'].includes(combo)) await guest.locator('.customer-combo-info').screenshot({ path: `${pictures}/combo-${combo}-${language}-${width}.png` });
    }
    for (const product of [9, 12, 14, 19, 25]) {
      await guest.goto(`${origin}/product/${product}?store=${slug}`, { waitUntil: 'networkidle' });
      await cards(guest.locator('.customer-related-combos'), `product ${product}`);
    }
    console.log(`PASS ${language} ${width}: home ${onHome.join()}, detail 1-7, more combos ${[...inDetail].sort().join()}, product pages`);
  };
  await Promise.all(['en', 'vi'].flatMap(language => [1280, 320].map(width => look(language, width))));
  assert.deepEqual(errors, []);
  console.log('PASS customer-combo-price');
} finally { await browser.close(); }

// Disposable Grocery, before the active campaign fixture. Use one existing line (product 22).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const { PASPM_TEST_ORIGIN, PASPM_TEST_EMAIL, SEED_ACCOUNT_PASSWORD } = process.env;
const { origin, hostname } = new URL(PASPM_TEST_ORIGIN);
assert.equal(hostname, '127.0.0.1');
const slug = 'team-demo-grocery';
const home = origin + '/customer-home?store=' + slug;
const cart = origin + '/cart?store=' + slug;
const api = origin + '/api/storefront/' + slug;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = [];
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 680 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7000);
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const shelves = await (await page.request.get(api + '/category-shelves')).json();
    const [current, covered, visible] = shelves[0].products;
    const detail = origin + '/product/' + current.productId + '?store=' + slug;
    const rows = page.locator('[data-category-shelf]');
    const title = page.locator('#fm-products-title');
    const top = () => title.evaluate(node => node.getBoundingClientRect().top);
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const check = async (label, run) => {
      try {
        await run();
        console.log('PASS', width, label);
      } catch (error) {
        failures.push([width, label, error.message.split('\n')[0]]);
      }
    };
    const endpoint = api + '/category-shelves';
    await check('four-second response at the top', async () => {
      await page.route(endpoint, async route => {
        await page.waitForTimeout(4000);
        await route.fulfill({ json: shelves }).catch(() => {});
      });
      await page.goto(home);
      await title.waitFor();
      await rows.nth(2).waitFor();
      assert.deepEqual(await rows.locator('h2').allTextContents(), shelves.map(s => s.name));
      assert.equal(await page.evaluate(() => scrollY), 0);
    });
    await page.unroute(endpoint);
    await check('defer while reading then reveal on return', async () => {
      const release = Promise.withResolvers();
      await page.route(endpoint, async route => { await release.promise; await route.fulfill({ json: shelves }); });
      await page.goto(home);
      await title.waitFor();
      await title.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const before = await top();
      const response = page.waitForResponse(endpoint);
      release.resolve();
      await response;
      await settle();
      assert.equal(await top(), before);
      assert.equal(await rows.count(), 0);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await rows.nth(2).waitFor();
    });
    await page.unroute(endpoint);
    const layout = await (await page.request.get(api + '/home')).json();
    const active = { ...layout, campaignName: 'Fictional campaign', fallbackType: null, zones: [] };
    const homeEndpoint = api + '/home';
    const suggest = api + '/suggestions';
    const viewAll = async userScroll => {
      await page.route(homeEndpoint, r => r.fulfill({ json: { ...active, personalisation: true } }));
      const release = Promise.withResolvers();
      await page.route(suggest, async r => {
        await release.promise;
        await r.fulfill({ json: { forYou: [{ product: visible, reason: 'Fixture' }], buyAgain: [] } });
      });
      await page.goto(detail);
      await rows.last().locator('.shelf-all').press('Enter');
      await page.waitForFunction(() => document.activeElement?.id === 'fm-products-title');
      await settle();
      // Exercise the browser fallback when automatic scroll anchoring is unavailable.
      if (!userScroll) await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; });
      if (userScroll) {
        await page.mouse.move(100, 200);
        await page.mouse.wheel(0, 240);
        await page.waitForFunction(() => document.querySelector('#fm-products-title').getBoundingClientRect().top < -40);
      }
      const response = page.waitForResponse(suggest);
      release.resolve();
      await response;
      await page.locator('[data-suggestion]').first().waitFor();
      await page.waitForLoadState('networkidle');
      const y = await top();
      assert(userScroll ? y < -40 : y >= 0 && y <= 120, 'unexpected title position ' + y);
      assert.equal(await rows.getByRole('button', { name: 'View ' + visible.name, exact: true }).count(), 1);
    };
    for (const manual of [false, true]) {
      await check(manual ? 'respect manual scroll' : 'align View all after late suggestion', () => viewAll(manual));
      await page.unroute(homeEndpoint);
      await page.unroute(suggest);
    }
    await check('combo does not block fallback or duplicate products', async () => {
      await page.route(homeEndpoint, route => route.fulfill({ json: { ...active, zones: [{ name: 'BUNDLE',
        placements: [{ type: 'BUNDLE', blockNo: 1, startPosition: 1, products: [current, covered] }] }] } }));
      await page.route(api + '/products/*/related-products', route => route.fulfill({ json: [covered, visible] }));
      await page.goto(detail, { waitUntil: 'networkidle' });
      assert(await page.locator('.customer-related-combos').isVisible());
      assert.equal(await rows.getByRole('button', { name: 'View ' + covered.name, exact: true }).count(), 0);
      assert.equal(await rows.first().getByRole('button', { name: 'View ' + visible.name, exact: true }).count(), 1);
      assert.equal(await rows.first().locator('h2').textContent(), 'You may also like');
    });
    await page.unroute(homeEndpoint);
    await page.unroute(api + '/products/*/related-products');
    await page.goto(origin + '/login?returnStore=' + slug + '&returnHome=1');
    await page.locator('#identifier').fill(PASPM_TEST_EMAIL);
    await page.locator('#passcode').fill(SEED_ACCOUNT_PASSWORD);
    await page.locator('button.login-primary[type=submit]').click();
    await page.getByLabel('Account menu').first().waitFor();
    await page.route(api + '/cart/items', route => route.fulfill({ status: 503, json: {} }));
    for (const url of [home, detail, cart]) {
      await check('failed keyboard add ' + new URL(url).pathname, async () => {
        await page.goto(url, { waitUntil: 'networkidle' });
        const button = rows.first().locator('.fm-add-cart').first();
        await button.focus();
        const failed = page.waitForResponse(api + '/cart/items');
        await page.keyboard.press('Enter');
        assert.equal((await failed).status(), 503);
        await settle();
        assert(await button.evaluate(node => document.activeElement === node));
      });
    }
    await page.unroute(api + '/cart/items');
    for (const label of ['Home', 'More in ', 'You may also like']) {
      await check('successful keyboard add focus in ' + label, async () => {
        await page.route(homeEndpoint, route => route.fulfill({ json: active }));
        await page.route(api + '/products/*/related-products', route => route.fulfill({ json: [visible, shelves[1].products[0]] }));
        try {
          await page.goto(label === 'Home' ? home : detail, { waitUntil: 'networkidle' });
          const row = label === 'Home' ? rows.first() : rows.filter({ has: page.locator('h2', { hasText: label }) });
          const add = row.locator('.fm-add-cart:not([aria-label="Add to cart ' + covered.name + '"])').first();
          const name = (await add.getAttribute('aria-label')).slice('Add to cart '.length);
          const saved = page.waitForResponse(api + '/cart/items');
          await add.press('Enter');
          assert((await saved).ok());
          await page.waitForLoadState('networkidle');
          const target = label === 'You may also like' ? row.locator('h2') : add;
          const focused = await target.evaluate(el => document.activeElement === el);
          await page.goto(cart, { waitUntil: 'networkidle' });
          const remove = page.getByRole('button', { name: 'Remove ' + name, exact: true });
          await remove.click();
          await remove.waitFor({ state: 'detached' });
          assert(focused, label);
        } finally {
          await page.unroute(homeEndpoint);
          await page.unroute(api + '/products/*/related-products');
        }
      });
    }
    await check('transparent cart and heading size', async () => {
      await page.goto(cart, { waitUntil: 'networkidle' });
      assert(await page.locator('.customer-other-shelves').evaluate(el =>
        getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)' &&
        parseFloat(getComputedStyle(el.querySelector('h2')).fontSize) <= parseFloat(getComputedStyle(document.querySelector('.customer-cart-title')).fontSize)));
    });
    await check('successful add focuses the originating second row', async () => {
      await page.route(homeEndpoint, route => route.fulfill({ json: active }));
      await page.route(api + '/cart/related-products', route => route.fulfill({ json: [shelves[1].products[0]] }));
      await page.goto(cart, { waitUntil: 'networkidle' });
      assert.equal(await rows.count(), 2);
      const button = rows.nth(1).locator('.fm-add-cart').first();
      const name = (await button.getAttribute('aria-label')).slice('Add to cart '.length);
      await button.press('Enter');
      const remove = page.getByRole('button', { name: 'Remove ' + name, exact: true });
      await remove.waitFor();
      await page.waitForLoadState('networkidle');
      const focused = await rows.nth(1).locator('h2').evaluate(h => document.activeElement === h);
      await remove.click();
      await remove.waitFor({ state: 'detached' });
      assert(focused);
    });
    await page.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}

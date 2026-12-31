// Run against a disposable Team Demo Grocery with an active campaign and ready layout and approved coffee group.
// Use PASPM_TEST_ORIGIN, PASPM_COFFEE_ID and Playwright installed on the Node search path.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = new URL(process.env.PASPM_TEST_ORIGIN);
assert.equal(site.hostname, '127.0.0.1');
const id = Number(process.env.PASPM_COFFEE_ID);
assert(Number.isSafeInteger(id) && id > 0);
const store = 'team-demo-grocery';
const home = site.origin + '/customer-home?store=' + store;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.route('**/*', route => route.request().url().startsWith(site.origin + '/') ? route.continue() : route.abort());
    let calls = 0;
    page.on('request', request => { if (request.url().endsWith('/suggestions')) calls++; });
    await page.goto(site.origin + '/product/' + id + '?store=' + store);
    await page.waitForFunction(({ store, id }) =>
      JSON.parse(sessionStorage.getItem('paspm.views.v1'))?.stores[store]?.[0]?.id === id, { store, id });
    // Exercise the live layout and its opposite, changing only the Featured zone.
    const section = page.locator('section[aria-label="For you"]');
    const checkOrder = async featured => {
      await section.waitFor();
      assert.match(await section.innerText(), /Bought together with Cà phê đen/);
      assert.equal(await page.locator('#fm-banner').count(), featured ? 1 : 0);
      assert(await section.evaluate(node => {
        const main = document.querySelector('main');
        const hero = main.querySelector('.freshora-hero');
        const banner = main.querySelector('#fm-banner');
        const catalogue = main.querySelector('#fm-products');
        return node.parentElement === main && hero.nextElementSibling === node &&
          (!banner || !!(node.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING)) &&
          !!(node.compareDocumentPosition(catalogue) & Node.DOCUMENT_POSITION_FOLLOWING);
      }), 'For you follows the hero directly and precedes Featured products and the catalogue');
      assert(await section.evaluate(node => node.getBoundingClientRect().right <= window.innerWidth));
    };
    const homeApi = '/api/storefront/' + store + '/home';
    const response = page.waitForResponse(r => new URL(r.url()).pathname === homeApi);
    await page.goto(home);
    const layout = await (await response).json();
    const featured = layout.zones.some(zone => zone.name === 'BANNER' && zone.placements.some(block => block.products.length));
    await checkOrder(featured);
    const zones = layout.zones.filter(zone => zone.name !== 'BANNER');
    if (!featured) {
      const product = await (await page.request.get(site.origin + '/api/storefront/' + store + '/products/' + id)).json();
      zones.push({ name: 'BANNER', placements: [{ type: 'BANNER', blockNo: 1, startPosition: 1, products: [product] }] });
    }
    await page.route('**' + homeApi, route => route.fulfill({ json: { ...layout, zones, fallbackType: null } }));
    await page.goto(home);
    await checkOrder(!featured);
    // A guest has no order history. Exercise Buy again placement separately with a simulated repeat purchase.
    const suggestionsApi = '**/' + store + '/suggestions';
    await page.route(suggestionsApi, async route => {
      const live = await (await route.fetch()).json();
      const [purchase, ...forYou] = live.forYou;
      await route.fulfill({ json: { forYou, buyAgain: [{ ...purchase, reason: 'Bought 1 time' }] } });
    });
    for (const withFeatured of [!featured, featured]) {
      if (withFeatured === featured) await page.unroute('**' + homeApi);
      await page.goto(home);
      const repeat = page.locator('section[aria-label="Buy again"]');
      await repeat.waitFor();
      assert.equal(await page.locator('#fm-banner').count(), withFeatured ? 1 : 0);
      assert(await repeat.evaluate(node => {
        let next = node.nextElementSibling;
        const rows = document.querySelectorAll('main > [data-category-shelf]');
        for (const row of rows) {
          if (next !== row) return false;
          next = next.nextElementSibling;
        }
        return node.parentElement === document.querySelector('main') && next === document.querySelector('#fm-products');
      }), 'Only category shelves may stand between Buy again and the catalogue');
    }
    await page.unroute(suggestionsApi);
    await page.goto(home);
    await checkOrder(featured);
    const other = await page.context().newPage();
    await other.route('**/*', route => route.request().url().startsWith(site.origin + '/') ? route.continue() : route.abort());
    await other.goto(site.origin + '/product/' + id + '?store=' + store);
    await other.waitForFunction(() => !!sessionStorage.getItem('paspm.views.v1'));
    await page.evaluate(() => localStorage.setItem('paspm.suggestions.off', '1'));
    const before = calls;
    await page.goto(home, { waitUntil: 'networkidle' });
    assert(calls > before);
    await checkOrder(featured);
    assert.equal(await page.evaluate(() => localStorage.getItem('paspm.suggestions.off')), null);
    assert.equal(await page.getByRole('button', { name: /Turn (off|on) suggestions|Clear recently viewed/ }).count(), 0);
    const request = other.waitForRequest(req => req.url().endsWith('/suggestions'));
    await other.goto(home);
    assert.deepEqual((await request).postDataJSON(), { viewedProductIds: [id] });
    await other.close();

    // A guest can browse without Web Storage. A product visit must not enter the request.
    await page.addInitScript(() => {
      for (const method of ['getItem', 'setItem', 'removeItem']) {
        Storage.prototype[method] = () => { throw new DOMException('Blocked', 'SecurityError'); };
      }
    });
    // Unchanged session recovery offers a local exit when it cannot verify storage.
    await page.goto(home);
    const leaveRecovery = page.getByRole('button', { name: 'Go to sign in' });
    await leaveRecovery.waitFor();
    const empty = page.waitForResponse(r => r.url().endsWith('/suggestions'));
    await leaveRecovery.click();
    const result = await empty;
    assert.deepEqual(result.request().postDataJSON(), { viewedProductIds: [] });
    assert.equal(result.status(), 200);
    await page.locator('#fm-products').waitFor();
    await page.locator('#fm-products .fm-picture-button').first().click();
    await page.waitForURL(url => url.pathname.startsWith('/product/'));
    await page.locator('#product-main').waitFor();
    const afterVisit = page.waitForResponse(r => r.url().endsWith('/suggestions'));
    await page.goBack();
    const after = await afterVisit;
    assert.equal(after.status(), 200);
    assert.deepEqual(after.request().postDataJSON(), { viewedProductIds: [] });
    await context.close();
  }
} finally {
  await browser.close();
}

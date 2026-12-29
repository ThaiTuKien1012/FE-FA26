// Run against a disposable Team Demo Grocery with an enabled campaign and approved coffee group.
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
    await page.goto(home);
    const section = page.locator('section[aria-label="For you"]');
    await section.waitFor();
    assert.match(await section.innerText(), /Bought together with Cà phê đen/);
    assert(await section.evaluate(node => {
      const banner = document.querySelector('#fm-banner') ?? document.querySelector('.freshora-hero');
      return node.parentElement === document.querySelector('main') &&
        !!(banner.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !!(node.compareDocumentPosition(document.querySelector('#fm-products')) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), 'For you belongs in main after the banner and before the catalogue');
    assert(await section.evaluate(node => node.getBoundingClientRect().right <= window.innerWidth));
    const other = await page.context().newPage();
    await other.route('**/*', route => route.request().url().startsWith(site.origin + '/') ? route.continue() : route.abort());
    await other.goto(site.origin + '/product/' + id + '?store=' + store);
    await other.waitForFunction(() => !!sessionStorage.getItem('paspm.views.v1'));
    await page.getByRole('button', { name: 'Turn off suggestions' }).click();
    const before = calls;
    await page.goto(home, { waitUntil: 'networkidle' });
    assert.equal(calls, before);
    assert.equal(await section.count(), 0);
    await page.getByRole('button', { name: 'Turn on suggestions' }).click();
    assert.equal(await other.evaluate(() => sessionStorage.getItem('paspm.views.v1')), null);
    const request = other.waitForRequest(req => req.url().endsWith('/suggestions'));
    await other.goto(home);
    assert.deepEqual((await request).postDataJSON(), { viewedProductIds: [] });
    await other.close();
    await context.close();
  }
} finally {
  await browser.close();
}

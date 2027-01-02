// Use a disposable seeded Team Demo Grocery and an isolated fictional customer, never a shared cart.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const { PASPM_TEST_ORIGIN, PASPM_TEST_EMAIL, SEED_ACCOUNT_PASSWORD } = process.env;
const { origin, hostname } = new URL(PASPM_TEST_ORIGIN);
assert.equal(hostname, '127.0.0.1');
const slug = 'team-demo-grocery';
const home = origin + '/customer-home?store=' + slug;
const api = origin + '/api/storefront/' + slug;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 680 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7000);
    const errors = [];
    const events = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (req.url().endsWith('/interactions')) events.push(req.method()); });
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const rows = page.locator('[data-category-shelf]');
    const first = rows.first();
    const catalogue = page.locator('#fm-products');
    const expected = await (await page.request.get(api + '/category-shelves')).json();
    assert.equal(expected.length, 3);
    assert(expected.every(row => row.type === 'CATEGORY' && !('title' in row)));
    await page.goto(home, { waitUntil: 'networkidle' });
    assert.deepEqual(await rows.locator('h2').allTextContents(), expected.map(row => row.name));
    const order = await page.locator('[data-highlight], [data-category-shelf], #fm-products').evaluateAll(nodes =>
      nodes.map(node => node.dataset.highlight ?? (node.id === 'fm-products' ? 'catalogue' : 'category')));
    const highlights = (await (await page.request.get(api + '/home')).json()).highlights.map(row => row.key);
    assert.deepEqual(order, [...highlights.filter(key => key !== 'NEW_ARRIVALS'), 'category', 'category', 'category',
      ...highlights.filter(key => key === 'NEW_ARRIVALS'), 'catalogue']);
    const cards = first.locator('.fm-picture-button');
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))),
      expected[0].products.map(p => 'View ' + p.name));
    const checkWidth = async () => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const sizes = await first.evaluate(row => {
        const rect = row.querySelector('.customer-row').getBoundingClientRect();
        const boxes = [...row.querySelectorAll('article')].map(node => node.getBoundingClientRect());
        return [boxes.filter(box => box.left >= rect.left && box.right <= rect.right).length,
          boxes.some(box => box.left < rect.right && box.right > rect.right),
          [...row.querySelectorAll('button, a')].every(node => {
            const box = node.getBoundingClientRect();
            return box.width >= 44 && box.height >= 44;
          })];
      });
      assert.equal(sizes[0], width === 390 ? 1 : 4);
      if (width === 390) assert(sizes[1]);
      assert(sizes[2]);
    };
    await checkWidth();
    await first.locator('.customer-row').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-category-shelf] .customer-row').scrollLeft > 0);
    await first.locator('.shelf-all').press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'fm-products-title');
    const brands = await catalogue.locator('.fm-product-brand').allTextContents();
    assert(brands.length && brands.every(name => name === expected[0].name));
    await cards.first().press('Enter');
    await page.waitForURL('**/product/**');
    const detail = page.url();
    const current = expected[0].products[0];
    const other = expected[0].products[1];
    await first.waitFor();
    await checkWidth();
    assert.equal(await first.locator('h2').textContent(), 'More in ' + expected[0].name);
    assert.equal(await first.getByRole('button', { name: 'View ' + current.name, exact: true }).count(), 0);
    const link = await first.locator('.shelf-all').getAttribute('href');
    assert.equal(new URL(link, origin).searchParams.get('categoryId'), String(expected[0].categoryId));
    await first.locator('.shelf-all').press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'fm-products-title');
    // The existing router consumes the category parameter on mount.
    assert.equal(new URL(page.url()).searchParams.get('store'), slug);
    assert.deepEqual(await catalogue.locator('.fm-product-brand').allTextContents(), brands);
    await page.goBack();
    await page.waitForURL(detail);

    let related = 0;
    await page.route(api + '/products/*/related-products', route => {
      related++;
      return route.fulfill({ json: [other] });
    });
    await page.route(api + '/home', route => route.fulfill({ status: 503, json: {} }));
    await page.reload({ waitUntil: 'networkidle' });
    await first.waitFor();
    assert.equal(related, 0);
    assert.equal(await rows.count(), 1);
    await page.unroute(api + '/home');
    await page.route(api + '/home', async route => {
      const response = await route.fetch();
      await route.fulfill({ json: { ...await response.json(), campaignName: 'Fixture', fallbackType: null, zones: [] } });
    });
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await rows.locator('h2').allTextContents(), ['You may also like', 'More in ' + expected[0].name]);
    assert.equal(await rows.getByRole('button', { name: 'View ' + other.name, exact: true }).count(), 1);
    await page.route('**/category-shelf*', route => route.fulfill({ status: 503, json: {} }));
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await rows.locator('h2').allTextContents(), ['You may also like']);
    await page.unroute('**/category-shelf*');
    await page.unroute(api + '/home');
    await page.route(api + '/category-shelves', route => route.fulfill({ status: 503, json: {} }));
    await page.goto(home, { waitUntil: 'networkidle' });
    assert.equal(await rows.count(), 0);
    assert(await catalogue.locator('article').first().isVisible());
    await page.unroute(api + '/category-shelves');
    await page.goto(origin + '/login?returnStore=' + slug + '&returnHome=1');
    await page.locator('#identifier').fill(PASPM_TEST_EMAIL);
    await page.locator('#passcode').fill(SEED_ACCOUNT_PASSWORD);
    await page.locator('button.login-primary[type=submit]').click();
    await page.getByLabel('Account menu').first().waitFor();
    await page.goto(origin + '/cart?store=' + slug, { waitUntil: 'networkidle' });
    // The disposable account has a line from this category.
    await first.waitFor();
    assert.equal(await first.locator('h2').textContent(), "More like what's in your cart");
    await checkWidth();
    const before = await first.locator('article').count();
    const held = Promise.withResolvers();
    const requested = Promise.withResolvers();
    await page.route(api + '/cart/category-shelf*', async route => {
      requested.resolve();
      await held.promise;
      await route.continue();
    });
    const button = first.locator('.fm-add-cart').first();
    const name = (await button.getAttribute('aria-label')).slice('Add to cart '.length);
    await button.scrollIntoViewIfNeeded();
    await button.press('Enter');
    await requested.promise;
    assert.equal(await first.locator('article').count(), before - 1);
    assert.equal(await first.getByRole('button', { name: 'Add to cart ' + name, exact: true }).count(), 0);
    const checkout = page.locator('.customer-checkout-open');
    const position = () => checkout.evaluate(el => Math.round(el.getBoundingClientRect().top + scrollY));
    const top = await position();
    const response = page.waitForResponse(r => r.url().startsWith(api + '/cart/category-shelf'));
    held.resolve();
    await response;
    await page.waitForLoadState('networkidle');
    assert.equal(await position(), top);
    await page.getByRole('button', { name: 'Remove ' + name, exact: true }).click();
    await first.getByRole('button', { name: 'Add to cart ' + name, exact: true }).waitFor();
    assert.equal(await first.locator('article').count(), before);
    assert.deepEqual(events, []);
    assert.deepEqual(errors, []);
    console.log('PASS', width);
    await page.close();
  }
} finally {
  await browser.close();
}

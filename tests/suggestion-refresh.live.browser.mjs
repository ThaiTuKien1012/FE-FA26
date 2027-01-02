// Use the disposable Grocery Store after the demo order. The cart write and 429 are simulated.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const { PASPM_TEST_ORIGIN, PASPM_TEST_EMAIL, SEED_ACCOUNT_PASSWORD } = process.env;
const { origin, hostname } = new URL(PASPM_TEST_ORIGIN);
assert.equal(hostname, '127.0.0.1');
const store = 'team-demo-grocery';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ hasTouch: true });
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await page.route('**/interactions', route => route.fulfill({ status: 204 }));
  await page.goto(origin + '/login?returnStore=' + store + '&returnHome=1');
  await page.locator('#identifier').fill(PASPM_TEST_EMAIL);
  await page.locator('#passcode').fill(SEED_ACCOUNT_PASSWORD);
  await page.locator('button.login-primary[type=submit]').click();
  await page.getByLabel('Account menu').first().waitFor();
  let cart;
  await page.route('**/' + store + '/cart', async route => {
    const response = await route.fetch();
    cart = await response.json();
    await route.fulfill({ response });
  });
  await page.goto(origin + '/customer-home?store=' + store, { waitUntil: 'networkidle' });
  assert.equal(cart.items.length, 0);
  const repeat = page.locator('section[aria-label="Buy again"]');
  const direct = page.locator('section[aria-label="For you"]');
  const coffee = repeat.getByRole('button', { name: 'Add to cart Cà phê đen', exact: true });
  const milk = repeat.getByRole('button', { name: 'View Sữa đặc', exact: true });
  const milkAdd = repeat.getByRole('button', { name: 'Add to cart Sữa đặc', exact: true });
  const ice = direct.getByRole('button', { name: 'View Đá viên', exact: true });
  await Promise.all([coffee.waitFor(), milk.waitFor(), ice.waitFor()]);
  const added = Promise.withResolvers();
  const release = Promise.withResolvers();
  const refresh = Promise.withResolvers();
  const respond = Promise.withResolvers();
  await page.route('**/' + store + '/cart/items', async route => {
    const { productId } = route.request().postDataJSON();
    added.resolve();
    await release.promise;
    await route.fulfill({ json: { ...cart, version: Number(cart.version) + 1, items: [{ itemId: productId, productId, quantity: 1 }] } });
  });
  await page.route('**/' + store + '/suggestions', async route => {
    refresh.resolve();
    await respond.promise;
    await route.fulfill({ status: 429, json: { error: 'Too many attempts' } });
  });
  await coffee.focus();
  await coffee.press('Enter');
  await added.promise;
  assert.equal(await coffee.count(), 0, 'hide the added product before the cart response');
  release.resolve();
  await refresh.promise;
  assert(await milk.isVisible() && await ice.isVisible(), 'retain both sections during refresh');
  assert(await milkAdd.evaluate(button => document.activeElement === button), 'move focus to the Add button of the next product');
  respond.resolve();
  await repeat.waitFor({ state: 'detached' });
  await direct.waitFor({ state: 'detached' });
  assert(await page.locator('#fm-products').isVisible());
  const shelves = page.locator('main > [data-category-shelf]');
  assert.equal(await shelves.count(), 3);
  assert(await shelves.first().locator('h2').evaluate(node => node === document.activeElement),
    'keep focus on the next visible heading when the refresh fails');
  assert.equal(await page.getByRole('button', { name: 'Turn off suggestions' }).count(), 0, 'no section, no link');

  await page.unroute('**/' + store + '/cart/items');
  await page.unroute('**/' + store + '/suggestions');
  // Any real product of this Store is a valid card template; its ids differ from one database to another.
  const product = (await (await page.request.get(origin + '/api/storefront/' + store + '/products?pageSize=1')).json()).items[0];
  const rows = Array.from({ length: 7 }, (_, index) => ({
    product: { ...product, productId: index + 1, name: 'Keyboard ' + index }, reason: 'Fixture',
  }));
  const writes = [];
  let results;
  await page.route('**/' + store + '/suggestions', route => route.fulfill({ json: results }));
  await page.route('**/' + store + '/cart/items', async route => {
    const { productId } = route.request().postDataJSON();
    writes.push(productId);
    const items = writes.map(id => ({ itemId: id, productId: id, quantity: 1 }));
    await route.fulfill({ json: { ...cart, version: Number(cart.version) + writes.length, items } });
  });
  const visibleFocus = locator => locator.evaluate(node => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const row = node.closest('.customer-row')?.getBoundingClientRect();
    return document.activeElement === node && r.top >= 0 && r.bottom <= innerHeight &&
      r.left >= 0 && r.right <= innerWidth && (!row || (r.left >= row.left && r.right <= row.right)) && node.contains(hit);
  });
  for (const [width, section, count] of [[1440, repeat, 1], [390, direct, 1], [390, repeat, 6], [390, direct, 6]]) {
    const items = rows.slice(0, count);
    results = section === repeat ? { forYou: rows.slice(6), buyAgain: items } : { forYou: items, buyAgain: rows.slice(6) };
    await page.setViewportSize({ width, height: 844 });
    await page.goto(origin + '/customer-home?store=' + store, { waitUntil: 'networkidle' });
    const buttons = section.locator('.fm-add-cart');
    assert.equal(await buttons.count(), count);
    assert(await repeat.evaluate(node => {
      const rows = document.querySelectorAll('main > [data-category-shelf]');
      if (rows.length !== 3) return false;
      for (const row of rows) {
        if (node.nextElementSibling !== row) return false;
        node = row;
      }
      return node.nextElementSibling.id === 'fm-products';
    }), 'all three Grocery shelves directly follow Buy again before the full list');
    const title = await section.evaluate(node => node.nextElementSibling.querySelector('h2').textContent);
    const target = count === 1 ? page.getByRole('heading', { name: title, exact: true }) : buttons.last();
    await buttons.last().scrollIntoViewIfNeeded();
    await buttons.last().focus();
    writes.length = 0;
    await page.keyboard.press('Enter');
    await page.getByLabel('Item added to cart').waitFor();
    await page.waitForLoadState('networkidle');
    assert(await visibleFocus(target), 'focus is on screen and uncovered in ' + width + 'px after adding from ' + count + ' cards');
    if (count > 1) {
      // A horizontal scroll between keystrokes must not turn Enter into a blind purchase.
      await section.locator('.customer-row').evaluate(row => row.scrollTo({ left: 0, behavior: 'instant' }));
      assert.equal(await visibleFocus(target), false);
      await page.keyboard.press('Enter');
      assert(await visibleFocus(target), 'Enter reveals the hidden button without activating it');
      assert.deepEqual(writes, [count]);
      // Space is what a shopper presses to page down, and it activates a focused button on key up.
      for (const hide of [
        () => section.locator('.customer-row').evaluate(row => row.scrollTo({ left: 0, behavior: 'instant' })),
        () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })),
      ]) {
        await hide();
        assert.equal(await visibleFocus(target), false);
        await page.keyboard.press('Space');
        assert(await visibleFocus(target), 'Space reveals the hidden button without activating it');
        await page.waitForLoadState('networkidle');
        assert.deepEqual(writes, [count]);
      }
    }
    // A visible button still works with either key.
    await page.keyboard.press(section === repeat ? 'Space' : 'Enter');
    if (count > 1) {
      await page.waitForFunction(n => document.querySelectorAll('[data-suggestion]').length === n, count - 1);
      await page.getByRole('button', { name: 'Open cart (2)' }).waitFor();
    }
    assert.deepEqual(writes, count === 1 ? [1] : [count, count - 1]);
  }

  // A mouse or a finger press adds without moving the page or the focus: first and last card of a row, and an only card.
  // Several presses share one page load, because the backend allows 30 session refreshes in 15 minutes.
  const card = id => ({ product: { ...product, productId: id, name: 'Pointer ' + id }, reason: 'Fixture' });
  const six = from => Array.from({ length: 6 }, (_, index) => card(from + index));
  const moved = [];
  for (const [width, press] of [[1440, 'click'], [1280, 'click'], [768, 'tap'], [390, 'tap'], [320, 'tap']]) {
    for (const [buyAgain, forYou, presses] of [
      [six(1), six(7), [[repeat, 0], [repeat, 4], [direct, 0], [direct, 4]]],
      [[card(1)], [card(2)], [[repeat, 0], [direct, 0]]],
    ]) {
      results = { buyAgain, forYou };
      await page.setViewportSize({ width, height: 844 });
      await page.goto(origin + '/customer-home?store=' + store, { waitUntil: 'networkidle' });
      writes.length = 0;
      for (const [section, position] of presses) {
        const button = section.locator('.fm-add-cart').nth(position);
        const name = await button.getAttribute('aria-label');
        const last = position === await section.locator('.fm-add-cart').count() - 1;
        // Low on the screen, so that centring another card would show.
        await button.evaluate(node => {
          node.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'instant' });
          window.scrollBy({ top: 60, behavior: 'instant' });
        });
        // Where the row of the pressed card starts on the screen; the card itself leaves the row. When a message appears
        // higher on the page, Chrome changes scrollY to keep the row in place, so scrollY says nothing about it.
        const above = await section.evaluateHandle(node => {
          let item = node.previousElementSibling;
          while (item && !item.getClientRects().length) item = item.previousElementSibling;
          return item;
        });
        const place = () => above.evaluate(node => Math.round(node.getBoundingClientRect().bottom));
        const before = await place();
        const sent = writes.length;
        await button[press]();
        await page.getByLabel('Item added to cart').waitFor();
        await page.waitForLoadState('networkidle');
        assert.equal(writes.length, sent + 1, 'one press, one add');
        const after = await place();
        const state = await page.evaluate(() => ({ focus: document.activeElement === document.body ? 'body' : document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent }));
        // Rounding of the layout moves it by one pixel.
        if (Math.abs(after - before) > 1 || state.focus !== 'body') {
          moved.push(`${press} ${width}px ${name}${last ? ' (last in row)' : ''}: on screen ${before} -> ${after}, focus ${state.focus}`);
        }
        await page.getByRole('button', { name: 'Continue shopping' }).click();
      }
    }
  }
  assert.deepEqual(moved, [], 'a pointer press leaves the page and the focus where they are');
} finally {
  await browser.close();
}

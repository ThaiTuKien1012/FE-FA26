/*
 * Errors beside the fields, from the real server, in both languages:
 * - the pickup contact answers {fieldErrors: {email: text}};
 * - DTO validation answers {code: VALIDATION_ERROR, fieldErrors: [{field, message}]}.
 * Use a disposable seeded Team Demo Grocery and an isolated fictional customer, never a shared cart. No order is placed.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const { PASPM_TEST_ORIGIN, PASPM_TEST_EMAIL, SEED_ACCOUNT_PASSWORD, PASPM_FIELD_PICTURES: pictures } = process.env;
const { origin, hostname } = new URL(PASPM_TEST_ORIGIN);
assert.equal(hostname, '127.0.0.1');
const slug = 'team-demo-grocery';
const words = {
  en: { email: 'Enter a valid email address of up to 254 characters.', general: 'The request is invalid.', register: 'Check the information you entered and try again.' },
  vi: { email: 'Bạn hãy nhập email đúng, tối đa 254 ký tự.', general: 'Yêu cầu chưa hợp lệ.', register: 'Bạn hãy kiểm tra thông tin đã nhập rồi thử lại.' },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await page.goto(`${origin}/login?returnStore=${slug}&returnHome=1`);
  await page.locator('#identifier').fill(PASPM_TEST_EMAIL);
  await page.locator('#passcode').fill(SEED_ACCOUNT_PASSWORD);
  await page.locator('button.login-primary[type=submit]').click();
  await page.getByLabel('Account menu').first().waitFor();
  const added = page.waitForResponse(response => response.url().endsWith('/cart/items'));
  await page.locator('#fm-products .fm-add-cart').first().click();
  assert.equal((await added).status(), 200);

  const orders = `${origin}/api/storefront/${slug}/checkout/orders`;
  const submit = async () => {
    const answer = page.waitForResponse(response => response.url() === orders && response.request().method() === 'POST');
    await page.locator('dialog[open] .customer-checkout-confirm').click();
    const response = await answer;
    assert.equal(response.status(), 400);
    return response.json();
  };
  for (const language of ['en', 'vi']) {
    const t = words[language];
    await page.evaluate(value => localStorage.setItem('paspm.language', value), language);
    await page.goto(`${origin}/cart?store=${slug}`, { waitUntil: 'networkidle' });
    await page.locator('.customer-checkout-open').click();
    const form = page.locator('dialog[open] .checkout-contact');
    await form.locator('[name=fullName]').fill('Fictional Shopper');
    await form.locator('[name=phone]').fill('0900000000');
    // The browser and the page accept this address; only the server knows better.
    await form.locator('[name=email]').fill('a..b@example.test');
    const contact = await submit();
    assert.deepEqual(Object.keys(contact.fieldErrors), ['email'], 'the contact answers a map');
    await form.locator('#contact-error-email').waitFor();
    assert.equal(await form.locator('#contact-error-email').textContent(), t.email);
    assert.equal(await page.evaluate(() => document.activeElement.name), 'email');
    if (pictures) await page.screenshot({ path: `${pictures}/field-contact-${language}.png` });

    // The page never sends an empty quote, so the request is changed on its way to get the real DTO answer.
    await form.locator('[name=email]').fill('buyer@example.test');
    await page.route(orders, route => route.continue({ postData: route.request().postData().replace(/"quoteId":\d+/, '"quoteId":null') }));
    const dto = await submit();
    assert.equal(dto.code, 'VALIDATION_ERROR');
    assert.deepEqual(dto.fieldErrors, [{ field: 'quoteId', message: 'This field is required.' }], 'DTO validation answers a list');
    await page.locator('dialog[open]').getByText(t.general).first().waitFor();
    assert.equal(await form.locator('.customer-checkout-error').count(), 0, 'no field is blamed');
    await page.unroute(orders);
    // The same list naming a field of this form is written beside that field.
    await page.route(orders, route => route.fulfill({ status: 400, json: { ...dto, fieldErrors: [{ field: 'email', message: words.en.email }] } }));
    await submit();
    await form.locator('#contact-error-email').waitFor();
    assert.equal(await form.locator('#contact-error-email').textContent(), t.email);
    await page.unroute(orders);
    console.log(`PASS ${language}: contact map and DTO list at checkout`);
  }

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  guest.setDefaultTimeout(8000);
  const register = `${origin}/api/auth/register`;
  await guest.route(register, route => route.continue({ postData: JSON.stringify({ email: 'not-an-address' }) }));
  await guest.goto(`${origin}/register`);
  for (const language of ['en', 'vi']) {
    await guest.evaluate(value => localStorage.setItem('paspm.language', value), language);
    await guest.reload();
    await guest.locator('input[type=email]').fill('new-shopper@example.test');
    const answer = guest.waitForResponse(register);
    await guest.locator('form:has(input[type=email]) button[type=submit]').click();
    const body = await (await answer).json();
    assert.deepEqual([body.code, body.fieldErrors], ['VALIDATION_ERROR', [{ field: 'email', message: 'Enter a valid email address.' }]]);
    await guest.getByText(words[language].register).first().waitFor();
    console.log(`PASS ${language}: DTO list at registration shows the general message`);
  }
  console.log('PASS customer-field-errors');
} finally { await browser.close(); }

import assert from 'node:assert/strict';
import test from 'node:test';
import { messages } from '../src/i18n/messages';
import { createLanguageStore, createSurfaceStore, firstSurface, LANGUAGE_KEY } from '../src/i18n/languageStore';
import { serverText, translators } from '../src/i18n/translate';
import { suggestionReason } from '../src/features/customer/customerShelves';

const names = (entry: string | { one: string; other: string }) => {
  const text = typeof entry === 'string' ? entry : `${entry.one}${entry.other}{count}`;
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]))].sort();
};
const forms = (entry: string | { one: string; other: string }) => typeof entry === 'string' ? [entry] : [entry.one, entry.other];
const VIETNAMESE = /[ăâđêôơưàảãạằẳẵặầẩẫậèẻẽẹềểễệìỉĩịòỏõọồổỗộờởỡợùủũụừửữựỳỷỹỵáấắéếíóốớúứý]/i;

test('every text has both languages, no empty text, and the same parameters', () => {
  for (const [key, [en, vi]] of Object.entries(messages)) {
    for (const text of [...forms(en), ...forms(vi)]) {
      assert.ok(text.trim(), `${key} is empty`);
      assert.equal(text, text.normalize('NFC'), `${key} is not in one Unicode form`);
      assert.doesNotMatch(text, /\{\W|\{\w*\W\}|\{$/, `${key} has a broken parameter`);
    }
    assert.deepEqual(names(vi), names(en), key);
    if (key !== 'language.vi' && key !== 'register.namePlaceholder') assert.doesNotMatch(forms(en).join(' '), VIETNAMESE, `${key}: Vietnamese in the English text`);
  }
});

test('the same word is used for the same thing', () => {
  for (const [key, [, vi]] of Object.entries(messages)) {
    const text = forms(vi).join(' ').replace(/\{\w+\}/g, '');
    assert.doesNotMatch(text, /huỷ|xoá|quí khách|anh\/chị|\bStore\b|đơn đặt hàng|thuê bao|click|nhấp/i, key);
    // LANGUAGE_REVIEW.md: one word for refresh, and no technical word.
    assert.doesNotMatch(text, /trình đơn(?! hàng)|cách thanh toán|xin mã|tải lại|CSRF|localhost/i, key);
  }
  assert.equal(messages['home.hotDeals'][1], messages['row.PROMOTION'][1]);
  for (const [key, [en, vi]] of Object.entries(messages)) if (/\brefresh/i.test(forms(en).join(' '))) assert.match(forms(vi).join(' '), /làm mới/i, key);
});

test('English keeps its singular and plural; Vietnamese has one form', () => {
  const { en, vi } = translators;
  assert.equal(en('common.itemCount', { count: 1 }), '1 item');
  assert.equal(en('common.itemCount', { count: 0 }), '0 items');
  assert.equal(en('reason.boughtBefore', { count: 1 }), 'Bought 1 time');
  assert.equal(en('reason.boughtBefore', { count: 3 }), 'Bought 3 times');
  assert.equal(vi('reason.boughtBefore', { count: 1 }), 'Đã mua 1 lần');
});

test('store data goes into a sentence untouched, also when it looks like a parameter or a pattern', () => {
  const { en, vi } = translators;
  assert.equal(en('product.view', { name: '{store} $& $1' }), 'View {store} $& $1');
  assert.equal(vi('reason.storePick', { name: 'Cà phê {count}' }), 'Cửa hàng gợi ý dùng kèm Cà phê {count}');
  assert.deepEqual(en.rich('combo.picked', { amount: 2 }), [2, ' items picked to go well together.']);
});

test('a text kept as a code is written in the language of the moment', () => {
  const problem = { key: 'cart.blockOutOfStock', params: { name: 'Trà' } } as const;
  const text = { key: 'checkout.reviewCart', problem } as const;
  assert.equal(translators.en.of(text), 'Trà is out of stock. Review or remove it to continue. Review your cart before trying again.');
  assert.match(translators.vi.of(text), /^Trà đã hết hàng\..*Bạn hãy kiểm tra giỏ hàng/);
});

const memory = (values: Record<string, string> = {}) => ({
  values, getItem: (key: string) => values[key] ?? null, setItem: (key: string, value: string) => { values[key] = value; },
});
const events = () => {
  const listeners = new Set<(event: unknown) => void>();
  return { listeners, addEventListener: (_: string, listener: never) => { listeners.add(listener); }, removeEventListener: (_: string, listener: never) => { listeners.delete(listener); } };
};

test('the first visit is English; the choice is saved and read back', () => {
  const storage = memory();
  const store = createLanguageStore(() => storage);
  assert.equal(store.get(), 'en');
  let told = 0;
  const stop = store.subscribe(() => { told++; });
  store.set('vi'); store.set('vi');
  assert.equal(told, 1);
  stop();
  assert.equal(storage.values[LANGUAGE_KEY], 'vi');
  assert.equal(createLanguageStore(() => storage).get(), 'vi');
  assert.equal(createLanguageStore(() => memory({ [LANGUAGE_KEY]: 'fr' })).get(), 'en');
});

test('blocked storage never stops the switch', () => {
  const blocked = createLanguageStore(() => { throw new Error('SecurityError'); });
  assert.equal(blocked.get(), 'en');
  blocked.set('vi');
  assert.equal(blocked.get(), 'vi');
  const full = createLanguageStore(() => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }));
  full.set('vi');
  assert.equal(full.get(), 'vi');
});

test('another tab changes this one, and a cleared storage goes back to English', () => {
  const target = events();
  const store = createLanguageStore(() => memory(), target as never);
  const stop = store.subscribe(() => undefined);
  const send = (key: string | null, newValue: string | null) => target.listeners.forEach(listener => listener({ key, newValue }));
  send('something.else', 'vi'); assert.equal(store.get(), 'en');
  send(LANGUAGE_KEY, 'vi'); assert.equal(store.get(), 'vi');
  send(null, null); assert.equal(store.get(), 'en');
  stop();
  assert.equal(target.listeners.size, 0);
});

test('before the account is known, the last page of this browser decides, then the address', () => {
  for (const path of ['/', '/customer-home', '/storefront', '/product/12', '/cart', '/orders', '/login', '/register', '/activate', '/forgot-password']) {
    assert.equal(firstSurface(path, null), 'customer', path);
    assert.equal(firstSurface(path, 'staff'), 'staff', path);
  }
  for (const path of ['/profile', '/mining', '/store/orders', '/admin/users', '/layouts-campaigns']) {
    assert.equal(firstSurface(path, null), 'staff', path);
    assert.equal(firstSurface(path, 'customer'), 'customer', path);
  }
  const storage = memory();
  createSurfaceStore(() => storage, () => '/').set('staff');
  assert.equal(createSurfaceStore(() => storage, () => '/').get(), 'staff');
});

test('the words of the server stay in English and get our text in Vietnamese', () => {
  const text = serverText('Enter up to 500 characters of plain text.', 'contact.noteError');
  assert.equal(translators.en.of(text), 'Enter up to 500 characters of plain text.');
  assert.equal(translators.vi.of(text), translators.vi('contact.noteError'));
  for (const nothing of [undefined, null, '', 5]) assert.equal(serverText(nothing, 'contact.noteError'), 'contact.noteError');
});

test('the reason names another product of the same category in the words of the PO', () => {
  const params = { name: 'Cà phê đen', category: 'Cà phê' };
  assert.equal(translators.vi('reason.boughtTogetherCategory', params), 'Thường mua cùng Cà phê đen, cũng thuộc Cà phê');
  assert.equal(translators.vi('reason.storePickCategory', params), 'Cửa hàng gợi ý dùng kèm Cà phê đen, cũng thuộc Cà phê');
  assert.equal(translators.en('reason.storePickCategory', params), 'Picked by the store to go with Cà phê đen, another Cà phê product');
});

test('each kind of suggestion has its own sentence, with and without a category', () => {
  const row = { reason: 'Server sentence', reasonName: 'Cà phê đen' } as const;
  assert.equal(suggestionReason({ ...row, reasonType: 'STORE_PICK' }, translators.vi), 'Cửa hàng gợi ý dùng kèm Cà phê đen');
  assert.equal(suggestionReason({ ...row, reasonType: 'STORE_PICK' }, translators.en), 'Picked by the store to go with Cà phê đen');
  assert.equal(suggestionReason({ ...row, reasonType: 'BOUGHT_TOGETHER' }, translators.vi), 'Thường mua cùng Cà phê đen');
  assert.equal(suggestionReason({ ...row, reasonType: 'STORE_PICK', reasonCategory: 'Cà phê' }, translators.vi), 'Cửa hàng gợi ý dùng kèm Cà phê đen, cũng thuộc Cà phê');
});

test('customer shelf labels use sentence case and describe the offer', () => {
  assert.deepEqual(messages['row.PUSH_PRIORITY'], ['Enjoy soon', 'Nên dùng sớm']);
  for (const key of ['row.PROMOTION', 'home.hotDeals'] as const)
    assert.deepEqual(messages[key], ['On sale', 'Đang giảm giá']);
  assert.equal(messages['row.fbt'][0], 'Frequently bought together');
  assert.equal(messages['row.alsoLike'][0], 'You may also like');
  assert.equal(messages['row.alsoNeed'][0], 'You may also need');
});

test('pickup progress does not promise that an order is ready at creation', () => {
  assert.deepEqual(messages['status.AWAITING_PICKUP'], ['Order placed', 'Đã đặt hàng']);
  assert.deepEqual(messages['status.READY'], ['Ready for pickup', 'Sẵn sàng nhận hàng']);
  assert.equal(messages['method.PAY_AT_PICKUP'][1], 'Trả tiền tại cửa hàng');
});

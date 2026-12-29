import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CustomerPreferences } from '../src/features/f07f08/components/CustomerPreferences';

test('a merchant can change Buy again only for enabled suggestions', () => {
  const render = (enabled: boolean) => renderToStaticMarkup(createElement(CustomerPreferences,
    { enabled, repeat: false, disabled: false, save() {} }));
  assert.match(render(false), /Personalisation/);
  assert.match(render(false), /disabled="".*Buy again/);
  assert.doesNotMatch(render(true), /disabled=""/);
});

import { ViewHistory } from '../src/features/customer/viewHistory';
test('views are Store scoped, newest first and expire only after seven days', () => {
  const h = history();
  h.account('A');
  for (let id=1; id<=12; id++) h.add('tea', id, 0);
  h.add('tea', 5, 1);
  assert.deepEqual(h.read('tea', 604800000), [5,12,11,10,9,8,7,6,4,3]);
  assert.deepEqual(h.read('tea', 604800001), [5]);
  assert.deepEqual(h.read('milk', 1), []);
});

function storage() {
  const data = new Map<string,string>();
  return { getItem: (k:string) => data.get(k) ?? null,
    setItem: (k:string,v:string) => data.set(k,v), removeItem: (k:string) => data.delete(k) };
}
function history() { return new ViewHistory(storage(), storage()); }
test('only the direct sign-in inherits guest views and opting out clears them', () => {
  const h = history();
  h.add('tea', 1, 100);
  h.account('A', true);
  assert.deepEqual(h.read('tea', 101), [1]);
  h.account(null);
  h.account('B');
  assert.deepEqual(h.read('tea', 102), []);
  h.add('tea', 2, 103);
  h.account('C');
  assert.deepEqual(h.read('tea', 104), []);
  h.add('tea', 3, 105);
  h.toggle(false);
  h.add('tea', 4, 106);
  h.toggle(true);
  assert.deepEqual(h.read('tea', 107), []);
});

test('closing a guest tab loses the list and another tab cannot transfer it', () => {
  const local = storage(), tab = storage();
  const guest = new ViewHistory(local, tab);
  guest.add('tea', 19, 1);
  assert.equal(local.getItem('paspm.views.v1'), null);
  assert.deepEqual(guest.read('tea', 604800002), [19]);
  const other = new ViewHistory(local, storage());
  assert.deepEqual(other.read('tea', 2), []);
  other.account('B', true);
  assert.deepEqual(other.read('tea', 3), []);
  guest.account('B', false);
  assert.deepEqual(guest.read('tea', 3), []);
  assert.equal(tab.getItem('paspm.views.v1'), null);
});
test('same-tab sign-in transfers only once and logout removes every Store', () => {
  const local = storage(), tab = storage();
  const h = new ViewHistory(local, tab);
  h.add('tea', 1); h.add('milk', 2);
  h.account('A', true);
  assert.equal(tab.getItem('paspm.views.v1'), null);
  assert.deepEqual(h.read('tea'), [1]);
  assert.deepEqual(h.read('milk'), [2]);
  h.account(null);
  h.account('B', true);
  assert.deepEqual(h.read('milk'), []);
  assert.deepEqual(h.read('tea'), []);
});

test('a copied tab deletes its guest copy and never overwrites the list from the signing tab', () => {
  const local = storage(), original = storage(), copy = storage();
  const direct = new ViewHistory(local, original);
  direct.add('tea', 1);
  const key = 'paspm.views.v1';
  copy.setItem(key, original.getItem(key)!);
  const passive = new ViewHistory(local, copy);
  passive.add('tea', 2);
  direct.add('tea', 3);
  assert.deepEqual(passive.read('tea'), [2,1]);
  direct.account('B', true);
  passive.account('B', false);
  assert.equal(copy.getItem(key), null);
  assert.equal(original.getItem(key), null);
  assert.deepEqual(passive.read('tea'), [3,1]);
  assert.deepEqual(direct.read('tea'), [3,1]);
});

test('a product still open in a passive tab is not viewed again on session remount', () => {
  const h = history();
  h.open('market', 4);
  h.account('A', false);
  h.open('market', 4);
  assert.deepEqual(h.read('market'), []);
  h.leaveProduct();
  h.open('market', 4);
  assert.deepEqual(h.read('market'), [4]);
});

test('same-account history and direct guest views merge by time without duplicates', () => {
  const local=storage(), tab=storage();
  const prior = new ViewHistory(local, storage());
  prior.account('A');
  for (let id=1;id<=10;id++) prior.add('market', id, id);
  const guest = new ViewHistory(local, tab);
  guest.add('market', 4, 20);
  guest.add('market', 11, 21);
  guest.account('A', true);
  assert.deepEqual(guest.read('market',22),[11,4,10,9,8,7,6,5,3,2]);
  assert.equal(tab.getItem('paspm.views.v1'), null);
});

test('read-only campaign preferences show both switches without edit controls', () => {
  for (const [enabled, repeat] of [[true, true], [true, false], [false, false]]) {
    const props = { enabled, repeat, readOnly: true, disabled: true, save() {} };
    const html = renderToStaticMarkup(createElement(CustomerPreferences, props));
    assert.equal(html, `<p>Customer suggestions: ${enabled ? 'On' : 'Off'}. Buy again: ${repeat ? 'On' : 'Off'}</p>`);
  }
});

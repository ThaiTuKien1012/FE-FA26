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
  for (let id=1; id<=12; id++) h.add('tea', id, 0);
  h.add('tea', 5, 1);
  assert.deepEqual(h.read('tea', 604800000), [5,12,11,10,9,8,7,6,4,3]);
  assert.deepEqual(h.read('tea', 604800001), [5]);
  assert.deepEqual(h.read('milk', 1), []);
});

function history() {
  const data = new Map<string,string>();
  return new ViewHistory({ getItem: k => data.get(k) ?? null,
    setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) }, 'session');
}
test('only the direct sign-in inherits guest views and opting out clears them', () => {
  const h = history();
  h.add('tea', 1, 100);
  h.account('A');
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

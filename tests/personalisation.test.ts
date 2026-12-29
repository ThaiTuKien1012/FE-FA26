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

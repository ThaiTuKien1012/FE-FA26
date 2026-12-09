import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NativePriorityInput } from '../src/features/f03/components/NativePriorityInput';
import { nativePriorityStep, stepPriorityStrength } from '../src/features/f03/f03.priority-step';

test('Priority Strength stepping adds exact tenths without floating-point artifacts', () => {
  let value = '0.2';
  for (const expected of ['0.3', '0.4', '0.5']) {
    value = stepPriorityStrength(value, 1, '0.5')!;
    assert.equal(value, expected);
  }
  assert.equal(stepPriorityStrength('0.3', -1, '0.5'), '0.2');
});

test('stepping preserves precise offsets and clamps against the actual fractional policy maximum', () => {
  assert.equal(stepPriorityStrength('0.333333', 1, '0.5'), '0.433333');
  assert.equal(stepPriorityStrength('0.433333', -1, '0.5'), '0.333333');
  assert.equal(stepPriorityStrength('0.3', 1, '0.345678'), '0.345678');
  assert.equal(stepPriorityStrength('0.05', -1, '0.5'), '0.0');
  assert.equal(stepPriorityStrength('0.000000', -1, '0.5'), '0.000000');
  assert.equal(stepPriorityStrength('0.345678', 1, '0.345678'), '0.345678');
  assert.equal(stepPriorityStrength('0.700000', 1, '0.5'), '0.700000', 'a tighter policy must not silently normalize a saved value');
  assert.equal(stepPriorityStrength('999999999999999999999999.8', 1, '999999999999999999999999.999999'), '999999999999999999999999.9');
});

test('empty input can step from zero, while invalid manual precision is never silently rounded', () => {
  assert.equal(stepPriorityStrength('', 1, 0.5), '0.1');
  assert.equal(stepPriorityStrength('', -1, 0.5), '0.0');
  for (const value of ['0.1234567', 'not a number', '0.']) assert.equal(stepPriorityStrength(value, 1, 0.5), null);
});

test('the input keeps its exact saved value and permits manual fractions independently of spinner steps', () => {
  let changes = 0;
  const html = renderToStaticMarkup(createElement(NativePriorityInput, { value: '0.333333', maximum: '0.345678', disabled: false, onValueChange() { changes++; } }));
  assert.ok(html.includes('value="0.333333"'));
  assert.ok(html.includes('max="0.345678"'));
  assert.ok(html.includes('step="0.000001"'));
  assert.doesNotMatch(html, /<button|<svg|appearance-none|appearance:textfield|pr-9/);
  assert.equal(changes, 0);
  const readOnly = renderToStaticMarkup(createElement(NativePriorityInput, { value: '0.333333', maximum: '0.5', disabled: true, onValueChange() { changes++; } }));
  assert.equal((readOnly.match(/disabled=""/g) ?? []).length, 1);
  assert.equal(changes, 0);
});

test('native steps accept saved precision while keyboard and spinner interactions use tenths', () => {
  assert.equal(nativePriorityStep('0.2','0.5'),'0.1');
  assert.equal(nativePriorityStep('0.333333','0.5'),'0.000001');
  assert.equal(nativePriorityStep('0.3','0.345678'),'0.000001');
  assert.equal(nativePriorityStep('0.333333'),'0.000001');
  assert.equal(stepPriorityStrength('0.333333',1),'0.433333');
  assert.equal(stepPriorityStrength('999999999999999999999999.999999',1),'999999999999999999999999.999999');
});

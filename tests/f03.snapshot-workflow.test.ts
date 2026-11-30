import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { UtilitySnapshots } from '../src/features/f03/components/UtilitySnapshots';
import type { PreviewFlow } from '../src/features/f03/components/UtilityPreview';
import { errorMessage } from '../src/features/f03/components/F03Shared';
import { F03ApiError } from '../src/features/f03/f03.api';
import { storeToday } from '../src/features/f03/f03.presentation';

const flow: PreviewFlow = { dates: { rangeStart: '2026-11-01', rangeEnd: '2026-11-10', asOfDate: '2026-11-11' }, setDates() {}, preview: null, stale: '', loading: false, error: '', calculate() {}, settingsBlocked: false };
const html = (current = flow, readOnly = false) => renderToStaticMarkup(createElement(UtilitySnapshots, { flow: current, readOnly, invalidate() {} }));
const createButton = (page: string) => page.match(/<button[^>]*>Create Snapshot<\/button>/)?.[0] ?? '';

test('saved valid settings allow direct creation without any Preview result', () => {
  const before = JSON.stringify(flow.dates), page = html();
  assert.ok(createButton(page)); assert.doesNotMatch(createButton(page), /\sdisabled(?:=|\s|>)/);
  assert.ok(page.includes('Preview Results')); assert.ok(page.includes('Start Date'));
  assert.equal(JSON.stringify(flow.dates), before);
});
test('unsaved or saving settings and invalid sales dates block creation', () => {
  assert.match(createButton(html({ ...flow, settingsBlocked: true })), /\sdisabled(?:=|\s|>)/);
  assert.match(createButton(html({ ...flow, dates: { ...flow.dates, rangeEnd: '2026-10-01' } })), /\sdisabled(?:=|\s|>)/);
  assert.match(createButton(html({ ...flow, dates: { ...flow.dates, asOfDate: '' } })), /\sdisabled(?:=|\s|>)/);
});
test('Store Admin gets history only and cannot open create or preview controls', () => {
  const page = html(flow, true);
  assert.ok(page.includes('Saved Snapshots'));
  assert.doesNotMatch(page, /data-create-snapshot|Create Snapshot|Preview Results|<form/);
});
test('analysis today follows Store-local date at the UTC date boundary', () => {
  assert.equal(storeToday(new Date('2026-11-29T16:59:00Z')), '2026-11-29');
  assert.equal(storeToday(new Date('2026-11-29T17:00:00Z')), '2026-11-30');
});
test('F03 errors retain useful guidance without exposing service diagnostics', () => {
  const secret = 'SQLException raw secret hash abc123';
  assert.doesNotMatch(errorMessage(new F03ApiError(500, secret), 'Try again.'), /SQLException|abc123/);
  assert.match(errorMessage(new F03ApiError(409, secret), 'Try again.'), /Refresh and review/);
  assert.match(errorMessage(new F03ApiError(400, 'No eligible transaction items in the selected range'), 'Try again.'), /No eligible transaction/);
  assert.match(errorMessage(new F03ApiError(403, secret), 'Try again.'), /Access denied/);
  assert.match(errorMessage(new F03ApiError(502, secret), 'Try again.'), /read accurately/);
});

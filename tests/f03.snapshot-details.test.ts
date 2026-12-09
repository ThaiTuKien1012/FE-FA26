import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { importancePercent } from '../src/features/f03/f03.presentation';
import { SnapshotMetadataContent } from '../src/features/f03/components/SnapshotMetadataDetails';
import { Matrix } from '../src/features/f03/components/UtilityMatrix';
import { legacyMatrix, matrix, snapshot } from './f03.fixtures';

test('saved importance percentages preserve every decimal digit and distinguish missing from zero', () => {
  for (const [source, expected] of [
    ['0.333333', '33.3333%'], ['0.666667', '66.6667%'],
    ['0.999999999999999999', '99.9999999999999999%'],
    ['0.000000000000000001', '0.0000000000000001%'], ['1e-6', '0.0001%'], ['0', '0%'], ['1', '100%']
  ]) assert.equal(importancePercent(source), expected);
  assert.equal(importancePercent(null), 'Unavailable');
  assert.equal(importancePercent(undefined), 'Unavailable');
});

test('shared snapshot details emphasize exact utility and omit internal metadata without changing saved data', () => {
  const saved = { ...snapshot(6), totalWeightedUtility: '12345678901.123456' };
  const before = JSON.stringify(saved);
  const html = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: saved }));
  for (const value of ['Snapshot #6', 'READY', 'Sales Period', 'Analysis Date', 'Created At', '12,345,678,901.123456', 'Saved Weight Settings', 'Sales Window (days)']) assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /Created By|User #|Source Hash|Matrix Hash|Technical Details|scoringVersion|<table|<pre/);
  assert.equal(JSON.stringify(saved), before);
});

test('no warnings means no warning section; nonempty warnings start collapsed and retain all grouped evidence', () => {
  const empty = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: snapshot() }));
  assert.doesNotMatch(empty, /Snapshot Warnings|No warnings|data-snapshot-warnings/);
  const saved = { ...snapshot(), warnings: ['MISSING_PUSH_DAY', 'MISSING_PUSH_DAY', 'Unmatched historical evidence'] };
  const before = JSON.stringify(saved);
  const html = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: saved }));
  assert.match(html, /<details data-snapshot-warnings/);
  assert.doesNotMatch(html, /<details[^>]*\bopen/);
  for (const value of ['3 warnings', 'Repeated 2 times', 'Unmatched historical evidence', 'no Push Day', 'READY']) assert.ok(html.includes(value), value);
  assert.equal(JSON.stringify(saved), before);
});

test('both legacy snapshot formats retain their original coefficient meanings and expiry window', () => {
  for (const version of ['F03_LINEAR_V1', 'EXPIRY_PRODUCT_EARLIEST_BATCH_BINARY_V1'] as const) {
    const saved = { ...snapshot(), configuration: legacyMatrix(version).configuration };
    const before = JSON.stringify(saved);
    const html = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: saved }));
    for (const text of ['Stock Importance', '50%', 'Expiry Importance', '20%', 'Season Importance', '30%', 'Expiry Window (days)', 'Stock Priority Enabled']) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /Sales Window \(days\)|F03_LINEAR_V1|EXPIRY_PRODUCT_EARLIEST_BATCH_BINARY_V1/);
    assert.equal(JSON.stringify(saved), before);
  }
});

test('saved seasons appear only when present and snapshot status is never inferred from warning count', () => {
  const saved = snapshot();
  const absent = { ...saved, configuration: null, status: 'PROCESSING', warnings: ['MISSING_PUSH_DAY'] };
  const html = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: absent }));
  assert.ok(html.includes('Processing'));
  assert.doesNotMatch(html, /READY|Saved Seasons/);
  assert.ok(html.includes('Saved settings are not available'));
  const normal = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: saved }));
  assert.equal(normal.includes('Saved Seasons'), Boolean(saved.configuration && 'seasons' in saved.configuration && saved.configuration.seasons.length));
});

test('Created At uses Store-local time without changing the instant or historical calendar dates', () => {
  for (const createdAt of ['2026-11-05T20:30:00Z', '2026-11-06T03:30:00+07:00']) {
    const saved = { ...snapshot(), createdAt };
    const before = JSON.stringify(saved);
    const html = renderToStaticMarkup(createElement(SnapshotMetadataContent, { snapshot: saved }));
    assert.ok(html.includes('06/11/2026 03:30'));
    assert.ok(html.includes('05/11/2026'), 'historical Analysis Date stays unchanged');
    assert.equal(JSON.stringify(saved), before);
  }
});

test('embedded Matrix hides duplicate global warnings while retaining row issues and unique evidence', () => {
  const shared = 'Product 1: MISSING_PUSH_DAY';
  const result = { ...matrix(), warnings: [shared, 'Matrix-only warning A', 'Matrix-only warning B'] };
  const before = JSON.stringify(result);
  const html = renderToStaticMarkup(createElement(Matrix, { result, loadPage() {}, busy: false, embedded: true, summaryWarnings: result.warnings.filter(warning => warning !== shared) }));
  for (const text of ['2 warnings', 'Matrix-only warning A', 'Matrix-only warning B', 'View Issue']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /3 warnings|Weighted Utility is the saved priority-adjusted|Rows follow saved transaction order/);
  const noSummary = renderToStaticMarkup(createElement(Matrix, { result, loadPage() {}, busy: false, embedded: true, showDatasetWarnings: false }));
  assert.doesNotMatch(noSummary, /data-matrix-warning-summary/);
  assert.ok(noSummary.includes('View Issue'), 'saved evidence still explains issues at their correct rows');
  const defaultSummary = renderToStaticMarkup(createElement(Matrix, { result, loadPage() {}, busy: false }));
  assert.ok(defaultSummary.includes('data-matrix-warning-summary'));
  assert.ok(defaultSummary.includes('3 warnings'), 'dataset warning functionality remains enabled elsewhere');
  assert.equal(JSON.stringify(result), before);
});

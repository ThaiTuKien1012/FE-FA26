import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { configErrors } from '../src/features/f03/f03.validation';

const source = (name: string) => readFileSync(new URL('../src/features/f03/components/' + name, import.meta.url), 'utf8');

test('importance errors name the stock priority as well as expiry', () => {
  const errors = configErrors({ alpha: '2', beta: '0', lambda: '0.1', salesWindowDays: '30' }, { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' });
  assert.deepEqual(errors.slice(0, 2), [
    'Expiry or Stock Importance and Season Importance must each be between 0 and 1, with at most 6 decimal places.',
    'Expiry or Stock Importance and Season Importance must total exactly 1 (100%).'
  ]);
});

test('F03 introductions describe expiry and stock priorities', () => {
  const workspace = source('F03WorkspaceView.tsx');
  assert.ok(workspace.includes('See how expiry risk, stock priority and seasonal priorities affect product utility.'));
  assert.ok(workspace.includes('View how expiry, stock and seasons influence product priorities.'));
  assert.ok(source('SnapshotDates.tsx').includes("Product priorities are based on today's expiry risks, stock priorities and active seasons."));
  assert.ok(source('UtilityConfiguration.tsx').includes('days to sell out'));
});

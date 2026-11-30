import { F06GenerationResult } from '../src/features/f06/components/F06GenerationResult';
import type { RecGenerationResult } from '../src/features/f06/f06.types';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authService } from '../src/services/authService';
import { merchandiserError, merchandiserMessage } from '../src/utils/merchandiserCopy';
import { F08ReportDetails } from '../src/features/f07f08/components/F08ReportDetails';
import type { CampaignReport } from '../src/features/f07f08/f07f08.api';
import type { AuthUser } from '../src/services/authService';
const user = { role: 'Merchandiser' } as AuthUser;

test('Merchandiser error presentation hides diagnostics and keeps actionable status guidance', t => {
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role: 'Merchandiser' as const }));
  assert.doesNotMatch(merchandiserMessage('{"error":"SQL private value"}'), /SQL|private|\{/);
  assert.match(merchandiserError(Object.assign(new Error('internal detail'), { status: 409 }), 'Try again.'), /Refresh and review/);
  assert.match(merchandiserError(Object.assign(new Error('secret database name'), { status: 503 }), 'Try again.'), /temporarily unavailable/);
  assert.match(merchandiserMessage('The server returned a number that this client cannot preserve safely.'), /accurately/);
  assert.match(merchandiserError(Object.assign(new Error('A campaign requires a nonempty READY utility snapshot'), { status: 400 }), 'Try again.'), /a nonempty ready utility snapshot/);
});
test('presentation changes preserve other roles and frozen report evidence', t => {
  const report = { reportId: 1, rangeStart: '2026-11-01', rangeEnd: '2026-11-10', algorithmVersion: 'OFFLINE_REPLAY_V2', datasetHash: 'private-frozen-hash', assumptions: { nExceedsBaseline: false }, layouts: [] } as unknown as CampaignReport;
  const before = JSON.stringify(report);
  let role: 'Merchandiser' | 'Store Admin' = 'Merchandiser';
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role }));
  const retail = renderToStaticMarkup(createElement(F08ReportDetails, { report }));
  assert.doesNotMatch(retail, /<pre|private-frozen-hash|Dataset hash/);
  assert.ok(retail.includes('Dataset &amp; comparison details'));
  role = 'Store Admin';
  const staff = renderToStaticMarkup(createElement(F08ReportDetails, { report }));
  assert.ok(staff.includes('private-frozen-hash'));
  assert.equal(merchandiserMessage('Original message'), 'Original message');
  assert.equal(JSON.stringify(report), before);
});

test('Merchandiser report distinguishes unknown priority coverage from a known zero rate in English', t => {
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role: 'Merchandiser' as const }));
  const report = { reportId: 2, rangeStart: '2026-11-01', rangeEnd: '2026-11-10', algorithmVersion: 'OFFLINE_REPLAY_V2', assumptions: {}, layouts: [{ layoutId: 1, layoutVersion: 3, role: 'A', hitRate: { numerator: 0, denominator: 5, rate: 0 }, bundleConversion: { numerator: 0, denominator: 5, rate: 0 }, capturedUtility: { numerator: 0, denominator: 0, rate: null }, priorityCoverage: null, priorityCoverageDenominator: null }] } as unknown as CampaignReport;
  const page = renderToStaticMarkup(createElement(F08ReportDetails, { report }));
  assert.match(page, /0%/); assert.match(page, /Unavailable/);
  assert.doesNotMatch(page, /ch\u01b0a c\u00f3|<small>v3/);
});

test('generation keeps counts and skipped reasons without internal references for Merchandiser', t => {
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role: 'Merchandiser' as const }));
  const result = { miningRunId: 10, snapshotId: 4, policyVersion: 7, createdCount: 1, reusedCount: 0, recommendationIds: [91827], skipped: [{ patternId: 88273, anchorProductId: 27388, type: 'BUNDLE', reason: 'SUPPORT_POLICY_NOT_MET' }] } as unknown as RecGenerationResult;
  const before = JSON.stringify(result);
  const page = renderToStaticMarkup(createElement(F06GenerationResult, { result, types: ['BUNDLE'], onViewRecommendations() {} }));
  for (const text of ['New Suggestions', 'View Recommendations', 'not bought together often enough']) assert.ok(page.includes(text),text);
  assert.doesNotMatch(page, /91827|88273|27388|Rules version|Run and rule references/);
  assert.equal(JSON.stringify(result), before);
});
